package main

import (
	"context"
	"encoding/json"
	"os"
)

// A store lives for one Blood transaction. Neither the profile nor an
// OpenCode connection can be supplied by an incoming sync record.
type secretStore struct {
	p           *syncAccount
	credentials credentialOwner
	connection  string
}

func openSecretStore(p *syncAccount) *secretStore {
	s := &secretStore{p: p}
	if p != nil {
		if c, ok := p.source.(credentialOwner); ok {
			s.credentials = c
			s.connection = c.CredentialConnectionID()
		}
	}
	return s
}

func (s *secretStore) current(ctx context.Context) bool {
	if s.p == nil || s.p.t == nil {
		return false
	}
	return s.p.t.round.check(func() bool { return s.admitted(ctx) })
}

func (s *secretStore) admitted(ctx context.Context) bool {
	p := s.p
	if ctx.Err() != nil || p.t.blocked || !p.binding.Allowed ||
		!p.credentialLive("secrets") || !p.permitted("secrets") || !p.t.current() || !p.current() ||
		!syncPrivate(p.t.profile, os.ModeDir|0700) {
		return false
	}
	raw, err := syncRead(p.t.dir, "kinds.json")
	if err != nil {
		return false
	}
	if raw != nil {
		var prefs map[string]*bool
		if json.Unmarshal(raw, &prefs) != nil || prefs == nil {
			return false
		}
		if enabled, ok := prefs["secrets"]; ok && (enabled == nil || !*enabled) {
			return false
		}
	}
	return p.lease.Binding() == p.binding && ctx.Err() == nil
}

// nil current denotes absence. Write=false leaves the owner unchanged.
// The caller computes its ApplyResult inside the callback, under the writer.
type secretDecision[T any] struct {
	Write bool
	Next  *T
}

type secretChange[T any] func(current *T) (secretDecision[T], error)
