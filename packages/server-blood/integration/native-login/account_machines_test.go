package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

const machineSelf = "device-this-0001"
const machineOther = "device-other-001"

type machineFixture struct {
	ask       machineAsk
	host      *loginOwner
	key       loginPair
	instances any
	status    int
	during    func()
	grants    int
	owner     string
	asks      string
}

func (f *machineFixture) sign(t *testing.T, purpose string, fields ...string) string {
	t.Helper()
	_, key, ok := loginKeys{Enc: f.key, Sign: f.key}.open()
	if !ok {
		t.Fatal("machine key")
	}
	return page64(loginSignature(key, pageHash(pageAAD(append([]string{loginLabel + purpose, "acct:owner", "incarnation"}, fields...)...))))
}

func machineSetup(t *testing.T) *machineFixture {
	t.Helper()
	enc, sign, ok := loginGenerate()
	_, other, valid := loginGenerate()
	if !ok || !valid {
		t.Fatal("keys")
	}
	f := &machineFixture{key: other, status: 200, instances: []any{}, owner: "owner", asks: machineOther}
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if f.during != nil {
			f.during()
		}
		if r.Header.Get("Authorization") != "Bearer oc_app_fixture" || f.status != 200 {
			w.WriteHeader(max(f.status, 401))
			return
		}
		reply := json.NewEncoder(w)
		switch r.URL.Path {
		case "/v1/instances":
			reply.Encode(syncMap{"instances": f.instances})
		case "/v1/devices":
			reply.Encode(syncMap{"devices": []syncMap{{"id": machineSelf, "kind": "server", "name": "hub"},
				{"id": machineOther, "kind": "desktop", "name": "studio"}, {"id": "device-phone-001", "kind": "mobile", "name": "phone"}}})
		case "/v1/connect-grants":
			f.grants++
			reply.Encode(syncMap{"grant": "oc_grant_fixture", "expiresIn": 60})
		case "/v1/connect-grants/verify":
			reply.Encode(syncMap{"account": syncMap{"id": f.owner}, "device": syncMap{"id": f.asks, "kind": "desktop", "name": "studio", "platform": nil}, "access": "owner"})
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(service.Close)
	dir := t.TempDir()
	if os.Chmod(dir, 0700) != nil {
		t.Fatal("profile")
	}
	var st syscall.Stat_t
	if syscall.Stat(dir, &st) != nil {
		t.Fatal("stat")
	}
	now := time.Now().UnixMilli()
	row := loginRecord{API: service.URL, Account: "owner", Device: machineSelf, Token: "oc_app_fixture", Profile: json.RawMessage(`{}`),
		Avatar: json.RawMessage(`null`), Signed: 1, Machine: pageJSON(syncMap{"lastHeartbeatAt": now, "accessEpoch": 1, "instanceId": "instance-here"})}
	files := loginFiles{path: dir, dev: uint64(st.Dev), ino: st.Ino, accounts: page64(pageHash(nil)), keys: page64(pageHash(nil))}
	store := loginStore{1, []json.RawMessage{pageJSON(row)}, []loginPending{}}
	if !files.save(loginAccounts, store) {
		t.Fatal("save")
	}
	e, s, ok := loginKeys{Enc: enc, Sign: sign}.open()
	if !ok {
		t.Fatal("open")
	}
	session := &loginSession{b: accountBinding{Keyspace: "acct:owner", Incarnation: "incarnation"}, snapshot: files, enc: e, sign: s,
		directory: []pageMember{{ID: machineSelf, Sign: sign.Public}, {ID: machineOther, Sign: other.Public}}}
	session.arm(now)
	f.host = &loginOwner{api: service.URL, files: files, row: row, store: store, session: session}
	old := loginHost
	loginHost = f.host
	t.Cleanup(func() { loginHost = old; session.Lock() })
	f.ask = machineAsk{loginWire: loginWire{Path: dir, Dev: uint64(st.Dev), Inode: st.Ino, API: service.URL, Op: "machines"}, Account: "owner"}
	return f
}

func (f *machineFixture) call(t *testing.T) map[string]any {
	t.Helper()
	var v map[string]any
	if json.Unmarshal(pageJSON(machineExchange(f.ask)), &v) != nil || v == nil {
		t.Fatal("no answer")
	}
	return v
}

func TestAccountMachinesKeepOnlySignedAddresses(t *testing.T) {
	f := machineSetup(t)
	jwk := machineJWK{"EC", "P-256", "xx", "yy"}
	relay := "wss://relay.example/ws"
	list := func(lanSig, relaySig string) []any {
		f.instances = []syncMap{{"id": "instance-1", "deviceId": machineOther, "name": "studio", "online": true, "lastSeenAt": 5, "relayServerId": "server-studio",
			"endpoints": syncMap{"lanUrl": "http://192.168.1.4:3000", "lanSig": lanSig, "relayRoute": syncMap{"relayUrl": relay, "hostEncPubJwk": jwk, "sig": relaySig}}}}
		v := f.call(t)
		first := v["machines"].([]any)[0].(map[string]any)
		if v["status"] != "ok" || first["serverId"] != "server-studio" || first["surface"] != "desktop" {
			t.Fatalf("list %v", v)
		}
		return first["routes"].([]any)
	}
	lan := f.sign(t, "direct route", "instance-1", machineOther, "http://192.168.1.4:3000")
	signed := f.sign(t, "relay route", "instance-1", machineOther, "server-studio", relay, string(pageJSON(jwk)))
	if got := list(lan, signed); len(got) != 2 {
		t.Fatalf("signed routes %v", got)
	}
	// Signed for another address, and signed for another machine.
	if got := list(f.sign(t, "direct route", "instance-1", machineOther, "http://evil.example"), f.sign(t, "relay route", "instance-2", machineOther, "server-studio", relay, string(pageJSON(jwk)))); len(got) != 0 {
		t.Fatalf("forged routes %v", got)
	}
	// A device removed from the account's keys no longer vouches for its address.
	gone := uint64(2)
	f.host.session.directory[1].Revoked = &gone
	if got := list(lan, signed); len(got) != 0 {
		t.Fatalf("revoked member %v", got)
	}
}

func TestAccountMachinesFailureIsNotAnEmptyList(t *testing.T) {
	f := machineSetup(t)
	for status, want := range map[int]string{500: "unreachable", 429: "unreachable", 401: "not_signed_in"} {
		f.status = status
		if v := f.call(t); v["status"] != want || v["machines"] != nil {
			t.Fatalf("%d: %v", status, v)
		}
	}
	f.status, f.instances = 200, nil
	if v := f.call(t); v["status"] != "unreachable" {
		t.Fatalf("no instances: %v", v)
	}
}

func TestAccountMachinesGrant(t *testing.T) {
	f := machineSetup(t)
	f.ask.Op, f.ask.Instance, f.ask.Device = "connect", "instance-1", machineOther
	v := f.call(t)
	proof, _ := v["proof"].(map[string]any)
	if v["status"] != "ok" || proof["deviceId"] != machineSelf || strings.Contains(string(pageJSON(v)), "oc_app_") {
		t.Fatalf("grant %v", v)
	}
	// The receiving machine's own check accepts it, and only for that machine.
	var req registryRequest
	req.Grant, req.Proof.DeviceID, req.Proof.Nonce, req.Proof.Sig, req.Proof.At =
		"oc_grant_fixture", machineSelf, proof["nonce"].(string), proof["sig"].(string), int64(proof["at"].(float64))
	pub := pageBytes(f.host.session.directory[0].Sign)
	at := accountBinding{Keyspace: "acct:owner", Incarnation: "incarnation", Device: machineOther}
	if registryProof(at, req, pub, "instance-2") {
		t.Fatal("proof opened another machine")
	}
	if !registryProof(at, req, pub, "instance-1") || registryProof(at, req, pub, "instance-1") {
		t.Fatal("proof must hold exactly once")
	}
	f.ask.Account = "somebody"
	if v := f.call(t); v["status"] != "not_signed_in" || f.grants != 1 {
		t.Fatalf("other account %v", v)
	}
	f.ask.Account = "owner"
	f.host.session.Lock()
	if v := f.call(t); v["status"] != "needs_enrolment" || f.grants != 1 {
		t.Fatalf("locked keys %v", v)
	}
}

func TestAccountMachinesVerify(t *testing.T) {
	f := machineSetup(t)
	f.ask.Op, f.ask.Grant = "verify", "oc_grant_fixture"
	prove := func(instance, nonce string, at time.Time) {
		f.ask.Proof.DeviceID, f.ask.Proof.Nonce, f.ask.Proof.At = machineOther, page64(pageHash([]byte(nonce))[:16]), at.UnixMilli()
		f.ask.Proof.Sig = f.sign(t, "connect", "oc_grant_fixture", instance, machineSelf, machineOther, f.ask.Proof.Nonce, strconv.FormatInt(f.ask.Proof.At, 10))
	}
	check := func(name, status, code string) {
		t.Helper()
		if v := f.call(t); v["status"] != status || code != "" && v["code"] != code {
			t.Fatalf("%s: %v", name, v)
		}
	}
	account := f.host.row.Account
	key := browserKey(account, machineOther)
	settled := func(live map[string]bool) {
		browserMu.Lock()
		defer browserMu.Unlock()
		h := &browserHost
		h.verdicts, h.settled = map[string]browserVerdict{}, map[string]browserSettled{account: {seq: 1, revision: 1, digest: "one", live: live}}
	}
	known := func() bool {
		browserMu.Lock()
		defer browserMu.Unlock()
		return browserHost.verdicts[key].live
	}
	settled(map[string]bool{machineOther: true})
	prove("instance-here", "one", time.Now())
	check("proven", "ok", "")
	if !known() {
		t.Fatal("the device that was just let in has to be asked about again")
	}
	settled(map[string]bool{})
	prove("instance-here", "one more", time.Now())
	check("proven once more", "ok", "")
	if known() {
		t.Fatal("a device the last list does not hold counts as known")
	}
	settled(map[string]bool{machineOther: true})
	check("the same proof again", "refused", "bad_proof")
	prove("instance-else", "two", time.Now())
	check("proof for another machine", "refused", "bad_proof")
	prove("instance-here", "three", time.Now().Add(-6*time.Minute))
	check("old proof", "refused", "bad_proof")
	prove("instance-here", "four", time.Now())
	f.asks = machineSelf
	check("grant of another device", "refused", "bad_proof")
	if known() {
		t.Fatal("a refused device counts as known")
	}
	f.asks, f.owner = machineOther, "somebody"
	check("another account", "rejected", "")
	f.owner = "owner"
	gone := uint64(3)
	f.host.session.directory[1].Revoked = &gone
	check("removed device", "refused", "device_not_member")
	f.host.session.Lock()
	check("no keys here", "refused", "machine_not_enrolled")
}

func TestAccountMachinesClaimTheirServer(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	f := machineSetup(t)
	claims, answer := 0, 200
	server := relayIdentity(key)
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			PublicKeyJwk map[string]string
			TS           int64
			Sig          string
		}
		if r.URL.Path != "/v1/instances/self/relay-claim" || json.NewDecoder(r.Body).Decode(&body) != nil || body.PublicKeyJwk["d"] != "" {
			w.WriteHeader(400)
			return
		}
		claims++
		point, _ := key.PublicKey.Bytes()
		if !machineVerify(point, pageBytes(body.Sig), []byte(strconv.FormatInt(body.TS, 10)+".claim."+server+"."+machineSelf)) || answer != 200 {
			w.WriteHeader(max(answer, 400))
			return
		}
		json.NewEncoder(w).Encode(syncMap{"relayServerId": server})
	}))
	defer service.Close()
	files := f.host.files
	none := claimFacts{nil, "none"}
	ask := func(facts claimFacts, last int64) string {
		_, state := claimServer(files, service.URL, "oc_app_fixture", machineSelf, facts, last)
		return state
	}
	// The account row names the service it belongs to.
	f.host.row.API = service.URL
	if !files.save(loginAccounts, loginStore{1, []json.RawMessage{pageJSON(f.host.row)}, []loginPending{}}) {
		t.Fatal("save")
	}
	if ask(none, 0) != "" || claims != 0 {
		t.Fatal("claimed without an identity")
	}
	raw, _ := key.Bytes()
	secret := pushJWK(key)
	secret["d"] = url64.EncodeToString(raw)
	if os.WriteFile(files.path+"/"+pushIdentityFile, pageJSON(syncMap{"signingKey": syncMap{"privateJwk": secret, "publicJwk": pushJWK(key)}}), 0600) != nil {
		t.Fatal("identity")
	}
	if ask(none, 0) != "claimed" || claims != 1 {
		t.Fatal("not claimed")
	}
	if ask(claimFacts{&server, "claimed"}, 0) != "" || claims != 1 {
		t.Fatal("claimed twice")
	}
	answer = 409
	if ask(none, 0) != "conflict" || ask(claimFacts{&server, "conflict"}, time.Now().UnixMilli()) != "" || claims != 2 {
		t.Fatal("conflict must wait")
	}
	files.save(loginAccounts, loginStore{1, []json.RawMessage{}, []loginPending{}})
	if ask(none, 0) != "" || claims != 2 {
		t.Fatal("claimed after sign-out")
	}
}

func TestAccountMachinesSignedOutMeanwhile(t *testing.T) {
	f := machineSetup(t)
	f.ask.Op, f.ask.Instance, f.ask.Device = "connect", "instance-1", machineOther
	f.during = func() {
		files := f.host.files
		files.save(loginAccounts, loginStore{1, []json.RawMessage{}, []loginPending{}})
	}
	if v := f.call(t); v["status"] == "ok" || v["grant"] != nil {
		t.Fatalf("grant after sign-out %v", v)
	}
}
