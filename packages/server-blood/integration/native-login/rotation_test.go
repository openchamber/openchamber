package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"sync"
	"syscall"
	"testing"
	"time"
)

func TestAccountKeyRotation(t *testing.T) {
	const device = "device-first-001"
	const removed = "device-second-02"
	setup := loginPrepare("owner", device, nil)
	var initial struct {
		Head    map[string]string
		Keyring string
	}
	var pin loginSetup
	if setup == nil || json.Unmarshal(setup.body, &initial) != nil || json.Unmarshal(setup.keys.Pending, &pin) != nil {
		t.Fatal("setup")
	}
	heads := []map[string]string{initial.Head}
	var h pageSignedHead
	if json.Unmarshal(pageBytes(initial.Head["bytes"]), &h) != nil {
		t.Fatal("head")
	}
	// A second signed member must disappear from the next set of wraps.
	enc, sign, ok := loginGenerate()
	_, key, valid := setup.keys.open()
	if !ok || !valid {
		t.Fatal("device keys")
	}
	old := pin.Head.Digest
	h.Seq, h.Prev = 2, &old
	h.Devices = append(h.Devices, pageMember{removed, "server", enc.Public, sign.Public, 2, nil})
	raw := pageJSON(h)
	heads = append(heads, map[string]string{"bytes": page64(raw), "signature": page64(loginSignature(key, pageAAD(loginLabel+"head", string(raw))))})
	pin.Head = loginPin{2, page64(pageHash(raw))}
	revoked := []string{}
	var rows []syncRow
	var mu sync.Mutex
	var recoveryBox, recoveryWrap string
	var rotations int
	conflict := true
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		reply := json.NewEncoder(w)
		switch r.URL.Path {
		case "/v1/instances/heartbeat":
			reply.Encode(syncMap{"instance": syncMap{"id": "machine"}, "nextHeartbeatSec": 120, "owner": syncMap{"accountId": "owner", "accessEpoch": 1}, "liveDeviceIds": []string{device}})
		case "/v1/keys":
			reply.Encode(syncMap{"state": "ready", "head": pin.Head, "incarnation": pin.Incarnation, "generation": h.Generation, "enrolled": true,
				"hasRecovery": true, "revocations": revoked, "devices": []string{}, "pendingEnrolments": []string{}})
		case "/v1/keys/heads":
			reply.Encode(syncMap{"heads": heads})
		case "/v1/keys/keyring":
			reply.Encode(syncMap{"generation": h.Generation, "keyring": initial.Keyring})
		case "/v1/keys/recovery/open":
			reply.Encode(syncMap{"heads": heads, "keyring": initial.Keyring, "recoveryBox": recoveryBox, "recoveryWrap": recoveryWrap})
		case "/v1/sync":
			reply.Encode(syncMap{"generation": h.Generation, "namespaces": []syncMap{{"namespace": "snippets", "version": h.Generation, "items": len(rows)}}})
		case "/v1/sync/snippets":
			reply.Encode(syncMap{"at": h.Generation, "items": rows, "nextAfter": nil})
		case "/v1/keys/rotate":
			if conflict {
				conflict = false
				w.WriteHeader(409)
				return
			}
			var body struct {
				PrevHead, Keyring, RecoveryWrap string
				Head                            map[string]string
				Wraps                           []struct{ DeviceID, Wrap string }
				NewRecovery                     *struct{ RecoveryBox, RecoveryAdmissionHash string }
				Namespaces                      []struct {
					Namespace   string
					BaseVersion uint32
					Cutover     syncRow
				}
			}
			if json.NewDecoder(r.Body).Decode(&body) != nil || body.PrevHead != pin.Head.Digest || len(body.Wraps) != 1 ||
				body.Wraps[0].DeviceID != device || body.Wraps[0].Wrap == "" || len(body.Namespaces) != 1 ||
				body.Namespaces[0].BaseVersion != h.Generation || body.Namespaces[0].Namespace != "snippets" ||
				(len(revoked) == 0) != (body.NewRecovery != nil) {
				t.Error("rotation did not match the previous head, namespace or remaining membership")
				w.WriteHeader(409)
				return
			}
			raw := pageBytes(body.Head["bytes"])
			if json.Unmarshal(raw, &h) != nil || h.Devices[1].Revoked == nil {
				t.Error("missing revocation")
				w.WriteHeader(409)
				return
			}
			rotations++
			revoked = []string{}
			pin.Head = loginPin{h.Seq, page64(pageHash(raw))}
			heads = append(heads, body.Head)
			initial.Keyring, recoveryWrap = body.Keyring, body.RecoveryWrap
			if body.NewRecovery != nil {
				recoveryBox = body.NewRecovery.RecoveryBox
			}
			item := body.Namespaces[0].Cutover
			item.Version, item.Generation, item.Writer = uint64(h.Generation), h.Generation, device
			if len(rows) == 1 {
				rows = append(rows, item)
			}
			for i := range rows {
				if rows[i].Oid == item.Oid {
					rows[i] = item
				}
			}
			sort.Slice(rows, func(i, j int) bool { return rows[i].Oid < rows[j].Oid })
			if rotations == 2 {
				w.WriteHeader(503)
				return
			}
			reply.Encode(syncMap{"ok": true})
		default:
			t.Errorf("unexpected request %s", r.URL.Path)
			w.WriteHeader(404)
		}
	}))
	defer service.Close()
	q := loginWire{Path: t.TempDir(), API: service.URL}
	var st syscall.Stat_t
	if syscall.Stat(q.Path, &st) != nil {
		t.Fatal("profile")
	}
	q.Dev, q.Inode = st.Dev, st.Ino
	o := loginLoad(q)
	row := loginRecord{API: q.API, Device: device, Account: "owner", Token: "oc_app_" + device, Profile: json.RawMessage(`{"email":"owner@example.invalid"}`)}
	o.keys.Accounts[row.Account] = pageJSON(setup.keys)
	if !o.files.save(loginAccounts, loginStore{1, []json.RawMessage{pageJSON(row)}, []loginPending{}}) || !o.files.save(loginKeyFile, o.keys) {
		t.Fatal("profile save")
	}
	open := func() *loginOwner {
		z := loginLoad(q)
		z.rotationAllowed = true
		if z.heartbeat(time.Now().UnixMilli()) != 200 || z.unlock() != 200 {
			t.Fatal("unlock after rotation")
		}
		t.Cleanup(z.lock)
		return z
	}
	o = open()
	first := o.session
	id, adk, _, _ := first.SyncMaterial()
	source := &rotationSource{loginSession: first}
	p := syncAccount{rotation: source, source: source, gen: 1, binding: first.b}
	oid, err := p.objectID("snippets", "global/test.md")
	if err != nil {
		t.Fatal(err)
	}
	sealed, err := p.seal("snippets", oid, syncHeader{"global/test.md", 1, 1, 1, device, false, syncFileType, json.RawMessage(`{}`)}, []byte("original"))
	if err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	rows = []syncRow{{Oid: oid, Writer: device, Generation: 1, Body: page64(sealed), Version: 1, Size: len(sealed), Deleted: new(bool)}}
	revoked = []string{removed}
	mu.Unlock()
	o.lock()
	o = open()
	if first.Current() || o.session.space.Generation != 2 {
		t.Fatal("revocation left old session active")
	}
	var kit string
	original := loginHost
	defer func() { loginHost = original }()
	for generation := uint32(3); generation <= 10; generation++ {
		loginHost = o
		q.Op = "new-kit"
		o.rotationAllowed = false
		if loginExchange(q).(map[string]int)["code"] != 409 || o.draft != nil {
			t.Fatal("created draft without sync rights")
		}
		o.rotationAllowed = true
		kit = loginExchange(q).(map[string]string)["kit"]
		q.Op = "draft"
		view := loginExchange(q).(map[string]string)
		if view["kind"] != "new-kit" || view["kit"] != kit {
			t.Fatal("draft changed before confirmation")
		}
		if o.publish("!") != 400 || !o.session.Current() {
			t.Fatal("wrong check changed keys")
		}
		status := o.publish(kit[len(kit)-4:])
		if generation == 3 && status != 503 || generation != 3 && status != 200 {
			t.Fatal("confirmation", generation, status)
		}
		o = open()
		if o.session.space.Generation != generation || !bytes.Equal(o.session.previousSyncKey(1), adk) || !bytes.Equal(o.session.id, id) {
			t.Fatal("lost original generation", generation)
		}
	}
	source = &rotationSource{loginSession: o.session}
	p = syncAccount{rotation: source, source: source, gen: 10, binding: o.session.b, t: &syncTxn{}}
	batch := syncBatch{syncAccount: &p, name: "snippets", cursor: &syncCursor{}}
	doc := syncMap{"remote": syncMap{}, "digests": syncMap{}, "retired": syncMap{}, "tombstones": syncMap{}}
	if err := batch.pull(doc); err != nil || string(batch.remote["global/test.md"].Body) != "original" {
		t.Fatal("could not read first-generation snippet", err)
	}
	commit, err := batch.push(batch.remote, false)
	var updated struct {
		Generation uint32
		Items      []syncRow
	}
	if err != nil || json.Unmarshal(commit, &updated) != nil || updated.Generation != 10 ||
		len(updated.Items) != 1 || updated.Items[0].Oid != oid {
		t.Fatal("snippet was not refreshed under current key", err)
	}
	header, item, err := p.open("snippets", oid, pageBytes(updated.Items[0].Body))
	if err != nil || header.Sequence != 2 || string(item.Body) != "original" {
		t.Fatal("refreshed snippet changed", err)
	}
	if o.restore(setup.kit) != "wrong-kit" || o.restore(kit) != "" {
		t.Fatal("recovery kit replacement")
	}
	mu.Lock()
	revoked = []string{device}
	mu.Unlock()
	if o.unlock() != 403 || o.session != nil {
		t.Fatal("revoked signer was allowed to rotate")
	}
}
