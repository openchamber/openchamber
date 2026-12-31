package main

import (
	"context"
	"testing"
	"time"
)

type testAccount struct {
	b     accountBinding
	done  chan struct{}
	start chan struct{}
}

func (s *testAccount) Binding() accountBinding { return s.b }
func (s *testAccount) Current() bool           { return true }
func (s *testAccount) Done() <-chan struct{}   { return s.done }
func (s *testAccount) Sign([]byte) ([]byte, bool) {
	close(s.done)
	return []byte("stale"), true
}
func (s *testAccount) Derive([]byte) ([]byte, bool)     { return nil, false }
func (s *testAccount) SyncKey() ([]byte, bool)          { return []byte("synthetic"), true }
func (s *testAccount) EncryptionPublic() ([]byte, bool) { return []byte("public"), true }
func (s *testAccount) Relay(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	return 202, []byte("relay"), nil
}
func (s *testAccount) Request(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	close(s.start)
	<-ctx.Done()
	return 200, []byte("late"), nil
}

func TestLease(t *testing.T) {
	if _, ok := accountAcquire(); ok {
		t.Fatal("unbound source")
	}
	makeSource := func() *testAccount {
		return &testAccount{accountBinding{API: "https://api.invalid", Relay: "https://relay.invalid", Account: "owner", Device: "device",
			Machine: "machine", Generation: "generation", Incarnation: "current", Credential: "ref",
			Keyspace: "space", Root: "root", Digest: "head", Inode: 1}, make(chan struct{}), make(chan struct{})}
	}
	s := makeSource()
	closeSync, ok := activateLease(&localSyncActive, makeSource())
	if !ok {
		t.Fatal("local sync unavailable")
	}
	defer closeSync()
	if _, ok := accountAcquire(); ok {
		t.Fatal("local sync granted supervisor access")
	}
	local, ok := localSyncActive.Load().acquire()
	if !ok {
		t.Fatal("missing local sync lease")
	}
	defer local.Close()
	revoke, ok := accountActivate(s)
	if !ok {
		t.Fatal("initial binding")
	}
	first, ok := accountAcquire()
	if !ok {
		t.Fatal("first lease")
	}
	defer first.Close()
	closeSync()
	if local.Current() || !first.Current() {
		t.Fatal("local sign-out crossed lease boundaries")
	}
	if _, ok := first.SyncKey(); ok {
		t.Fatal("policy denied")
	}
	for _, path := range []string{"https://remote.invalid/v1/sync", "//remote.invalid", "/v1/%2e%2e/key", "/a"} {
		if _, _, err := first.Request(context.Background(), "GET", path, nil); err == nil {
			t.Fatal("untrusted path")
		}
	}
	for _, path := range []string{"/v1/sync", "/a/%2e%2e/v1/sync", "/account", "https://remote.invalid/a"} {
		if _, _, err := first.Relay(context.Background(), "GET", path, nil); err == nil {
			t.Fatal("relay crossed origin or path boundary")
		}
	}
	if code, data, err := first.Relay(context.Background(), "GET", "/a/share", nil); code != 202 || err != nil || string(data) != "relay" {
		t.Fatal("relay unavailable")
	}
	if data, ok := first.EncryptionPublic(); !ok || string(data) != "public" {
		t.Fatal("missing public key")
	}
	done := make(chan bool, 1)
	go func() {
		status, data, err := first.Request(context.Background(), "GET", "/v1/sync", nil)
		done <- status == 0 && data == nil && err != nil
	}()
	<-s.start
	stop, ok := accountActivate(makeSource())
	if !ok {
		t.Fatal("replace")
	}
	defer stop()
	revoke()
	select {
	case good := <-done:
		if !good || first.Current() {
			t.Fatal("old result accepted")
		}
	case <-time.After(time.Second):
		t.Fatal("pending request not stopped")
	}
	next, ok := accountAcquire()
	if !ok {
		t.Fatal("stale revoke affected new generation")
	}
	defer next.Close()
	if data, ok := next.Sign(nil); data != nil || ok || next.Current() {
		t.Fatal("accepted signature after loss")
	}
}
