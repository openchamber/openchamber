package main

import (
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"
)

// account-core keys/keys-api.ts and keys/ceremonies.ts. Every function runs
// inside the queue of its account.
const acctKeysLimit = 20 * time.Second

type acctDeviceKeys struct {
	enc             *ecdh.PrivateKey
	sign            *ecdsa.PrivateKey
	encPub, signPub string
}
type acctUnlocked struct {
	inc  string
	head acctHead
	ring acctRing
}
type acctEnrolment struct {
	ID        string
	Device    string
	Created   float64
	Enc, Sign string
	Nonce     string
	Tag       string
	Commit    string
	Challenge *acctChallenge
	Reveal    string
}
type acctNamed struct {
	ID   string
	Kind string
	Name *string
}
type acctServer struct {
	State       string
	Inc         string
	Generation  uint32
	Head        *loginPin
	Enrolled    bool
	Revocations []string
	Pending     []acctEnrolment
	Devices     []acctNamed
}

func acctCeremonyFail(code, msg string) { acctThrow(failCeremony, code, msg) }

// Which refusals a person can act on. Empty for everything else.
func (f *acctFail) ceremony() (code, msg string) {
	switch f.kind {
	case failCeremony:
		return f.code, f.msg
	case failCore:
		if f.code == "fork-detected" || f.code == "invalid-head" || f.code == "bad-signature" {
			return "fork-detected", f.msg
		}
	case failAPI:
		switch f.code {
		case "head_changed":
			return "head-changed", "The account keys changed meanwhile"
		case "rotation_required":
			return "rotation-required", "A removed device has to be locked out first"
		case "not_enrolled":
			return "not-enrolled", "This device is not part of the account storage"
		}
	}
	return "", ""
}

func acctKeysFail(code string, status int, detail, enrolment string) {
	msg := fmt.Sprintf("Account keys request failed: %s (%d)", code, status)
	if detail != "" {
		msg += ": " + detail
	}
	panic(&acctFail{kind: failAPI, code: code, status: status, msg: msg, enrolment: enrolment})
}

func (e *acctEntry) api(method, path string, body any, read func(*acctShape, map[string]any)) {
	if e.r.stopped || e.r.entry(e.account) != e {
		acctKeysFail("offline", 0, "The account left this machine", "")
	}
	status, raw, cut := e.r.send(method, path, e.token, body, acctKeysLimit)
	good := status >= 200 && status < 300
	if status == 0 || cut && good {
		acctKeysFail("offline", 0, "fetch failed", "")
	}
	v, _ := acctParse(raw)
	if !good {
		m, _ := v.(map[string]any)
		s := &acctShape{}
		text := func(key string) string {
			if value := s.optional(m, key); value != nil {
				return *value
			}
			return ""
		}
		code, detail, state := text("error"), text("message"), text("status")
		if s.bad {
			code, detail, state = "", "", ""
		}
		if code == "" {
			switch {
			case status == 401:
				code = "unauthorized"
			case status >= 500:
				code = "server_error"
			default:
				code = "http_" + itoa(status)
			}
		}
		acctKeysFail(code, status, detail, state)
	}
	s := &acctShape{}
	m := s.object(v)
	if !s.bad && read != nil {
		read(s, m)
	}
	if s.bad {
		acctKeysFail("bad_response", status, "", "")
	}
}

func (s *acctShape) b64(m map[string]any, key string) string {
	text := s.text(m, key)
	if strings.Trim(text, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") != "" {
		s.fail()
	}
	return text
}

// A field that may be null or absent.
func (s *acctShape) maybe64(m map[string]any, key string) string {
	if m[key] == nil {
		return ""
	}
	return s.b64(m, key)
}

func (s *acctShape) device(m map[string]any, key string) string {
	id := s.text(m, key)
	if !pageDeviceID.MatchString(id) {
		s.fail()
	}
	return id
}

func (s *acctShape) challenge(v any) *acctChallenge {
	if v == nil {
		return nil
	}
	m := s.object(v)
	return &acctChallenge{Nonce: s.b64(m, "nonce"), Device: s.text(m, "deviceId")}
}

// Decoding fails outside the schema in main, with another error.
func acctBytes(text string) []byte {
	raw := pageBytes(text)
	if raw == nil && text != "" {
		acctThrow(failCore, "unsupported-format", "Non-canonical base64url")
	}
	return raw
}

func (e *acctEntry) fetchStatus() *acctServer {
	out := &acctServer{}
	e.api("GET", "/v1/keys", nil, func(s *acctShape, m map[string]any) {
		out.State, out.Enrolled = s.text(m, "state"), s.yes(m, "enrolled")
		out.Generation = uint32(s.whole(m, "generation", 0, 1<<32-1))
		s.yes(m, "hasRecovery")
		if inc := s.nullable(m, "incarnation"); inc != nil {
			out.Inc = *inc
			if len(pageBytes(out.Inc)) != 16 {
				s.fail()
			}
		}
		if head, found := m["head"]; !found {
			s.fail()
		} else if head != nil {
			h := s.object(head)
			out.Head = &loginPin{uint64(s.whole(h, "seq", 0, acctSafe)), s.text(h, "digest")}
			if len(pageBytes(out.Head.Digest)) != 32 {
				s.fail()
			}
		}
		if out.State != "none" && out.State != "ready" {
			s.fail()
		}
		out.Revocations = s.texts(m, "revocations")
		for _, v := range s.list(m["pendingEnrolments"]) {
			p := s.object(v)
			row := acctEnrolment{ID: s.text(p, "id"), Device: s.text(p, "deviceId"), Created: s.number(p, "createdAt"),
				Commit: s.maybe64(p, "commit"), Challenge: s.challenge(p["challenge"]), Reveal: s.maybe64(p, "reveal")}
			for key, field := range map[string]*string{"encPub": &row.Enc, "signPub": &row.Sign, "enrolNonce": &row.Nonce, "tag": &row.Tag} {
				if text := s.optional(p, key); text != nil {
					*field = *text
				}
			}
			out.Pending = append(out.Pending, row)
		}
		for _, v := range s.list(m["devices"]) {
			d := s.object(v)
			out.Devices = append(out.Devices, acctNamed{s.device(d, "id"), s.text(d, "kind"), s.nullable(d, "name")})
		}
	})
	return out
}

func (s *acctShape) heads(v any) (out []acctWireHead) {
	for _, item := range s.list(v) {
		m := s.object(item)
		out = append(out, acctWireHead{s.b64(m, "bytes"), s.b64(m, "signature")})
	}
	return out
}

func acctHeads(wire []acctWireHead) []acctHead {
	out := make([]acctHead, 0, len(wire))
	for _, w := range wire {
		out = append(out, acctParseHead(acctBytes(w.Bytes), acctBytes(w.Signature)))
	}
	return out
}

func (e *acctEntry) heads(after uint64) []acctHead {
	var wire []acctWireHead
	e.api("GET", fmt.Sprintf("/v1/keys/heads?after=%d", after), nil, func(s *acctShape, m map[string]any) { wire = s.heads(m["heads"]) })
	return acctHeads(wire)
}

func (e *acctEntry) fetchBytes(path, key string) []byte {
	text := ""
	e.api("GET", path, nil, func(s *acctShape, m map[string]any) {
		text = s.b64(m, key)
		s.whole(m, "generation", -acctSafe, acctSafe)
	})
	return acctBytes(text)
}

func (e *acctEntry) fetchDevices() {
	if f := acctTry(func() {
		rows := []acctNamed{}
		e.api("GET", "/v1/devices", nil, func(s *acctShape, m map[string]any) {
			for _, v := range s.list(m["devices"]) {
				d := s.object(v)
				rows = append(rows, acctNamed{s.text(d, "id"), s.text(d, "kind"), s.nullable(d, "name")})
			}
		})
		e.named = rows
	}); f != nil && f.kind == failOther {
		panic(f)
	}
}

func (e *acctEntry) kindOf(device string) string {
	for _, d := range e.named {
		if d.ID == device {
			return d.Kind
		}
	}
	return ""
}

func (e *acctEntry) post(path string, body any) {
	e.api("POST", path, body, func(s *acctShape, m map[string]any) {
		head := s.object(m["head"])
		s.number(head, "seq")
		s.text(head, "digest")
		if m["ok"] != true {
			s.fail()
		}
	})
}

func acctOK(s *acctShape, m map[string]any) {
	if m["ok"] != true {
		s.fail()
	}
}

func (e *acctEntry) enrolmentPath(id, action string) string {
	path := "/v1/keys/enrolments/" + url.PathEscape(id)
	if action != "" {
		path += "/" + action
	}
	return path
}

// Nil when this device has no keys for the account.
func (e *acctEntry) deviceKeys(create bool) *acctDeviceKeys {
	k := e.state()
	if k == nil || k.Enc == nil || k.Sign == nil {
		if !create {
			return nil
		}
		enc, sign, ok := loginGenerate()
		if !ok {
			acctUnreadable("The key file lost the new device keys")
		}
		e.saveState(func(k *acctKeys) { k.Enc, k.Sign = &enc, &sign })
		k = e.state()
	}
	enc, sign, ok := loginKeys{Enc: *k.Enc, Sign: *k.Sign}.open()
	if !ok {
		acctUnreadable("The device keys in the key file are damaged")
	}
	return &acctDeviceKeys{enc, sign, k.Enc.Public, k.Sign.Public}
}

func (e *acctEntry) ownKeys(create bool) *acctDeviceKeys {
	keys := e.deviceKeys(create)
	if keys == nil {
		acctCeremonyFail("keys-unreadable", "This device has no keys for the account")
	}
	return keys
}

func (e *acctEntry) grant(inc string, generation uint32, key []byte, head string) loginGrant {
	return loginGrant{1, e.space, inc, generation, page64(key), head}
}

func acctSealed(wrap string) string {
	if wrap == "" {
		acctThrow(failCore, "invalid-input", "Public key is not on P-256")
	}
	return wrap
}

func (e *acctEntry) firstDigest(pin acctHead) string {
	heads := e.heads(0)
	first := acctAt(heads, 1)
	if first == nil {
		acctCeremonyFail("fork-detected", "The first head is missing")
	}
	anchor := acctFirst(*first)
	known := slices.DeleteFunc(slices.Clone(heads), func(h acctHead) bool { return h.Seq > pin.Seq })
	if acctChainFrom(anchor, known).digest != pin.digest {
		acctCeremonyFail("fork-detected", "The chain does not lead to the pinned head")
	}
	return anchor.digest
}

func (e *acctEntry) unlock() *acctUnlocked {
	state := e.state()
	var record loginSpace
	found := false
	if state != nil {
		record, found = state.Spaces[e.space]
	}
	if !found {
		acctCeremonyFail("not-enrolled", "This device has no key for the account storage")
	}
	keys := e.ownKeys(false)
	var own loginGrant
	if acctTry(func() {
		own = acctOpenGrant(keys.enc, "device-key", e.space, record.Incarnation, record.Generation, nil, "", acctBytes(record.Wrap))
	}) != nil {
		acctCeremonyFail("keys-unreadable", "The saved key does not open with this device key")
	}
	newest := acctAdvance(record.Pin, e.heads(record.Pin.Seq-1))
	me := newest.member(e.device)
	if me == nil {
		acctCeremonyFail("not-enrolled", "This device is not in the account storage")
	}
	if me.Revoked != nil {
		acctCeremonyFail("revoked", "This device was removed from the account")
	}
	key := pageBytes(own.Key)
	if newest.Generation != record.Generation {
		next := record
		next.Pin = newest.pin()
		e.saveRecord(next, state.Pending)
		wrap := e.fetchBytes("/v1/keys/wrap", "wrap")
		key = pageBytes(acctOpenGrant(keys.enc, "device-key", e.space, record.Incarnation, newest.Generation, nil, "", wrap).Key)
	}
	newest.assertCommit(key)
	ring := acctOpenRing(newest, e.fetchBytes("/v1/keys/keyring", "keyring"), key)
	if newest.digest != record.Pin.Digest || newest.Generation != record.Generation {
		next := loginSpace{record.Incarnation, newest.Generation, record.Wrap, newest.pin()}
		if newest.Generation != record.Generation {
			next.Wrap = acctSealed(e.grant(record.Incarnation, newest.Generation, key, newest.digest).seal("device-key", pageBytes(keys.encPub)))
		}
		e.saveRecord(next, state.Pending)
	}
	return &acctUnlocked{record.Incarnation, newest, ring}
}

func (e *acctEntry) settlePublished(p *acctCeremony) bool {
	status := e.fetchStatus()
	if status.Head != nil && status.Inc == p.Inc && status.Head.Seq >= p.Head.Seq {
		if at := acctAt(e.heads(p.Head.Seq-1), p.Head.Seq); at != nil && at.digest == p.Head.Digest {
			e.saveRecord(loginSpace{p.Inc, p.Generation, p.Wrap, *p.Head}, nil)
			return true
		}
	}
	e.setPending(nil)
	return false
}

func (e *acctEntry) publish(p *acctCeremony, send func()) {
	e.setPending(p)
	if f := acctTry(send); f != nil {
		if f.kind == failAPI && (f.code == "offline" || f.status >= 500 || f.status >= 200 && f.status < 300) {
			panic(f)
		}
		if e.settlePublished(p) {
			return
		}
		panic(f)
	}
	e.saveRecord(loginSpace{p.Inc, p.Generation, p.Wrap, *p.Head}, nil)
}

type acctRecovery struct {
	secret    []byte
	kit       string
	enc, sign loginPair
}

func acctNewRecovery() *acctRecovery {
	enc, sign, ok := loginGenerate()
	if !ok {
		acctThrow(failCore, "invalid-input", "Not a P-256 private key")
	}
	kit, secret := loginNewCode()
	return &acctRecovery{secret, kit, enc, sign}
}

func (m *acctRecovery) box(space, inc, first string, since uint64) (box, admission string) {
	box, admission = loginSealBox(m.secret, loginBox{1, space, inc, m.enc.Private, m.sign.Private, first, int(since)})
	if opened := acctOpenBox(m.secret, space, pageBytes(box)); opened.Sign.D != m.sign.Private.D || opened.First != first {
		acctCeremonyFail("keys-unreadable", "The recovery box did not open again")
	}
	return box, admission
}

func acctOpenBox(secret []byte, space string, box []byte) (out loginBox) {
	if len(box) < 29 || box[0] != 1 {
		acctThrow(failCore, "unsupported-format", "Unknown recovery box format")
	}
	raw, err := pageGCM(secret, []byte(space), loginLabel+"recovery box").Open(nil, box[1:13], box[13:], pageAAD(loginLabel+"recovery box", "\x01", space))
	if err != nil {
		acctThrow(failCore, "bad-ciphertext", "Decryption failed")
	}
	defer clear(raw)
	if json.Unmarshal(raw, &out) != nil || string(pageJSON(out)) != string(raw) {
		acctThrow(failCore, "unsupported-format", "Document is not in canonical form")
	}
	if out.Space != space {
		acctThrow(failCore, "payload-mismatch", "Recovery box is for another keyspace")
	}
	return out
}

func acctTyped(text string) string {
	text = strings.Map(func(c rune) rune {
		switch {
		case c == '-' || c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\u00a0' || c == '\ufeff':
			return -1
		case c == 'I' || c == 'L':
			return '1'
		case c == 'O':
			return '0'
		}
		return c
	}, strings.ToUpper(text))
	return text
}

func acctKitMatches(kit, typed string) bool { return acctTyped(typed) == kit[len(kit)-4:] }

func (e *acctEntry) prepareSetup() (kit string, publish func() *acctUnlocked) {
	if e.fetchStatus().State == "ready" {
		acctCeremonyFail("already-set-up", "The account storage is already set up")
	}
	keys := e.ownKeys(true)
	inc := page64(pageRandom(16))
	ring := acctRing{pageRandom(32), [][]byte{pageRandom(32)}}
	recovery := acctNewRecovery()
	sealed := ring.seal(e.space, inc)
	h := pageSignedHead{V: 1, Keyspace: e.space, Incarnation: inc, Seq: 1, Generation: 1, Commit: loginCommit(ring.key(), acctSalt(e.space, inc), 1),
		Ring: page64(pageHash(sealed)), Devices: []pageMember{{e.device, "server", keys.encPub, keys.signPub, 1, nil}}, At: uint64(acctNow())}
	h.Signer.Type, h.Signer.ID = "device", e.device
	h.Recovery.Enc, h.Recovery.Sign, h.Recovery.Since = recovery.enc.Public, recovery.sign.Public, 1
	signed := acctFirst(keys.signHead(h))
	grant := e.grant(inc, 1, ring.key(), signed.digest)
	wrap := acctSealed(grant.seal("device-key", pageBytes(keys.encPub)))
	recoveryWrap := acctSealed(grant.seal("recovery-key", pageBytes(recovery.enc.Public)))
	box, admission := recovery.box(e.space, inc, signed.digest, 1)
	pin := signed.pin()
	return recovery.kit, func() *acctUnlocked {
		e.publish(&acctCeremony{Type: "setup", Space: e.space, Inc: inc, Generation: 1, Head: &pin, Wrap: wrap}, func() {
			e.post("/v1/keys/setup", map[string]any{"head": signed.wire(), "keyring": page64(sealed), "wrap": wrap, "recoveryWrap": recoveryWrap,
				"recoveryBox": box, "recoveryAdmissionHash": admission})
		})
		return &acctUnlocked{inc, signed, ring}
	}
}

// PBKDF2 takes a moment, so nothing else waits for it.
func (r *acctRuntime) codeKey(code, nonce string) (key []byte) {
	raw := acctBytes(nonce)
	if len(raw) != 16 {
		acctThrow(failCore, "invalid-input", "Enrolment nonce must be 16 bytes")
	}
	r.await(func() { key = enrolKey(code, raw) })
	return key
}

func (e *acctEntry) checkShown(p *acctCeremony) string {
	keys := e.ownKeys(false)
	return enrolRequest{ID: p.ID, DeviceID: e.device, EncPub: keys.encPub, SignPub: keys.signPub}.check(e.space, pageBytes(p.Key))
}

type acctStarted struct {
	Code    string  `json:"code"`
	Expires float64 `json:"expiresAt"`
	ID      string  `json:"enrolmentId"`
	Check   string  `json:"check"`
}

func (e *acctEntry) startEnrolment(preset *string) acctStarted {
	status := e.fetchStatus()
	if status.State != "ready" {
		acctCeremonyFail("not-set-up", "The account storage is not set up yet")
	}
	if status.Enrolled {
		acctCeremonyFail("already-set-up", "This device is already part of the account storage")
	}
	keys := e.ownKeys(true)
	id, nonce, secret, code := page64(pageRandom(18)), page64(pageRandom(16)), pageRandom(32), enrolNewCode()
	if preset != nil {
		if code = enrolCode(*preset); code == "" {
			acctCeremonyFail("bad-code", "The code is 12 letters and digits")
		}
	}
	key := e.r.codeKey(code, nonce)
	tag := enrolRequest{ID: id, DeviceID: e.device, EncPub: keys.encPub, SignPub: keys.signPub}.proof(e.space, key, "tag")
	p := acctCeremony{Type: "enrol", Space: e.space, ID: id, Key: page64(key), Code: code, Expires: acctNow() + 10*60_000, Secret: page64(secret)}
	e.setPending(&p)
	if f := acctTry(func() {
		e.api("POST", "/v1/keys/enrolments", map[string]any{"id": id, "encPub": keys.encPub, "signPub": keys.signPub, "enrolNonce": nonce, "tag": page64(tag),
			"commit": page64(pageHash(secret))}, func(s *acctShape, m map[string]any) { p.Expires = s.number(m, "expiresAt") * 1000 })
	}); f != nil {
		e.setPending(nil)
		panic(f)
	}
	e.setPending(&p)
	return acctStarted{enrolShown(code), p.Expires, id, e.checkShown(&p)}
}

type acctProgress struct {
	state, ended string
	shown        *acctShown
	unlocked     *acctUnlocked
}
type acctShown struct {
	acctStarted
	match     *string
	confirmed bool
}

func (e *acctEntry) approverKey(device string) string {
	heads := e.heads(0)
	first := acctAt(heads, 1)
	if first == nil {
		return ""
	}
	if d := acctChainFrom(acctFirst(*first), heads).member(device); d != nil && d.Revoked == nil {
		return d.Sign
	}
	return ""
}

func (e *acctEntry) waiting(p *acctCeremony) acctProgress {
	shown := &acctShown{acctStarted{enrolShown(p.Code), p.Expires, p.ID, e.checkShown(p)}, nil, p.Confirmed}
	if p.Challenge != nil && p.Secret != "" {
		keys := e.ownKeys(false)
		match := enrolMatch(p.ID, keys.encPub, keys.signPub, p.Challenge.Approver, p.Challenge.Nonce, p.Secret)
		if match == "" {
			acctThrow(failCore, "invalid-input", "Enrolment secret and challenge are 32 bytes")
		}
		shown.match = &match
	}
	return acctProgress{state: "waiting", shown: shown}
}

func (e *acctEntry) checkEnrolment(p *acctCeremony) acctProgress {
	status, wrap, reveal := "", "", ""
	var asked *acctChallenge
	if f := acctTry(func() {
		e.api("GET", e.enrolmentPath(p.ID, ""), nil, func(s *acctShape, m map[string]any) {
			status, asked, reveal = s.text(m, "status"), s.challenge(m["challenge"]), s.maybe64(m, "reveal")
			if _, found := m["wrap"]; found {
				wrap = s.b64(m, "wrap")
			}
			if !slices.Contains([]string{"pending", "approved", "denied", "expired", "failed", "cancelled"}, status) {
				s.fail()
			}
		})
	}); f != nil {
		if f.kind == failAPI && f.status == 404 {
			e.setPending(nil)
			return acctProgress{state: "ended", ended: "gone"}
		}
		panic(f)
	}
	if status == "pending" {
		current := *p
		if asked != nil && p.Secret != "" && p.Challenge == nil {
			if approver := e.approverKey(asked.Device); approver != "" {
				current.Challenge = &acctChallenge{asked.Nonce, asked.Device, approver}
				e.setPending(&current)
			}
		}
		if current.Challenge != nil && current.Secret != "" && reveal == "" && asked != nil && asked.Nonce == current.Challenge.Nonce {
			if f := acctTry(func() {
				e.api("POST", e.enrolmentPath(p.ID, "reveal"), map[string]string{"secret": current.Secret}, acctOK)
			}); f != nil && !(f.kind == failAPI && f.code == "reveal_set") {
				panic(f)
			}
		}
		return e.waiting(&current)
	}
	if status != "approved" || wrap == "" {
		e.setPending(nil)
		if status == "approved" {
			status = "gone"
		}
		return acctProgress{state: "ended", ended: status}
	}
	raw := acctBytes(wrap)
	keys := e.ownKeys(false)
	heads := e.heads(0)
	first := acctAt(heads, 1)
	if first == nil {
		acctCeremonyFail("fork-detected", "The first head is missing")
	}
	newest := acctChainFrom(acctFirst(*first), heads)
	me := newest.member(e.device)
	if me == nil {
		acctCeremonyFail("not-enrolled", "The approval did not add this device")
	}
	if me.Revoked != nil {
		acctCeremonyFail("revoked", "This device was removed from the account")
	}
	adding := acctAt(heads, me.Added)
	if adding == nil {
		acctCeremonyFail("fork-detected", "The head that added this device is missing")
	}
	var codeKey []byte
	binding := ""
	if len(raw) > 1 && raw[1] == 1 {
		if p.Challenge == nil {
			acctCeremonyFail("not-enrolled", "A sealed approval needs the codes compared on both devices")
		}
		if !p.Confirmed {
			return e.waiting(p)
		}
		authority := acctAt(heads, adding.Seq-1)
		if authority == nil {
			acctCeremonyFail("fork-detected", "The head before the approval is missing")
		}
		signer := authority.member(adding.Signer.ID)
		if adding.Signer.Type != "device" || adding.Signer.ID != p.Challenge.Device || signer == nil || signer.Sign != p.Challenge.Approver {
			acctCeremonyFail("fork-detected", "The approval was not made by the device whose code was compared")
		}
	} else {
		codeKey, binding = acctBytes(p.Key), p.ID
	}
	grant := acctOpenGrant(keys.enc, "device-key", e.space, adding.Incarnation, adding.Generation, codeKey, binding, raw)
	if grant.Head != adding.digest {
		acctThrow(failCore, "payload-mismatch", "Key grant is for another head")
	}
	key := pageBytes(grant.Key)
	adding.assertCommit(key)
	if newest.Generation != adding.Generation {
		key = pageBytes(acctOpenGrant(keys.enc, "device-key", e.space, newest.Incarnation, newest.Generation, nil, "", e.fetchBytes("/v1/keys/wrap", "wrap")).Key)
		newest.assertCommit(key)
	}
	ring := acctOpenRing(newest, e.fetchBytes("/v1/keys/keyring", "keyring"), key)
	self := acctSealed(e.grant(newest.Incarnation, newest.Generation, key, newest.digest).seal("device-key", pageBytes(keys.encPub)))
	e.saveRecord(loginSpace{newest.Incarnation, newest.Generation, self, newest.pin()}, nil)
	return acctProgress{state: "done", unlocked: &acctUnlocked{newest.Incarnation, newest, ring}}
}

// Nil when the request is really gone. An approval that won is completed.
func (e *acctEntry) cancelEnrolment(p *acctCeremony) *acctProgress {
	f := acctTry(func() {
		e.api("DELETE", e.enrolmentPath(p.ID, ""), nil, func(s *acctShape, m map[string]any) {
			if m["status"] != "cancelled" {
				s.fail()
			}
		})
	})
	if f != nil {
		if f.kind == failAPI && f.code == "enrolment_not_pending" {
			if f.enrolment == "approved" {
				progress := e.checkEnrolment(p)
				return &progress
			}
		} else if !(f.kind == failAPI && f.status == 404) {
			panic(f)
		}
	}
	e.setPending(nil)
	return nil
}

type acctVerdict struct {
	ok, left bool
	reason   string
	unlocked *acctUnlocked
}

func (p acctEnrolment) request() enrolRequest {
	return enrolRequest{ID: p.ID, DeviceID: p.Device, EncPub: p.Enc, SignPub: p.Sign}
}

func (e *acctEntry) readCode(p acctEnrolment, typed string) (key []byte, holds bool) {
	code := enrolCode(typed)
	if code == "" {
		acctCeremonyFail("bad-code", "The code is 12 letters and digits")
	}
	if p.Enc == "" || p.Sign == "" || p.Nonce == "" || p.Tag == "" {
		acctCeremonyFail("not-enrolled", "This device cannot see the enrolment")
	}
	key = e.r.codeKey(code, p.Nonce)
	return key, hmac.Equal(p.request().proof(e.space, key, "tag"), acctBytes(p.Tag))
}

func (e *acctEntry) approveEnrolment(u *acctUnlocked, p acctEnrolment, typed, kind string, report bool, wanted func() bool) acctVerdict {
	key, holds := e.readCode(p, typed)
	if !holds {
		if !report {
			return acctVerdict{left: true}
		}
		status := "pending"
		acctTry(func() {
			e.api("POST", e.enrolmentPath(p.ID, "fail"), nil, func(s *acctShape, m map[string]any) {
				if answer := s.text(m, "status"); !s.bad {
					status = answer
				}
			})
		})
		return acctVerdict{left: status == "pending"}
	}
	if wanted != nil && !wanted() {
		return acctVerdict{left: true}
	}
	return e.admit(u, p, kind, key)
}

func (e *acctEntry) checkFor(p acctEnrolment, typed string) *string {
	key, holds := e.readCode(p, typed)
	if !holds {
		return nil
	}
	check := p.request().check(e.space, key)
	return &check
}

type acctPinned struct {
	acctEnrolment
	nonce string
}

// Empty while the other device has not revealed its secret, or revealed one
// that it did not commit to.
func (e *acctEntry) matchFor(p acctPinned, reveal string) string {
	if reveal == "" {
		return ""
	}
	secret := acctBytes(reveal)
	if len(secret) != 32 || !hmac.Equal(pageHash(secret), acctBytes(p.Commit)) {
		return ""
	}
	return enrolMatch(p.ID, p.Enc, p.Sign, e.ownKeys(false).signPub, p.nonce, reveal)
}

func (e *acctEntry) approveByMatch(u *acctUnlocked, now acctEnrolment, p acctPinned, chosen, kind string) acctVerdict {
	if now.ID != p.ID || now.Enc != p.Enc || now.Sign != p.Sign || now.Commit != p.Commit {
		return acctVerdict{reason: "mismatch"}
	}
	expected := e.matchFor(p, now.Reveal)
	if expected == "" {
		return acctVerdict{reason: "not-revealed"}
	}
	if chosen != expected {
		acctTry(func() { e.deny(p.ID) })
		return acctVerdict{reason: "mismatch"}
	}
	return e.admit(u, now, kind, nil)
}

func (e *acctEntry) deny(id string) {
	e.api("POST", e.enrolmentPath(id, "deny"), map[string]any{}, acctOK)
}

func (e *acctEntry) admit(u *acctUnlocked, p acctEnrolment, kind string, codeKey []byte) acctVerdict {
	keys := e.ownKeys(false)
	prev := u.head
	if prev.member(p.Device) != nil {
		acctCeremonyFail("already-set-up", "That device is already in the account storage")
	}
	if kind != "mobile" && kind != "browser" {
		kind = "server"
	}
	h := acctFollowing(prev)
	h.Signer.ID = e.device
	h.Devices = append(h.Devices, pageMember{p.Device, kind, p.Enc, p.Sign, h.Seq, nil})
	signed := keys.signHead(h)
	grant := e.grant(u.inc, prev.Generation, u.ring.key(), signed.digest)
	wrap := ""
	if codeKey != nil {
		wrap = enrolSeal(grant, p.request(), codeKey)
	} else {
		wrap = grant.seal("device-key", pageBytes(p.Enc))
	}
	e.post(e.enrolmentPath(p.ID, "approve"), map[string]any{"prevHead": prev.digest, "head": signed.wire(), "wrap": acctSealed(wrap)})
	if state := e.state(); state != nil {
		if record, found := state.Spaces[e.space]; found {
			record.Pin = signed.pin()
			e.saveRecord(record, state.Pending)
		}
	}
	return acctVerdict{ok: true, unlocked: &acctUnlocked{u.inc, signed, u.ring}}
}

func (e *acctEntry) restoreFromKit(text string) *acctUnlocked {
	secret := loginParseKit(text)
	if secret == nil {
		acctCeremonyFail("bad-kit", "This is not a recovery kit code")
	}
	admission, err := hkdf.Key(sha256.New, secret, []byte(e.space), loginLabel+"recovery auth", 32)
	if err != nil {
		panic(err)
	}
	var wire []acctWireHead
	var boxText, wrapText, ringText string
	if f := acctTry(func() {
		e.api("POST", "/v1/keys/recovery/open", map[string]string{"admission": page64(admission)}, func(s *acctShape, m map[string]any) {
			boxText, wrapText, ringText, wire = s.b64(m, "recoveryBox"), s.b64(m, "recoveryWrap"), s.b64(m, "keyring"), s.heads(m["heads"])
		})
	}); f != nil {
		if f.kind == failAPI && f.code == "bad_admission" {
			acctCeremonyFail("wrong-kit", "This kit does not belong to this account")
		}
		if f.kind == failAPI && f.code == "no_recovery" {
			acctCeremonyFail("not-set-up", "The account storage is not set up")
		}
		panic(f)
	}
	var box loginBox
	if acctTry(func() { box = acctOpenBox(secret, e.space, acctBytes(boxText)) }) != nil {
		acctCeremonyFail("wrong-kit", "The recovery box does not open with this kit")
	}
	heads := acctOrder(acctHeads(wire))
	if len(heads) == 0 || heads[0].Seq != 1 {
		acctInvalid("The chain does not start at the first head")
	}
	if heads[0].digest != box.First {
		acctFork("First head is not the expected one")
	}
	newest := acctChainFrom(acctFirst(heads[0]), heads)
	if newest.Incarnation != box.Inc {
		acctCeremonyFail("old-kit", "This kit belongs to an account storage that was reset")
	}
	if acctPublicOf(box.Enc) != newest.Recovery.Enc || acctPublicOf(box.Sign) != newest.Recovery.Sign {
		acctCeremonyFail("old-kit", "A newer recovery kit replaced this one")
	}
	enc, sign, ok := loginKeys{Enc: loginPair{box.Enc, newest.Recovery.Enc}, Sign: loginPair{box.Sign, newest.Recovery.Sign}}.open()
	if !ok {
		acctThrow(failCore, "invalid-input", "Not a P-256 private key")
	}
	key := pageBytes(acctOpenGrant(enc, "recovery-key", e.space, newest.Incarnation, newest.Generation, nil, "", acctBytes(wrapText)).Key)
	newest.assertCommit(key)
	ring := acctOpenRing(newest, acctBytes(ringText), key)
	keys := e.ownKeys(true)
	inc := newest.Incarnation
	if listed := newest.member(e.device); listed != nil {
		if listed.Revoked != nil {
			acctCeremonyFail("revoked", "This device was removed from the account; sign in again to restore")
		}
		if listed.Enc != keys.encPub {
			acctCeremonyFail("keys-unreadable", "The account lists this device with other keys")
		}
		wrap := acctSealed(e.grant(inc, newest.Generation, key, newest.digest).seal("device-key", pageBytes(keys.encPub)))
		e.saveRecord(loginSpace{inc, newest.Generation, wrap, newest.pin()}, nil)
		return &acctUnlocked{inc, newest, ring}
	}
	h := acctFollowing(newest)
	h.Signer.Type = "recovery"
	h.Devices = append(h.Devices, pageMember{e.device, "server", keys.encPub, keys.signPub, h.Seq, nil})
	signed := (&acctDeviceKeys{sign: sign}).signHead(h)
	wrap := acctSealed(e.grant(inc, newest.Generation, key, signed.digest).seal("device-key", pageBytes(keys.encPub)))
	pin := signed.pin()
	e.publish(&acctCeremony{Type: "restore", Space: e.space, Inc: inc, Generation: newest.Generation, Head: &pin, Wrap: wrap}, func() {
		e.post("/v1/keys/devices/self", map[string]any{"prevHead": newest.digest, "head": signed.wire(), "wrap": wrap})
	})
	return &acctUnlocked{inc, signed, ring}
}

func acctPublicOf(key loginJWK) string {
	return page64(slices.Concat([]byte{4}, pageBytes(key.X), pageBytes(key.Y)))
}

func (e *acctEntry) rotate(u *acctUnlocked, revocations []string, kit *acctRecovery) *acctUnlocked {
	keys := e.ownKeys(false)
	prev, inc := u.head, u.inc
	h := acctFollowing(prev)
	h.Signer.ID = e.device
	h.Generation++
	adk := pageRandom(32)
	ring := acctRing{u.ring.id, append(slices.Clone(u.ring.keys), adk)}
	sealed := ring.seal(e.space, inc)
	if slices.Contains(revocations, e.device) {
		acctCeremonyFail("revoked", "This device was removed from the account")
	}
	for i := range h.Devices {
		if h.Devices[i].Revoked == nil && slices.Contains(revocations, h.Devices[i].ID) {
			seq := h.Seq
			h.Devices[i].Revoked = &seq
		}
	}
	if kit != nil {
		h.Recovery.Enc, h.Recovery.Sign, h.Recovery.Since = kit.enc.Public, kit.sign.Public, h.Seq
	}
	h.Commit, h.Ring = loginCommit(adk, acctSalt(e.space, inc), h.Generation), page64(pageHash(sealed))
	signed := keys.signHead(h)
	grant := e.grant(inc, h.Generation, adk, signed.digest)
	wraps := []map[string]string{}
	for _, d := range h.Devices {
		if d.Revoked == nil {
			wraps = append(wraps, map[string]string{"deviceId": d.ID, "wrap": acctSealed(grant.seal("device-key", pageBytes(d.Enc)))})
		}
	}
	body := map[string]any{"prevHead": prev.digest, "head": signed.wire(), "keyring": page64(sealed), "wraps": wraps,
		"recoveryWrap": acctSealed(grant.seal("recovery-key", pageBytes(h.Recovery.Enc)))}
	if kit != nil {
		box, admission := kit.box(e.space, inc, e.firstDigest(prev), h.Seq)
		body["newRecovery"] = map[string]string{"recoveryBox": box, "recoveryAdmissionHash": admission}
	}
	body["namespaces"] = e.cutovers(inc, ring)
	self := acctSealed(grant.seal("device-key", pageBytes(keys.encPub)))
	pin := signed.pin()
	e.publish(&acctCeremony{Type: "rotate", Space: e.space, Inc: inc, Generation: h.Generation, Head: &pin, Wrap: self}, func() {
		e.post("/v1/keys/rotate", body)
	})
	return &acctUnlocked{inc, signed, ring}
}

// people.ts: the code two people compare.
func acctSafetyCode(root string) string {
	sum := pageHash(pageAAD(loginLabel+"safety code", string(pageBytes(root))))
	code := base32.NewEncoding(enrolAlphabet).EncodeToString(sum)[:26]
	out := ""
	for ; len(code) > 4; code = code[4:] {
		out += code[:4] + "-"
	}
	return out + code
}

// enrolment.ts: the right code between two decoys.
func acctChoices(code string) []string {
	seed := pageRandom(16)
	choices := []string{code}
	for i := 0; len(choices) < 3; i++ {
		sum := pageHash(pageAAD(loginLabel+"enrol match decoy", string(seed), itoa(i)))
		if decoy := fmt.Sprintf("%06d", binary.BigEndian.Uint32(sum)%1000000); !slices.Contains(choices, decoy) {
			choices = append(choices, decoy)
		}
	}
	at := int(seed[0]) % 3
	return slices.Concat(choices[1:at+1], []string{code}, choices[at+1:])
}
