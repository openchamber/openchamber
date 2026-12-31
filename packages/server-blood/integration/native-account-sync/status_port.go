package main

import (
	"context"
	"encoding/json"
	"time"
	"unicode/utf8"
)

// Private to one authorized owner. The owner cancels lifetime on replacement,
// logout, loss of consent or configuration change, before publishing a successor.
type signinStatusPort struct {
	lifetime          context.Context
	pin               accountBinding
	grant, connection string
	requests          chan signinStatusRequest
	catalog           func(context.Context, string) ([]byte, error)
}

type signinStatusRequest struct {
	ctx    context.Context
	scope  string
	result chan []byte
}

func newSigninStatusPort(lifetime context.Context, b accountBinding, grant, connection string) *signinStatusPort {
	if lifetime == nil || lifetime.Done() == nil || lifetime.Err() != nil || !b.Allowed || grant == "" || connection == "" {
		return nil
	}
	return &signinStatusPort{lifetime: lifetime, pin: b, grant: grant, connection: connection, requests: make(chan signinStatusRequest)}
}

func (p *signinStatusPort) matches(b accountBinding, g, connection string) bool {
	return p != nil && p.lifetime != nil && p.pin == b && p.grant == g && p.connection == connection && p.lifetime.Err() == nil
}

// The linked owner passes only scope and the abort signal to its pinned
// signinStatusOwner. A failed projection replies with nil, never an empty list.
func (r signinStatusRequest) reply(data []byte) {
	var copyOfData []byte
	if len(data) > 0 && len(data) <= 8<<20 {
		copyOfData = append([]byte(nil), data...)
	}
	select {
	case r.result <- copyOfData:
	case <-r.ctx.Done():
		clear(copyOfData)
	}
}

func (p *signinStatusPort) readStatus(ctx context.Context, b accountBinding, g, scope string) ([]byte, error) {
	switch scope {
	case "github", "source-control", "linear", "claude-code", "opencode":
	default:
		return nil, accountUnavailable
	}
	if ctx.Err() != nil || p == nil || !p.matches(b, g, p.connection) {
		return nil, accountUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	stop := context.AfterFunc(p.lifetime, cancel)
	defer stop()
	if p.catalog != nil {
		return p.catalog(ctx, scope)
	}
	if p.requests == nil {
		return nil, accountUnavailable
	}
	r := signinStatusRequest{ctx, scope, make(chan []byte)}
	select {
	case p.requests <- r:
	case <-ctx.Done():
		return nil, accountUnavailable
	}
	select {
	case data := <-r.result:
		if data != nil && ctx.Err() == nil && p.lifetime.Err() == nil {
			return data, nil
		}
		clear(data)
	case <-ctx.Done():
	}
	return nil, accountUnavailable
}

func (p *signinStatusPort) oauthStatus(ctx context.Context, b accountBinding, g, connection string) ([]signinRecord, error) {
	if !p.matches(b, g, connection) {
		return nil, accountUnavailable
	}
	raw, err := p.readStatus(ctx, b, g, "opencode")
	defer clear(raw)
	if err != nil || !utf8.Valid(raw) {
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
		if !signinObject(row, func(field string, _ json.RawMessage) bool {
			return field == "account" || field == "method" || field == "provider"
		}) || json.Unmarshal(row, &r) != nil {
			return nil, accountUnavailable
		}
		r.Label = r.Account
		if !r.valid() || signinRoute(r.Provider) != "opencode" || r.Method == nil || seen[r.id()] {
			return nil, accountUnavailable
		}
		seen[r.id()] = true
		out = append(out, r)
	}
	if ctx.Err() != nil || !p.matches(b, g, connection) {
		return nil, accountUnavailable
	}
	return out, nil
}
