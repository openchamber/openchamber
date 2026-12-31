package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

const vouchFirst, vouchSecond = "device-first-001", "device-second-02"

// The account service of one account with a ready keyspace.
type vouchService struct {
	sync.Mutex
	heads     []map[string]string
	pin       loginSetup
	requests  []enrolRequest
	wrap      string
	challenge *enrolChallenge
	reveal    string
	fails     int
}

func (v *vouchService) serve(t *testing.T, keyring string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		v.Lock()
		defer v.Unlock()
		reply := json.NewEncoder(w)
		switch r.URL.Path {
		case "/v1/instances/heartbeat":
			reply.Encode(enrolMap{"instance": enrolMap{"id": "machine"}, "nextHeartbeatSec": 120,
				"owner": enrolMap{"accountId": "owner", "accessEpoch": 1}, "liveDeviceIds": []string{vouchFirst, vouchSecond}})
		case "/v1/keys":
			reply.Encode(enrolMap{"state": "ready", "head": v.pin.Head, "incarnation": v.pin.Incarnation, "generation": 1,
				"enrolled":    strings.HasSuffix(r.Header.Get("Authorization"), vouchFirst) || len(v.heads) > 1,
				"hasRecovery": true, "revocations": []string{}, "devices": []string{}, "pendingEnrolments": v.requests})
		case "/v1/keys/heads":
			reply.Encode(enrolMap{"heads": v.heads})
		case "/v1/keys/keyring":
			reply.Encode(enrolMap{"generation": 1, "keyring": keyring})
		case "/v1/devices":
			reply.Encode(enrolMap{"devices": []enrolMap{{"id": vouchSecond, "kind": "server"}}})
		case enrolPath:
			var pending enrolRequest
			json.NewDecoder(r.Body).Decode(&pending)
			pending.DeviceID, pending.CreatedAt = vouchSecond, time.Now().Unix()
			v.requests = []enrolRequest{pending}
			reply.Encode(enrolMap{"expiresAt": pending.CreatedAt + 300})
		default:
			step := r.URL.Path[strings.LastIndex(r.URL.Path, "/")+1:]
			var body struct {
				Head         map[string]string
				Wrap, Secret string
			}
			json.NewDecoder(r.Body).Decode(&body)
			switch step {
			case "reveal":
				v.reveal = body.Secret
				reply.Encode(enrolMap{"ok": true})
			case "fail":
				v.fails++
				reply.Encode(enrolMap{"status": "pending"})
			case "approve":
				v.approve(body.Head, body.Wrap)
				reply.Encode(enrolMap{"ok": true, "head": v.pin.Head})
			default:
				if r.Method == "DELETE" && v.wrap == "" {
					v.requests = []enrolRequest{}
					reply.Encode(enrolMap{"status": "cancelled"})
					return
				}
				if r.Method == "DELETE" {
					w.WriteHeader(409)
					return
				}
				answer := enrolMap{"status": "pending", "challenge": v.challenge}
				if v.reveal != "" {
					answer["reveal"] = v.reveal
				}
				if v.wrap != "" {
					answer = enrolMap{"status": "approved", "wrap": v.wrap}
				}
				reply.Encode(answer)
			}
		}
	}
}

func (v *vouchService) approve(head map[string]string, wrap string) {
	v.heads, v.wrap, v.requests = append(v.heads, head), wrap, []enrolRequest{}
	v.pin.Head = loginPin{uint64(len(v.heads)), page64(pageHash(pageBytes(head["bytes"])))}
}

func vouchPair(t *testing.T) (*vouchService, *loginOwner, *loginOwner) {
	draft := loginPrepare("owner", vouchFirst, nil)
	var setup struct {
		Head    map[string]string
		Keyring string
	}
	v := &vouchService{requests: []enrolRequest{}}
	if draft == nil || json.Unmarshal(draft.body, &setup) != nil || json.Unmarshal(draft.keys.Pending, &v.pin) != nil {
		t.Fatal("setup")
	}
	v.heads = []map[string]string{setup.Head}
	service := httptest.NewServer(v.serve(t, setup.Keyring))
	t.Cleanup(service.Close)
	open := func(device string, keys *loginKeys) *loginOwner {
		q := loginWire{Path: t.TempDir(), API: service.URL}
		var st syscall.Stat_t
		if os.Chmod(q.Path, 0700) != nil || syscall.Stat(q.Path, &st) != nil {
			t.Fatal("profile")
		}
		q.Dev, q.Inode = st.Dev, st.Ino
		o := loginLoad(q)
		row := loginRecord{API: q.API, Device: device, Account: "owner", Token: "oc_app_" + device, Profile: json.RawMessage(`{"email":"owner@example.invalid"}`)}
		if o == nil || !o.files.save(loginAccounts, loginStore{1, []json.RawMessage{pageJSON(row)}, []loginPending{}}) {
			t.Fatal("save")
		}
		o = loginLoad(q)
		if keys != nil {
			o.keys.Accounts["owner"] = pageJSON(keys)
			if !o.files.save(loginKeyFile, o.keys) {
				t.Fatal("keys")
			}
		}
		if o.heartbeat(time.Now().UnixMilli()) != 200 || keys != nil && o.unlock() != 200 {
			t.Fatal("lease")
		}
		t.Cleanup(o.lock)
		return o
	}
	return v, open(vouchFirst, &draft.keys), open(vouchSecond, nil)
}

func vouchIdentity(t *testing.T, o *loginOwner) string {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	jwk := pushJWK(key)
	d, _ := key.Bytes()
	raw := pageJSON(map[string]any{"signingKey": map[string]any{"publicJwk": jwk,
		"privateJwk": map[string]string{"kty": "EC", "crv": "P-256", "x": jwk["x"], "y": jwk["y"], "d": page64(d)}}})
	if os.WriteFile(o.files.path+"/"+pushIdentityFile, raw, 0600) != nil {
		t.Fatal("identity")
	}
	if _, err := relaySigningKeyAt(o); err != nil {
		t.Fatal("identity format: ", err)
	}
	return relayIdentity(key)
}

func relaySigningKeyAt(o *loginOwner) (*ecdsa.PrivateKey, error) {
	dir := o.files.directory()
	defer dir.Close()
	return relaySigningKey(int(dir.Fd()), relayFrame{Op: "sign"})
}

func TestEnrolmentMatchVectors(t *testing.T) {
	var v map[string]any
	if json.Unmarshal([]byte(enrolMatchVectors), &v) != nil {
		t.Fatal("vectors")
	}
	s := func(name string) string { return v[name].(string) }
	for _, c := range [][4]string{{"code", "encPub", "signPub", "approverSignPub"},
		{"codeWithOtherEnc", "otherEncPub", "signPub", "approverSignPub"}, {"codeWithOtherSign", "encPub", "otherSignPub", "approverSignPub"}} {
		if got := enrolMatch(s("enrolmentId"), s(c[1]), s(c[2]), s(c[3]), s("nonce"), s("secret")); got != s(c[0]) {
			t.Fatal(c[0], got)
		}
	}
}

func TestEnrolmentLinks(t *testing.T) {
	if got := enrolLink("add-device", "acc_1", "123456789ABC", "enr-1"); got != "openchamber://add-device?a=acc_1&c=123456789ABC&e=enr-1" {
		t.Fatal(got)
	}
	if got := enrolLink("join-account", "acc_1", "123456789ABC", ""); got != "openchamber://join-account?a=acc_1&c=123456789ABC" {
		t.Fatal(got)
	}
}

// The hub admits a request only through its own invitation code, and a code
// that does not fit leaves the other device's attempts alone.
func TestInvitationAdmitsOnlyItsOwnCode(t *testing.T) {
	v, hub, machine := vouchPair(t)
	if status, _ := machine.invite(); status != 409 {
		t.Fatal("a device without keys invited another one")
	}
	_, invite := hub.invite()
	if status, _ := machine.startEnrol("123456789ABC"); status != 200 {
		t.Fatal("start", status)
	}
	if status, r := hub.admitInvited(); status != 200 || r["approved"] != false || r["open"] != true || v.fails != 0 {
		t.Fatal("a stranger's request", status, r, v.fails)
	}
	if status, _ := machine.startEnrol(invite["code"].(string)); status != 200 {
		t.Fatal("restart", status)
	}
	if status, r := hub.admitInvited(); status != 200 || r["approved"] != true || hub.invitation != nil {
		t.Fatal("invited request", status, r)
	}
	if status := machine.settleEnrol(false); status != 200 {
		t.Fatal("grant", status)
	}
}

func TestClaimIsBoundToMachineHubAndRequest(t *testing.T) {
	v, hub, machine := vouchPair(t)
	hubID, machineID := vouchIdentity(t, hub), vouchIdentity(t, machine)
	if status, _ := machine.claimEnrol(hubID, "nonce"); status != 404 {
		t.Fatal("claim without a request", status)
	}
	if status, _ := machine.startEnrol("123456789ABC"); status != 200 {
		t.Fatal("start", status)
	}
	status, claim := machine.claimEnrol(hubID, "nonce")
	wire := json.RawMessage(pageJSON(claim))
	if status != 200 {
		t.Fatal("claim", status)
	}
	for _, c := range [][3]string{{hubID, hubID, "nonce"}, {machineID, machineID, "nonce"}, {machineID, hubID, "another"}} {
		if status, r := hub.vouchEnrol(c[0], c[1], c[2], wire); status != 404 || r != nil {
			t.Fatal("accepted a claim for other parties", c, status)
		}
	}
	changed := json.RawMessage(strings.Replace(string(wire), "1234-5678-9ABC", "1234-5678-9ABD", 1))
	if status, _ := hub.vouchEnrol(machineID, hubID, "nonce", changed); status != 404 {
		t.Fatal("accepted a changed claim", status)
	}
	// The service lists other keys under the same request.
	v.Lock()
	real := v.requests[0]
	stranger, _, _ := loginGenerate()
	v.requests[0].EncPub = stranger.Public
	v.Unlock()
	if status, _ := hub.vouchEnrol(machineID, hubID, "nonce", wire); status != 422 {
		t.Fatal("accepted a swapped request", status)
	}
	v.Lock()
	v.requests[0] = real
	v.Unlock()
	if status, r := hub.vouchEnrol(machineID, hubID, "nonce", wire); status != 200 || r["approved"] != true || r["id"] != real.ID {
		t.Fatal("vouch", status, r)
	}
	if status := machine.settleEnrol(false); status != 200 {
		t.Fatal("grant", status)
	}
	if status, _ := machine.claimEnrol(hubID, "nonce"); status != 404 {
		t.Fatal("claim after joining", status)
	}
}

// A phone approves by comparing codes. Nothing opens until the person says
// here that the code matched, and only that phone's approval counts.
func TestMatchedApprovalWaitsForThePerson(t *testing.T) {
	for _, other := range []bool{false, true} {
		v, phone, machine := vouchPair(t)
		if status, _ := machine.startEnrol("123456789ABC"); status != 200 {
			t.Fatal("start", status)
		}
		nonce := page64(pageRandom(32))
		v.Lock()
		request := v.requests[0]
		v.challenge = &enrolChallenge{Nonce: nonce, Device: vouchFirst}
		v.Unlock()
		if machine.confirmEnrol() != 409 || machine.settleEnrol(false) != 202 {
			t.Fatal("challenge")
		}
		keys, p, _ := machine.pendingEnrol()
		mine := p.match(keys)
		theirs := enrolMatch(request.ID, request.EncPub, request.SignPub, phone.keysOf(t).Sign.Public, nonce, v.reveal)
		if mine == "" || mine != theirs || p.public(keys)["match"] != mine {
			t.Fatal("codes differ", mine, theirs)
		}
		if other {
			// The approval comes from a device other than the compared one.
			stranger, _, _ := loginGenerate()
			p.Challenge.Sign = stranger.Public
			if !machine.storeEnrol(keys, &p) {
				t.Fatal("store")
			}
		}
		v.sealTo(t, phone, request)
		if machine.settleEnrol(false) != 202 || machine.settleEnrol(true) == 200 {
			t.Fatal("opened before the person confirmed")
		}
		want := 200
		if other {
			want = 409
		}
		if status := machine.confirmEnrol(); status != 200 {
			t.Fatal("confirm", status)
		}
		if status := machine.settleEnrol(false); status != want {
			t.Fatal("sealed grant", status, want)
		}
	}
}

func (o *loginOwner) keysOf(t *testing.T) loginKeys {
	var keys loginKeys
	if json.Unmarshal(o.keys.Accounts["owner"], &keys) != nil {
		t.Fatal("keys")
	}
	return keys
}

func (v *vouchService) sealTo(t *testing.T, o *loginOwner, r enrolRequest) {
	s, ok := o.enrolState()
	if !ok {
		t.Fatal("state")
	}
	h, _, ok := o.enrolHead(s, "")
	if !ok {
		t.Fatal("head")
	}
	h.Seq++
	h.Prev = &s.Head.Digest
	h.At = uint64(time.Now().UnixMilli())
	h.Signer.Type, h.Signer.ID = "device", vouchFirst
	h.Devices = append(slices.Clone(h.Devices), pageMember{r.DeviceID, "server", r.EncPub, r.SignPub, h.Seq, nil})
	raw := pageJSON(h)
	sig, _ := o.session.Sign(pageAAD(loginLabel+"head", string(raw)))
	adk, _ := o.session.SyncKey()
	wrap := loginGrant{1, h.Keyspace, h.Incarnation, h.Generation, page64(adk), page64(pageHash(raw))}.seal("device-key", pageBytes(r.EncPub))
	v.Lock()
	defer v.Unlock()
	v.approve(map[string]string{"bytes": page64(raw), "signature": page64(sig)}, wrap)
}

// packages/account-core/vectors/enrolment-match.json. The test sandbox does not mount account-core.
const enrolMatchVectors = `{
 "secret": "hIxnHaX23kuGnVrjN-j7Ty8EtrRptX_DwDC5vQUHzuE",
 "nonce": "DZR9led4rGYCi0N0M6NDBxeA_D2V-82qhIva4ifWLXQ",
 "enrolmentId": "enrol_vectors_0000001",
 "encPub": "BFiCPujQ3w3mIObMMi4VPtuQ0v-Aqa46rw_M3LBqVdsu1m_j52Eb69dEl7tA5-l3K0GsFL5VrsDl-KsMhkd0UHc",
 "signPub": "BEo4B2cIAHSXWwmrhkiXoh6BIH5PS8rjWPC6IWAgy6KkoN9xrtj5h6g4PDoc-8_o91UufBHTF_VXd_uN2ZESVps",
 "approverSignPub": "BA1f7FJLBXdOsWa-RrNdIvNq9uOY78FD3G_42cWdOonWQghpr7QMi6_zn0aesgh-lQwLp8IsXmJdla66HgI4b24",
 "code": "452671",
 "otherEncPub": "BHA4DBP6QVHyQtsZ2DrZosn1-CaA6ZjVI8CXA2Suwm4dXabOjYTo7TMEHBiV9hO4Mi9hQvLED3gjl8RayAlRmBA",
 "codeWithOtherEnc": "336405",
 "otherSignPub": "BJ620q4hg6tHAFzAPkMDn8ru_pzc_M0EjCHF_xM7hR14HlCRhoqX2ASM755ZUeSAfIG3inUdilcr74iIZShHG_U",
 "codeWithOtherSign": "097350"
}`
