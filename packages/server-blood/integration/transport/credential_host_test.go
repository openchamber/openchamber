package main

import (
	"context"
	"os"
	"syscall"
	"testing"
)

type hostFixture struct {
	*testAccount
	root, connection, grant string
	incomplete              string
	owners                  credentialBindings
}

func (s *hostFixture) SyncDirectory() string { return s.root + "/config" }
func (s *hostFixture) SyncMaterial() ([]byte, []byte, uint32, bool) {
	return make([]byte, 32), make([]byte, 32), 1, true
}
func (s *hostFixture) SyncCredentialOwners(b accountBinding) (credentialBindings, bool) {
	return s.owners, b == s.b
}

func activateHost(t *testing.T, root string) (*hostFixture, func(), func() *syncAccount) {
	t.Helper()
	if err := os.Chmod(root, 0700); err != nil {
		t.Fatal(err)
	}
	var st syscall.Stat_t
	if syscall.Stat(root, &st) != nil || os.MkdirAll(root+"/config", 0700) != nil || os.MkdirAll(root+"/account-sync", 0700) != nil {
		t.Fatal("fixture")
	}
	s := &hostFixture{testAccount: &testAccount{done: make(chan struct{}), b: accountBinding{
		API: "https://test.invalid", Account: "owner", Machine: "machine", Credential: "ref", Generation: "1",
		Device: "device_000000000", Incarnation: "first", Keyspace: "space", Root: "root", Digest: "head", Epoch: 1, Allowed: true, Secrets: true, Dev: st.Dev, Inode: st.Ino,
	}}, root: root, grant: "active", connection: "one"}
	revoke, ok := accountActivate(s)
	if !ok {
		t.Fatal("activate")
	}
	t.Cleanup(revoke)
	open := func() *syncAccount {
		t.Helper()
		profile, err := os.Open(root)
		if err != nil {
			t.Fatal("profile")
		}
		dir, err := os.Open(root + "/account-sync")
		if err != nil {
			t.Fatal("dir")
		}
		tx := &syncTxn{profile: profile, dir: dir, selection: "-"}
		tx.provider, err = syncAcquire(tx)
		if err != nil || tx.provider == nil {
			t.Fatal("acquire")
		}
		t.Cleanup(tx.close)
		p := tx.provider.(*syncAccount)
		if _, err := p.snapshot(); err != nil {
			t.Fatal("snapshot")
		}
		return p
	}
	return s, revoke, open
}

func (s *hostFixture) bindClient(t *testing.T) {
	root := s.root
	s.owners = credentialBindings{
		Client: managedCredentialOwner{Generation: "one", ConnectionID: func() string { return s.connection },
			Request: func(_ context.Context, g, method, path string, _ []byte) (int, []byte, error) {
				if g != "one" || method != "GET" || path != "/api/credential" {
					t.Fatal("unexpected credential operation")
				}
				return 200, []byte(`{"data":[]}`), nil
			}},
		Grant: func(pin accountBinding, ns string) string {
			if pin != s.b || s.grant == "" {
				return ""
			}
			return s.grant + ns
		},
		Fresh:   func(b accountBinding) bool { return b == s.b },
		DataDir: root, Home: root,
		Scopes: map[string]secretScopeOwner{},
	}
}

func TestCredentialJoint(t *testing.T) {
	root := t.TempDir()
	s, revoke, open := activateHost(t, root)
	assert := func(p *syncAccount, secrets, ssh, signin bool) {
		t.Helper()
		if p.adapters["secrets"] != secrets || p.adapters["ssh-keys"] != ssh || p.adapters["sign-ins"] != signin || !p.adapters["snippets"] {
			t.Fatalf("unexpected admission: secrets=%t, ssh=%t, status=%t, snippets=%t", p.adapters["secrets"], p.adapters["ssh-keys"], p.adapters["sign-ins"], p.adapters["snippets"])
		}
	}
	assert(open(), false, false, false)
	s.bindClient(t)
	assert(open(), false, false, false)
	s.owners.ReadStatus = func(_ context.Context, b accountBinding, g, scope string) ([]byte, error) {
		if b != s.b || g != "activesign-ins" {
			return nil, accountUnavailable
		}
		var data any = []signinRecord{}
		if scope == "claude-code" {
			data = syncMap{"connected": false, "reason": "logged-out"}
		}
		return syncJSON(syncMap{"complete": true, "scope": scope, "data": data}), nil
	}
	s.owners.ApprovePath = func(accountBinding, string, string) bool { return false }
	s.owners.NewIndex = func(b accountBinding, g string) bool { return b == s.b && g == "activessh-keys" }
	// Without the live OAuth status port a partial listing cannot admit sign-ins.
	assert(open(), false, false, false)
	if os.WriteFile(root+"/account-sync/kinds.json", []byte(`{"ssh-keys":true}`), 0600) != nil {
		t.Fatal("opt in")
	}
	assert(open(), false, true, false)
	store, keys := s.bindScopes()
	p := open()
	assert(p, true, true, false)
	h, ok := p.source.(*credentialHost)
	if !ok || h.CredentialConnectionID() != "one" {
		t.Fatal("missing host")
	}
	foreign := s.b
	foreign.Device = "other_0000000000"
	if h.SyncGrant(foreign, "secrets") != "" {
		t.Fatal("foreign grant")
	}
	before, _, err := p.storageList("secrets")
	if err != nil || len(before) != 3 {
		t.Fatal("missing scopes")
	}
	after := syncListing{}
	for _, key := range keys {
		after[key] = credentialItem(syncMap{"value": "next"})
	}
	if p.storageApply("secrets", before, after) != nil {
		t.Fatal("apply")
	}
	for _, key := range keys {
		if !signinSame(store[key], after[key]) {
			t.Fatal("owner missed update")
		}
	}
	for scope := range keys {
		s.incomplete = scope
		assert(open(), false, true, false)
		if _, _, err := p.storageList("secrets"); err == nil {
			t.Fatal("incomplete listing")
		}
		if p.storageApply("secrets", after, before) == nil {
			t.Fatal("write with incomplete source")
		}
	}
	s.incomplete = ""
	s.grant = "new"
	if p.storageApply("secrets", after, before) == nil || h.SyncGrant(s.b, "secrets") != "" {
		t.Fatal("stale grant")
	}
	s.connection = "two"
	if h.CredentialConnectionID() != "" {
		t.Fatal("switched connection")
	}
	assert(open(), false, false, false)
	revoke()
	if p.storageApply("secrets", after, before) == nil {
		t.Fatal("revoked lease")
	}
	for _, key := range keys {
		if !signinSame(store[key], after[key]) {
			t.Fatal("prior values lost")
		}
	}
}

func (s *hostFixture) bindScopes() (syncListing, map[string]string) {
	store := syncListing{}
	keys := map[string]string{"git-identity": "git-identity/one", "extension": "extension/ext-test/two", "config": "config/document/provider/key/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}
	for scope, key := range keys {
		store[key] = credentialItem(syncMap{"value": scope})
		s.owners.Scopes[scope] = secretScopeOwner{
			Read: func(_ context.Context, b accountBinding, g string) (syncListing, error) {
				if scope == s.incomplete || b != s.b || g != "activesecrets" {
					return nil, nil
				}
				return syncListing{key: store[key]}, nil
			},
			Valid: func(_ context.Context, b accountBinding, g, k string, i *syncItem) bool {
				return b == s.b && g == "activesecrets" && k == key
			},
			Import: func(_ context.Context, b accountBinding, g, k string, before, after *syncItem) error {
				if b != s.b || g != "activesecrets" || k != key || !signinSame(store[k], before) {
					return syncChanged
				}
				store[k] = after
				return nil
			},
		}
	}
	return store, keys
}
