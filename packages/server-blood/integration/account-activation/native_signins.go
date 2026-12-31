package main

import (
	"context"
	"time"
)

// Only the SDK owner sees the OpenCode wire response. Sign-in consent
// grants neither a general credential reader nor any mutation.
type nativeOAuthSDK interface {
	Current() bool
	Lifetime() context.Context
	// Empty as soon as Current would be false.
	CredentialConnectionID() string
	OAuthProjection(context.Context) ([]signinRecord, error)
}

func newNativeSignins(ctx context.Context, b accountBinding, grant string, sdk nativeOAuthSDK) *activationSignins {
	if sdk == nil || !sdk.Current() || sdk.Lifetime() == nil || sdk.Lifetime().Done() == nil {
		return nil
	}
	id := sdk.CredentialConnectionID()
	port := newSigninStatusPort(ctx, b, grant, id)
	if port == nil {
		return nil
	}
	// No private iterator is attached to this native connection. A missing
	// catalog must fail immediately and cannot stand for an empty catalog.
	port.requests = nil
	s := &activationSignins{port: port, sdk: sdk}
	s.client = managedCredentialOwner{
		Generation: id,
		ConnectionID: func() string {
			if !s.current() {
				return ""
			}
			return id
		},
		Request: func(context.Context, string, string, string, []byte) (int, []byte, error) {
			return 0, nil, accountUnavailable
		},
	}
	if !s.current() {
		return nil
	}
	return s
}

func (s *activationSignins) current() bool {
	// The owner returns its connection only while it is current.
	return s != nil && s.port != nil && s.sdk != nil && s.port.lifetime.Err() == nil && s.sdk.Lifetime().Err() == nil &&
		s.round.once("sign-ins", func() bool { return s.sdk.CredentialConnectionID() == s.port.connection })
}

// Each borrower gets its own grant check. Never attach a new activation's
// catalog handlers to an older connection or fall back to another source.
func (s *activationSignins) catalogPort(grant func(accountBinding, string) string) *signinStatusPort {
	p := *s.port
	p.catalog = func(ctx context.Context, scope string) ([]byte, error) {
		current := func() bool {
			return ctx.Err() == nil && s.round.check(func() bool { return s.current() && grant(p.pin, "sign-ins") == p.grant })
		}
		if !current() {
			return nil, accountUnavailable
		}
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		stop := context.AfterFunc(s.sdk.Lifetime(), cancel)
		defer stop()
		var data []byte
		var err error
		switch scope {
		case "github", "source-control":
			data, err = s.providers.read(ctx, scope)
		case "linear", "claude-code":
			data, err = s.local.read(ctx, scope)
		default:
			return nil, accountUnavailable
		}
		if err != nil || !current() || len(data) == 0 || len(data) > 8<<20 {
			clear(data)
			return nil, accountUnavailable
		}
		return data, nil
	}
	return &p
}

func (s *activationSignins) oauthStatus(ctx context.Context, b accountBinding, grant, connection string) ([]signinRecord, error) {
	if ctx.Err() != nil || !s.current() || !s.port.matches(b, grant, connection) {
		return nil, accountUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	stop := context.AfterFunc(s.port.lifetime, cancel)
	defer stop()
	stopSDK := context.AfterFunc(s.sdk.Lifetime(), cancel)
	defer stopSDK()
	rows, err := s.sdk.OAuthProjection(ctx)
	if err != nil || rows == nil || ctx.Err() != nil || !s.current() {
		return nil, accountUnavailable
	}
	return rows, nil
}
