package main

import (
	"context"
	"testing"
	"time"
)

type pageAccount struct {
	testAccount
	grant pageGrant
}

func (a *pageAccount) PageGrant(string) (pageGrant, bool) { return a.grant, true }

func TestPageCallLifetime(t *testing.T) {
	a := &pageAccount{grant: pageGrant{Account: "a", Client: "c", Method: "account-grant", Revision: "1"}}
	a.done = make(chan struct{})
	a.b = accountBinding{API: "https://api.invalid", Relay: "https://relay.invalid", Account: "a", Device: "local",
		Machine: "host", Credential: "ref", Generation: "1", Inode: 1, Keyspace: "acct:a",
		Root: page64(make([]byte, 32)), Digest: page64(make([]byte, 32)), Incarnation: page64(make([]byte, 16))}
	pages := managedPages{committed: make(map[pageCall]pageBinding)}
	p := pageProof{SessionID: "s", CallID: "call", Execution: "run", Client: "c", Owner: "owner", Device: "sender"}
	activate := func() {
		revoke, ok := accountActivate(a)
		if !ok {
			t.Fatal("account activation")
		}
		t.Cleanup(revoke)
	}
	activate()
	if !pages.Propose(p) || pages.Commit("another") || pages.Commit(p.Execution) || !pages.Propose(p) {
		t.Fatal("an execution must confirm its own proposal once")
	}
	a.grant.Revoked = true
	if pages.Commit(p.Execution) {
		t.Fatal("revoked while awaiting confirmation")
	}
	a.grant.Revoked = false
	if !pages.Propose(p) || !pages.Commit(p.Execution) {
		t.Fatal("valid confirmation")
	}
	current := func() bool {
		got, ok := pages.Current(p.SessionID, p.CallID)
		return ok && got.Account == "a" && got.Device == p.Device && got.Machine == a.b.Device
	}
	if !current() || pages.Propose(p) {
		t.Fatal("lost or replayed accepted call")
	}
	a.grant.Revision = "2"
	if current() {
		t.Fatal("replacement client inherited the call")
	}
	a.grant.Revision = "1"
	activate()
	if current() {
		t.Fatal("signing back in restored a previous call")
	}
}

func TestLoginLoss(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	s := &loginSession{ctx: ctx, cancel: cancel, confirmed: time.Now().UnixMilli(), adk: []byte{1}}
	if !s.inWindow(s.confirmed+loginWindowMS) || s.inWindow(s.confirmed+loginWindowMS+1) {
		t.Fatal("wrong last confirmed millisecond")
	}
	if revoke, ok := loginActivated(s); ok || revoke != nil {
		t.Fatal("session activated without a supervisor")
	}
	o := loginOwner{session: s, applying: true}
	o.row.Token = "synthetic"
	key := loginAnswerKey(o.row.Token, "GET", "/v1/keys", nil)
	o.renewal = &loginRenewal{token: o.row.Token, until: time.Now().Add(time.Minute), session: s,
		answers: map[string]loginAnswer{key: {status: 403}}}
	if o.recheck() != 403 || ctx.Err() == nil || s.adk[0] != 0 || o.renewal.usable(&o) {
		t.Fatal("denied renewal left a live session")
	}
	if _, ok := o.take(o.row.Token, "GET", "/v1/keys", nil); ok {
		t.Fatal("reused a stale reply")
	}
	p := &syncAccount{source: &activation{loginSession: s}, t: &syncTxn{}, adapters: map[string]bool{}, credentials: map[string]*credentialAdapter{}}
	p.storage = nativeStorage{p}
	for _, ns := range []string{"secrets", "ssh-keys", "sign-ins"} {
		p.syncRegister(ns)
		if rows, _, err := p.storageList(ns); err == nil || rows != nil || p.storageApply(ns, syncListing{}, syncListing{}) == nil ||
			p.credentialReplay(syncWriteOp{Name: "commit:" + ns}) || p.credentialReplay(syncWriteOp{Name: "apply:" + ns}) {
			t.Fatalf("%s: lost access treated as an empty source or allowed a write", ns)
		}
	}
}
