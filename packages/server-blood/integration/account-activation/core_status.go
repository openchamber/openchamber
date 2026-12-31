package main

import (
	"context"
	"encoding/json"
	"strings"
	"sync/atomic"
	"unicode/utf8"
)

// Only the paired owner can lend this capability. Generation checks both
// the binding and independent Core authorization, returning "" on loss.
// The owner cancels Lifetime before replacing the connection. Each read
// transfers a private buffer containing only the public status DTO.
type pairedStatusOwner interface {
	Lifetime() context.Context
	Generation(accountBinding) string
	ReadOAuthStatus(context.Context) ([]byte, error)
}

type pairedStatusSDK struct {
	owner             pairedStatusOwner
	life              context.Context
	pin               accountBinding
	connection, grant string
	currentGrant      func(accountBinding, string) string
	retired           atomic.Bool
}

func newPairedSignins(ctx context.Context, b accountBinding, owner pairedStatusOwner, currentGrant func(accountBinding, string) string) *activationSignins {
	if owner == nil || currentGrant == nil || !b.Allowed || ctx == nil || ctx.Done() == nil || ctx.Err() != nil {
		return nil
	}
	life := owner.Lifetime()
	if life == nil || life.Done() == nil || life.Err() != nil {
		return nil
	}
	id := owner.Generation(b)
	if id == "" {
		return nil
	}
	g := currentGrant(b, "sign-ins")
	if g == "" {
		return nil
	}
	s := &pairedStatusSDK{owner: owner, life: life, pin: b, connection: id, grant: g, currentGrant: currentGrant}
	return newNativeSignins(ctx, b, g, s)
}

func (s *pairedStatusSDK) Lifetime() context.Context { return s.life }
func (s *pairedStatusSDK) Current() bool {
	if s.retired.Load() || s.life.Err() != nil || s.owner.Generation(s.pin) != s.connection ||
		s.currentGrant(s.pin, "sign-ins") != s.grant || s.life.Err() != nil {
		s.retired.Store(true)
		return false
	}
	return !s.retired.Load()
}

func (s *pairedStatusSDK) CredentialConnectionID() string {
	if !s.Current() {
		return ""
	}
	return s.connection
}

func (s *pairedStatusSDK) OAuthProjection(ctx context.Context) ([]signinRecord, error) {
	if ctx.Err() != nil || !s.Current() {
		return nil, accountUnavailable
	}
	raw, err := s.owner.ReadOAuthStatus(ctx)
	defer clear(raw)
	if err != nil || ctx.Err() != nil || !s.Current() || len(raw) > 8<<20 || !utf8.Valid(raw) {
		return nil, accountUnavailable
	}
	data, err := decodeSigninStatus(raw, "opencode")
	var rows []json.RawMessage
	if err != nil || json.Unmarshal(data, &rows) != nil || rows == nil {
		return nil, accountUnavailable
	}
	out := make([]signinRecord, 0, len(rows))
	seen := map[string]bool{}
	for _, row := range rows {
		var r signinRecord
		var method string
		if !signinObject(row, func(k string, v json.RawMessage) bool {
			switch k {
			case "provider":
				return json.Unmarshal(v, &r.Provider) == nil
			case "accountID":
				return json.Unmarshal(v, &r.Account) == nil
			case "methodID":
				return json.Unmarshal(v, &method) == nil
			}
			return false
		}) {
			return nil, accountUnavailable
		}
		r.Label, r.Method = r.Account, &method
		if !r.valid() || signinRoute(r.Provider) != "opencode" || strings.ContainsRune(r.Account+method, utf8.RuneError) || seen[r.id()] {
			return nil, accountUnavailable
		}
		seen[r.id()] = true
		out = append(out, r)
	}
	if ctx.Err() != nil || !s.Current() {
		return nil, accountUnavailable
	}
	return out, nil
}
