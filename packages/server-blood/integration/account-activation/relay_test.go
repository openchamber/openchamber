package main

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func TestManagedRelay(t *testing.T) {
	api, relay := "https://api.openchamber.dev", "https://relay.openchamber.dev"
	if !accountPagesPair(api, relay) || !accountPagesPair("http://localhost:8787", "https://relay.example.test:8443") {
		t.Fatal("refused an Account Pages audience from the launch")
	}
	for _, wrong := range []string{"", "invalid", "http://relay.test", "https://", relay + "/p", relay + "?q", "https://user:key@relay.test"} {
		if accountPagesPair(api, wrong) {
			t.Fatal("wrong Account Pages audience", wrong)
		}
	}
	if accountPagesPair("", relay) {
		t.Fatal("accepted a relay without an Account service")
	}
	t.Run("supervisor", func(t *testing.T) { checkRelay(t, false) })
	t.Run("localCore", func(t *testing.T) { checkRelay(t, true) })
}

func checkRelay(t *testing.T, local bool) {
	var sent atomic.Int32
	account := "oc_app_" + page64(pageRandom(32))
	relay := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "relay.test" || r.URL.Path != "/a/inbox" || r.Header.Get("Authorization") != "Bearer "+account {
			t.Error("wrong Relay route or credential")
			w.WriteHeader(403)
			return
		}
		switch sent.Add(1) {
		case 1:
			w.WriteHeader(403)
		case 2:
			http.Redirect(w, r, "/p", 307)
		default:
			w.WriteHeader(200)
		}
	}))
	defer relay.Close()
	client := *loginClient
	transport := relay.Client().Transport.(*http.Transport).Clone()
	transport.TLSClientConfig.ServerName = "127.0.0.1"
	transport.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
		if addr != "relay.test:443" {
			t.Error("unexpected service")
			return nil, accountUnavailable
		}
		return (&net.Dialer{}).DialContext(ctx, network, relay.Listener.Addr().String())
	}
	defer transport.CloseIdleConnections()
	client.Transport = transport
	previous := loginClient
	loginClient = &client
	defer func() { loginClient = previous }()

	dir := t.TempDir()
	info, err := os.Stat(dir)
	if err != nil {
		t.Fatal(err)
	}
	st := info.Sys().(*syscall.Stat_t)
	b := accountBinding{API: "http://127.0.0.1:28705", Relay: "https://relay.test", Device: "device", Account: "owner", Machine: "machine",
		Credential: "ref", Generation: "generation", Incarnation: page64(pageRandom(16)), Keyspace: "acct:owner",
		Root: page64(pageRandom(32)), Digest: page64(pageRandom(32)), Inode: st.Ino}
	empty := page64(pageHash(nil))
	s := &loginSession{b: b, token: account, snapshot: loginFiles{path: dir, dev: uint64(st.Dev), ino: st.Ino, accounts: empty, keys: empty}}
	s.arm(time.Now().UnixMilli())
	defer s.Lock()
	a := &activation{loginSession: s, binding: b, config: dir, info: info}
	var revoke func()
	var ok bool
	if local {
		s.localConfig = dir
		s.b.Epoch = 1
		s.b.Allowed = true
		s.adk = pageRandom(32)
		a.binding = s.b
		s.space.Pin = loginPin{1, b.Digest}
		s.members = map[string]struct{ Enc, Sign []byte }{b.Device: {Sign: []byte("member")}}
		s.devices = []string{"other"}
		if _, ok := a.publishLocal(); ok {
			t.Fatal("absent device acquired Pages")
		}
		s.devices = []string{b.Device}
		revoke, ok = a.publishLocal()
	} else {
		revoke, ok = accountActivate(a)
	}
	if !ok {
		t.Fatal("activation unavailable")
	}
	defer revoke()
	l, ok := pageAccountAcquire()
	if !ok {
		t.Fatal("no lease")
	}
	defer l.Close()
	pages := &managedPages{}
	p, valid := pages.Identity()
	if !valid || p.Account != b.Account || p.Machine != b.Device || localPageOwner(l) != local {
		t.Fatal("wrong Pages owner or launch mode")
	}
	if local {
		if _, ok := accountAcquire(); ok {
			t.Fatal("local owner granted supervisor access")
		}
		if _, ok := l.g.source.(pageGrantSource); ok {
			t.Fatal("local owner can admit a remote client")
		}
		if _, ok := l.SyncKey(); ok {
			t.Fatal("Pages obtained Sync key")
		}
		if _, _, err := l.Request(t.Context(), "GET", "/v1/keys", nil); err == nil {
			t.Fatal("Pages accessed unrelated Account endpoint")
		}
		sync, ok := localSyncActive.Load().acquire()
		if !ok {
			t.Fatal("missing Sync lease")
		}
		defer sync.Close()
		if _, _, err := sync.Relay(t.Context(), "GET", "/a/inbox", nil); err == nil || sent.Load() != 0 {
			t.Fatal("Sync reached Relay")
		}
	}
	for _, path := range []string{"/p", "/a/%2e%2e/p", "/a/inbox?target=other", "/a/unknown", "/v1/account"} {
		if _, _, err := l.Relay(t.Context(), "GET", path, nil); err == nil || sent.Load() != 0 {
			t.Fatal("unapproved Relay route")
		}
	}
	for i, want := range []int{403, 307, 200} {
		status, _, err := l.Relay(t.Context(), "GET", "/a/inbox", nil)
		if err != nil || status != want || sent.Load() != int32(i+1) || !l.Current() {
			t.Fatalf("request %d: status %d, sent %d, live %t", i, status, sent.Load(), l.Current())
		}
	}
	s.Lock()
	if _, _, err := l.Relay(t.Context(), "GET", "/a/inbox", nil); err == nil || sent.Load() != 3 {
		t.Fatal("revoked session reached Relay")
	}
	if _, ok := pages.Identity(); ok || localPageOwner(l) {
		t.Fatal("revoked owner retained Pages identity")
	}
	if local {
		revoke()
		if _, ok := pageAccountAcquire(); ok {
			t.Fatal("signed-out owner retained Pages")
		}
		// The same profile files alone cannot renew an expired heartbeat.
		expired := &loginSession{b: s.b, token: account, snapshot: s.snapshot, localConfig: dir,
			space: s.space, members: s.members, devices: s.devices}
		expired.arm(time.Now().UnixMilli() - loginWindowMS - 1)
		defer expired.Lock()
		next := &activation{loginSession: expired, binding: expired.b, config: dir, info: info}
		if _, ok := next.publishLocal(); ok {
			t.Fatal("expired owner regained Pages")
		}
	}
}
