package main

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

// Environment overrides must not enable an Account endpoint in the OFF image.
func TestAccountOffImage(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const root, profile = "/tmp/opencode/oc-project-off", "/tmp/opencode/oc-profile-off"
	for _, path := range []string{root, profile} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	// Observe both the supplied override and the address compiled into the
	// loopback build. Reusing an ON build slot must not retain its endpoint.
	sink := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("unexpected outbound request: %s %s", r.Method, r.URL.Path)
		w.WriteHeader(503)
	}))
	sink.Listener.Close()
	listener, err := net.Listen("tcp4", "127.0.0.1:28705")
	if err != nil {
		t.Fatal(err)
	}
	sink.Listener = listener
	sink.Start()
	t.Cleanup(sink.Close)
	token := strings.Repeat("x", 40)
	startNative(t, root, profile, token, "OPENCHAMBER_ACCOUNT_API_URL="+sink.URL,
		"OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG=fixture", "OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE=1",
		"OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION=Basic Zml4dHVyZQ==",
		"OPENCHAMBER_LOCAL_OPENCODE_PORT="+strings.TrimPrefix(sink.URL, "http://127.0.0.1:"))
	client := http.Client{Timeout: 3 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	for _, route := range []string{"GET status?limit=1", "POST sign-in", "GET keys", "GET sync/status", "POST sync/now"} {
		method, path, _ := strings.Cut(route, " ")
		var body io.Reader
		if method == "POST" {
			body = strings.NewReader("{}")
		}
		req, err := http.NewRequest(method, nativeBase+"/api/openchamber-account/"+path, body)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(res.Body)
		res.Body.Close()
		if err != nil || res.StatusCode != 404 || res.Header.Get("Cache-Control") != "no-store" ||
			string(raw) != `{"error":"Accounts are not available on this server","code":"not_launched"}` {
			t.Fatalf("%s: %d cache=%q body=%q err=%v", route, res.StatusCode, res.Header.Get("Cache-Control"), raw, err)
		}
	}
	for _, name := range []string{loginAccounts, loginKeyFile, "account-sync"} {
		if _, err := os.Lstat(profile + "/" + name); !os.IsNotExist(err) {
			t.Fatalf("unexpected Account state: %s", name)
		}
	}
}

// Two private profiles share a directory. Only the remote service is synthetic:
// setup, recovery, comparison, approval and reopening use the native login owner.
func TestAccountDeviceAdmission(t *testing.T) {
	const first, second = "device-first-001", "device-second-02"
	draft := loginPrepare("owner", first, nil)
	var setup struct {
		Head                               map[string]string
		Keyring, RecoveryWrap, RecoveryBox string
	}
	var pin loginSetup
	if draft == nil || json.Unmarshal(draft.body, &setup) != nil || json.Unmarshal(draft.keys.Pending, &pin) != nil {
		t.Fatal("setup")
	}
	heads := []map[string]string{setup.Head}
	requests := []enrolRequest{}
	var wrap string
	var mu sync.Mutex
	var offline bool
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		reply := json.NewEncoder(w)
		switch r.URL.Path {
		case "/v1/instances/heartbeat":
			if offline {
				w.WriteHeader(503)
				return
			}
			reply.Encode(enrolMap{"instance": enrolMap{"id": "machine"}, "nextHeartbeatSec": 120,
				"owner": enrolMap{"accountId": "owner", "accessEpoch": 1}, "liveDeviceIds": []string{first, second}})
		case "/v1/keys/recovery/open":
			reply.Encode(enrolMap{"heads": heads, "recoveryBox": setup.RecoveryBox, "recoveryWrap": setup.RecoveryWrap, "keyring": setup.Keyring})
		case "/v1/keys":
			reply.Encode(enrolMap{"state": "ready", "head": pin.Head, "incarnation": pin.Incarnation, "generation": 1,
				"enrolled":    r.Header.Get("Authorization") == "Bearer oc_app_"+first || len(heads) > 1,
				"hasRecovery": true, "revocations": []string{}, "devices": []string{}, "pendingEnrolments": requests})
		case "/v1/keys/heads":
			reply.Encode(enrolMap{"heads": heads})
		case "/v1/keys/keyring":
			reply.Encode(enrolMap{"generation": 1, "keyring": setup.Keyring})
		case "/v1/devices":
			reply.Encode(enrolMap{"devices": []enrolMap{{"id": second, "kind": "server"}}})
		case enrolPath:
			var pending enrolRequest
			if json.NewDecoder(r.Body).Decode(&pending) != nil {
				t.Error("enrolment")
				return
			}
			pending.DeviceID, pending.CreatedAt = second, time.Now().Unix()
			requests = append(requests, pending)
			reply.Encode(enrolMap{"expiresAt": pending.CreatedAt + 300})
		default:
			if len(requests) == 1 {
				path := enrolPath + "/" + requests[0].ID
				switch r.URL.Path {
				case path + "/approve":
					var update struct {
						Head map[string]string
						Wrap string
					}
					if json.NewDecoder(r.Body).Decode(&update) != nil {
						t.Error("approval")
						return
					}
					heads, wrap = append(heads, update.Head), update.Wrap
					pin.Head = loginPin{2, page64(pageHash(pageBytes(update.Head["bytes"])))}
					reply.Encode(enrolMap{"ok": true, "head": pin.Head})
					return
				case path:
					if wrap == "" {
						reply.Encode(enrolMap{"status": "pending"})
					} else {
						reply.Encode(enrolMap{"status": "approved", "wrap": wrap})
					}
					return
				}
			}
			t.Errorf("unexpected %s %s", r.Method, r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer service.Close()

	profile := func(device string) loginWire {
		q := loginWire{Path: t.TempDir(), API: service.URL}
		var st syscall.Stat_t
		if syscall.Stat(q.Path, &st) != nil {
			t.Fatal("profile")
		}
		q.Dev, q.Inode = st.Dev, st.Ino
		o := loginLoad(q)
		row := loginRecord{API: q.API, Device: device, Account: "owner", Token: "oc_app_" + device, Profile: json.RawMessage(`{"email":"owner@example.invalid"}`)}
		if o == nil || !o.files.save(loginAccounts, loginStore{1, []json.RawMessage{pageJSON(row)}, []loginPending{}}) {
			t.Fatal("save")
		}
		return q
	}
	open := func(q loginWire) *loginOwner {
		o := loginLoad(q)
		if o == nil || o.heartbeat(time.Now().UnixMilli()) != 200 {
			t.Fatal("heartbeat")
		}
		t.Cleanup(o.lock)
		return o
	}
	a, b := profile(first), profile(second)
	owner := open(a)
	owner.keys.Accounts["owner"] = pageJSON(draft.keys)
	if !owner.files.save(loginKeyFile, owner.keys) || owner.unlock() != 200 {
		t.Fatal("initial unlock")
	}
	other := loginPrepare("owner", second, nil)
	if other == nil || owner.restore(other.kit) != "wrong-kit" || !owner.session.Current() {
		t.Fatal("wrong kit disturbed session")
	}
	if result := owner.restore(draft.kit); result != "" || owner.session != nil || owner.unlock() != 200 {
		t.Fatal("restore", result)
	}

	const code = "123456789ABC"
	device := open(b)
	status, pending := device.startEnrol(code)
	if status != 200 {
		t.Fatal("enrol", status)
	}
	device = open(b)
	_, saved, ok := device.pendingEnrol()
	if !ok || device.settleEnrol(false) != 202 {
		t.Fatal("lost pending request on reopen")
	}
	if status, v := owner.admitEnrol(saved.ID, "123456789ABD", enrolCheck, nil); status != 200 || v["check"] != nil {
		t.Fatal("wrong comparison")
	}
	if status, v := owner.admitEnrol(saved.ID, code, enrolCheck, nil); status != 200 || v["check"] == nil || v["check"] != pending["check"] || device.settleEnrol(false) != 202 {
		t.Fatal("comparison changed membership")
	}
	if status, v := owner.admitEnrol(saved.ID, code, enrolTyped, nil); status != 200 || v["approved"] != true || owner.session.Current() {
		t.Fatal("approval", status)
	}
	if device.settleEnrol(false) != 200 || device.session != nil {
		t.Fatal("grant must wait for unlock")
	}
	device = open(b)
	if device.unlock() != 200 || device.session.space.Pin.Seq != 2 {
		t.Fatal("new device pin not durable")
	}

	// A stale directory with valid signatures must not undo the saved admission.
	mu.Lock()
	heads = heads[:1]
	pin.Head = loginPin{1, page64(pageHash(pageBytes(setup.Head["bytes"])))}
	mu.Unlock()
	if old := open(a); old.unlock() != 409 || old.session != nil {
		t.Fatal("accepted directory older than the approving device's pin")
	}
	mu.Lock()
	offline = true
	mu.Unlock()
	beat := device.confirmed
	if device.heartbeat(beat) != 503 || device.due(beat+1) || !device.session.Current() || device.confirmed != beat {
		t.Fatal("outage changed current lease")
	}
	reopened := loginLoad(b)
	if reopened == nil || reopened.heartbeat(beat) != 503 || reopened.unlock() == 200 {
		t.Fatal("offline reopen granted a new session")
	}
	if !device.remove(beat, true) {
		t.Fatal("offline sign out")
	}
	reopened = loginLoad(b)
	if reopened == nil || reopened.index >= 0 || len(reopened.keys.Accounts) != 0 || len(reopened.store.Pending) != 1 {
		t.Fatal("lost offline revocation or retained keys")
	}
}
