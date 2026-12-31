package main

import (
	"context"
	"strings"
)

// Only ordinary adapters are static. A credential grant belongs to one
// transaction and must never be cached here.
type syncAdapter struct {
	List  func(context.Context, *syncAccount) (syncListing, []string, error)
	Apply func(context.Context, *syncAccount, syncListing, syncListing) error
	// Why a remote change to a key cannot be applied here, and the keys whose
	// local state is unknown.
	Hold    func(context.Context, *syncAccount, syncListing) (held, unread syncMap, err error)
	Missing func(context.Context, *syncAccount) ([]syncMap, error)
}

var syncRegistry = map[string]syncAdapter{}

func syncRegister(name string, a syncAdapter) {
	if !strings.Contains(" "+syncSpaces+" ", " "+name+" ") || strings.Contains(name, " ") ||
		name == "ssh-keys" || name == "sign-ins" || name == "secrets" || name == "tasks" ||
		a.List == nil || a.Apply == nil || syncRegistry[name].List != nil {
		panic("invalid sync adapter")
	}
	syncRegistry[name] = a
}

type nativeStorage struct{ p *syncAccount }

func (s nativeStorage) SyncList(ctx context.Context, name string) (syncListing, []string, error) {
	p := s.p
	a := syncRegistry[name]
	if !p.adapters[name] || a.List == nil || ctx.Err() != nil || !p.t.current() {
		return nil, nil, accountUnavailable
	}
	rows, replicas, err := a.List(ctx, p)
	if err != nil || rows == nil || ctx.Err() != nil || !p.t.current() {
		return nil, nil, accountUnavailable
	}
	b := syncBatch{syncAccount: p, name: name}
	for k, v := range rows {
		if v == nil || !b.validItem(k, v) {
			return nil, nil, accountUnavailable
		}
	}
	return rows, replicas, nil
}

func (s nativeStorage) SyncApply(ctx context.Context, name string, before, after syncListing) error {
	p := s.p
	a := syncRegistry[name]
	if !p.adapters[name] || a.Apply == nil || ctx.Err() != nil || !p.t.current() {
		return accountUnavailable
	}
	b := syncBatch{syncAccount: p, name: name}
	for key, row := range after {
		if !b.validItem(key, row) {
			return accountUnavailable
		}
	}
	if err := a.Apply(ctx, p, before, after); err != nil {
		return err
	}
	if ctx.Err() != nil || !p.t.current() {
		return accountUnavailable
	}
	return nil
}

func (s nativeStorage) SyncHold(ctx context.Context, name string, remote syncListing) (syncMap, syncMap, error) {
	hold := syncRegistry[name].Hold
	if hold == nil {
		return syncMap{}, syncMap{}, nil
	}
	return hold(ctx, s.p, remote)
}

func (s nativeStorage) SyncMissing(ctx context.Context) ([]syncMap, error) {
	return s.p.credentialMissing(ctx)
}
