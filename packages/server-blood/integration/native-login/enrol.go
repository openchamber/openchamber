package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"
)

const enrolPath = "/v1/keys/enrolments"
const enrolAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

type enrolPending struct {
	Type    string `json:"type"`
	Space   string `json:"keyspace"`
	ID      string `json:"enrolmentId"`
	Key     string `json:"codeKey"`
	Code    string `json:"code"`
	Expires int64  `json:"expiresAt"`
	Secret  string `json:"secret"`

	Challenge *enrolChallenge `json:"challenge,omitempty"`
	Confirmed bool            `json:"matchConfirmed,omitempty"`
}

type enrolRequest struct {
	ID, DeviceID, EncPub, SignPub, EnrolNonce, Tag string
	CreatedAt                                      int64
}

type enrolStatus struct {
	State, Incarnation string
	Head               loginPin
	Generation         uint32
	Enrolled           *bool
	Revocations        []string
	PendingEnrolments  []enrolRequest
}

type enrolMap = map[string]any

func enrolCode(input string) string {
	if len(input) > 32 {
		return ""
	}
	code := strings.Map(func(c rune) rune {
		switch {
		case unicode.IsSpace(c) || c == '-' || c == '\ufeff':
			return -1
		case c == 'i' || c == 'I' || c == 'l' || c == 'L':
			return '1'
		case c == 'o' || c == 'O':
			return '0'
		}
		return unicode.ToUpper(c)
	}, input)
	if len(code) != 12 || strings.Trim(code, enrolAlphabet) != "" {
		return ""
	}
	return code
}

func enrolKey(code string, nonce []byte) []byte {
	if len(nonce) != 16 || code == "" {
		return nil
	}
	key, err := pbkdf2.Key(sha256.New, code, pageAAD(loginLabel+"enrol", string(nonce)), 600000, 32)
	if err != nil {
		return nil
	}
	return key
}

// Account-core enrolment.ts uses distinct HKDF labels for proof and display.
func (r enrolRequest) proof(space string, key []byte, purpose string) []byte {
	if len(key) != 32 || !pageDeviceID.MatchString(r.ID) || !pageDeviceID.MatchString(r.DeviceID) || !pagePoints(r.EncPub, r.SignPub) {
		return nil
	}
	label := loginLabel + "enrol " + purpose
	k, err := hkdf.Key(sha256.New, key, nil, label, 32)
	if err != nil {
		return nil
	}
	defer clear(k)
	m := hmac.New(sha256.New, k)
	m.Write(pageAAD(label, space, r.ID, r.DeviceID, string(pageBytes(r.EncPub)), string(pageBytes(r.SignPub))))
	return m.Sum(nil)
}

func (r enrolRequest) check(space string, key []byte) string {
	check := r.proof(space, key, "check")
	if len(check) != 32 {
		return ""
	}
	return fmt.Sprintf("%06d", binary.BigEndian.Uint32(check)%1000000)
}

// Only code-bound device grants are valid on this path. A sealed grant needs
// the separate match ceremony and must never complete a typed-code request.
func enrolAAD(g loginGrant, pub []byte, id string) []byte {
	return pageAAD(loginLabel+"wrap", "device-key", g.Space, g.Inc, string(binary.BigEndian.AppendUint32(nil, g.Generation)), page64(pageHash(pub)), id)
}

func enrolSeal(g loginGrant, r enrolRequest, key []byte) string {
	pub := pageBytes(r.EncPub)
	peer, err := ecdh.P256().NewPublicKey(pub)
	if err != nil || len(key) != 32 || !pageDeviceID.MatchString(r.ID) {
		return ""
	}
	eph, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return ""
	}
	shared, err := eph.ECDH(peer)
	if err != nil {
		return ""
	}
	defer clear(shared)
	material := slices.Concat(shared, key)
	defer clear(material)
	prefix := append([]byte{1, 2}, eph.PublicKey().Bytes()...)
	gcm := pageGCM(material, pageHash(slices.Concat(prefix, pub)), loginLabel+"wrap device-key")
	raw := pageJSON(g)
	defer clear(raw)
	return page64(append(prefix, pageEncrypt(gcm, raw, enrolAAD(g, pub, r.ID))...))
}

func enrolOpen(enc *ecdh.PrivateKey, p enrolPending, h pageSignedHead, digest string, w []byte) (loginGrant, bool) {
	key := pageBytes(p.Key)
	defer clear(key)
	if len(w) < 95 || w[0] != 1 || w[1] != 2 || len(key) != 32 || !pageDeviceID.MatchString(p.ID) {
		return loginGrant{}, false
	}
	peer, err := ecdh.P256().NewPublicKey(w[2:67])
	if err != nil {
		return loginGrant{}, false
	}
	shared, err := enc.ECDH(peer)
	if err != nil {
		return loginGrant{}, false
	}
	defer clear(shared)
	material := slices.Concat(shared, key)
	defer clear(material)
	pub := enc.PublicKey().Bytes()
	gcm := pageGCM(material, pageHash(slices.Concat(w[:67], pub)), loginLabel+"wrap device-key")
	expected := loginGrant{1, h.Keyspace, h.Incarnation, h.Generation, "", digest}
	raw, err := gcm.Open(nil, w[67:79], w[79:], enrolAAD(expected, pub, p.ID))
	defer clear(raw)
	var g loginGrant
	if err != nil || json.Unmarshal(raw, &g) != nil || !bytes.Equal(raw, pageJSON(g)) {
		return loginGrant{}, false
	}
	expected.Key = g.Key
	adk := pageBytes(g.Key)
	defer clear(adk)
	return g, g == expected && len(adk) == 32 && loginCommit(adk, []byte(h.Keyspace+"\x00"+h.Incarnation), h.Generation) == h.Commit
}

func (o *loginOwner) enrolCurrent() bool {
	return o.index >= 0 && o.next > parityNow().UnixMilli() && o.beat.Owner.AccountID == o.row.Account &&
		o.beat.Owner.AccessEpoch != 0 && slices.Contains(o.beat.LiveDeviceIDs, o.row.Device) && o.files.current()
}

func (o *loginOwner) enrolState() (enrolStatus, bool) {
	var s enrolStatus
	ok := o.enrolCurrent() && o.call(o.row.Token, "GET", "/v1/keys", nil, &s) == 200 && o.enrolCurrent() &&
		s.State == "ready" && s.Generation > 0 && s.Enrolled != nil && s.PendingEnrolments != nil &&
		s.Revocations != nil && len(s.Revocations) == 0 && len(pageBytes(s.Incarnation)) == 16 && s.Head.Seq > 0 && len(pageBytes(s.Head.Digest)) == 32
	return s, ok
}

func (o *loginOwner) enrolHead(s enrolStatus, adding string) (pageSignedHead, []string, bool) {
	var dir pageDirectory
	if o.call(o.row.Token, "GET", "/v1/keys/heads?after=0", nil, &dir) != 200 {
		return pageSignedHead{}, nil, false
	}
	dir.Incarnation = s.Incarnation
	head, chain, ok := dir.verify(o.row.Account)
	if !ok || uint64(len(chain)) != s.Head.Seq || head.Digest != s.Head.Digest {
		return pageSignedHead{}, nil, false
	}
	var latest pageSignedHead
	for _, row := range dir.Heads {
		raw := pageBytes(row.Bytes)
		if page64(pageHash(raw)) == head.Digest && json.Unmarshal(raw, &latest) == nil && latest.Generation == s.Generation {
			if adding == "" {
				return latest, chain, true
			}
			for _, member := range latest.Devices {
				if member.ID != adding || member.Revoked != nil || member.Added < 2 || member.Added > uint64(len(chain)) {
					continue
				}
				for _, candidate := range dir.Heads {
					b := pageBytes(candidate.Bytes)
					var admission pageSignedHead
					if page64(pageHash(b)) == chain[member.Added-1] && json.Unmarshal(b, &admission) == nil {
						return admission, chain, true
					}
				}
			}
		}
	}
	return pageSignedHead{}, nil, false
}

func (o *loginOwner) storeEnrol(keys loginKeys, p *enrolPending) bool {
	if !o.enrolCurrent() || keys.Device != o.row.Device || len(keys.Spaces) != 0 {
		return false
	}
	keys.Pending = pageJSON(p)
	old, had := o.keys.Accounts[o.row.Account]
	o.keys.Accounts[o.row.Account] = pageJSON(keys)
	if o.files.save(loginKeyFile, o.keys) {
		return true
	}
	if had {
		o.keys.Accounts[o.row.Account] = old
	} else {
		delete(o.keys.Accounts, o.row.Account)
	}
	return false
}

func (o *loginOwner) pendingEnrol() (loginKeys, enrolPending, bool) {
	var keys loginKeys
	var p enrolPending
	ok := json.Unmarshal(o.keys.Accounts[o.row.Account], &keys) == nil && keys.Device == o.row.Device &&
		keys.Spaces != nil && len(keys.Spaces) == 0 && json.Unmarshal(keys.Pending, &p) == nil && p.Type == "enrol" &&
		p.Space == "acct:"+o.row.Account && pageDeviceID.MatchString(p.ID) && p.Code != "" && enrolCode(p.Code) == p.Code &&
		len(pageBytes(p.Key)) == 32 && p.Expires > 0
	return keys, p, ok
}

func (p enrolPending) public(keys loginKeys) enrolMap {
	r := enrolRequest{ID: p.ID, DeviceID: keys.Device, EncPub: keys.Enc.Public, SignPub: keys.Sign.Public}
	key := pageBytes(p.Key)
	defer clear(key)
	view := enrolMap{"code": enrolShown(p.Code), "expiresAt": p.Expires, "enrolmentId": p.ID, "check": r.check(p.Space, key),
		"match": nil, "matchConfirmed": p.Confirmed}
	if match := p.match(keys); match != "" {
		view["match"] = match
	}
	return view
}

// A concurrent approval can win DELETE. Only a verified grant may win that
// race; a lost response leaves the pending record available on restart.
func (o *loginOwner) settleEnrol(cancel bool) int {
	keys, p, found := o.pendingEnrol()
	if !found {
		return 204
	}
	if !o.enrolCurrent() {
		return 503
	}
	path := enrolPath + "/" + p.ID
	var answer struct {
		Status, Wrap string
		Challenge    *enrolChallenge
		Reveal       *string
	}
	if cancel {
		status := o.call(o.row.Token, "DELETE", path, nil, &answer)
		if status == 404 || status == 200 && answer.Status == "cancelled" {
			if !o.storeEnrol(keys, nil) {
				return 503
			}
			return 204
		}
		if status != 409 {
			return 503
		}
	}
	status := o.call(o.row.Token, "GET", path, nil, &answer)
	if status == 404 {
		answer.Status = "gone"
	} else if status != 200 || !o.enrolCurrent() {
		return 503
	}
	switch answer.Status {
	case "pending":
		if cancel {
			return 409
		}
		if parityNow().UnixMilli() < p.Expires {
			if !o.answerChallenge(keys, &p, answer.Challenge, answer.Reveal != nil) {
				return 503
			}
			return 202
		}
		return o.settleEnrol(true)
	case "denied", "expired", "failed", "cancelled", "gone":
		if !o.storeEnrol(keys, nil) {
			return 503
		}
		o.enrolEnded = answer.Status
		return 204
	case "approved":
	default:
		return 503
	}
	wrap := pageBytes(answer.Wrap)
	sealed := len(wrap) > 1 && wrap[1] == 1
	if sealed && p.Challenge != nil && !p.Confirmed {
		return 202
	}
	s, ok := o.enrolState()
	if !ok || !*s.Enrolled {
		return 409
	}
	h, chain, ok := o.enrolHead(s, keys.Device)
	enc, _, valid := keys.open()
	if !ok || !valid {
		return 409
	}
	for _, m := range h.Devices {
		if m.ID != keys.Device || m.Revoked != nil || m.Enc != keys.Enc.Public || m.Sign != keys.Sign.Public || m.Added < 2 || m.Added > uint64(len(chain)) {
			continue
		}
		var g loginGrant
		if sealed {
			g, ok = p.openSealed(keys, h, chain[m.Added-1], wrap)
		} else {
			g, ok = enrolOpen(enc, p, h, chain[m.Added-1], wrap)
		}
		if !ok {
			return 409
		}
		// Pin the verified admission. saveDeviceKeys follows later signed heads
		// and retrieves a new device wrap if the generation has since rotated.
		wrap := g.seal("device-key", pageBytes(m.Enc))
		keys.Spaces[p.Space] = loginSpace{s.Incarnation, h.Generation, wrap, loginPin{m.Added, g.Head}}
		keys.Pending = nil
		if wrap == "" || !o.enrolCurrent() || !o.saveDeviceKeys(keys) {
			return 503
		}
		return 200
	}
	return 409
}

func (o *loginOwner) startEnrol(code string) (int, enrolMap) {
	if status := o.settleEnrol(true); status != 204 {
		if status == 202 {
			status = 409
		}
		return status, nil
	}
	s, ok := o.enrolState()
	if !ok || *s.Enrolled || o.session != nil {
		return 409, nil
	}
	keys := loginKeys{Device: o.row.Device, Spaces: map[string]loginSpace{}}
	if saved := o.keys.Accounts[o.row.Account]; saved != nil {
		if !loginUnusedKeys(saved, o.row.Device, &keys) {
			return 409, nil
		}
	} else {
		keys.Enc, keys.Sign, ok = loginGenerate()
		if !ok {
			return 503, nil
		}
	}
	if _, _, ok := keys.open(); !ok {
		return 409, nil
	}
	nonce := pageRandom(16)
	key := enrolKey(code, nonce)
	defer clear(key)
	secret := pageRandom(32)
	defer clear(secret)
	p := enrolPending{Type: "enrol", Space: "acct:" + o.row.Account, ID: page64(pageRandom(18)), Key: page64(key), Code: code,
		Expires: parityNow().Add(10 * time.Minute).UnixMilli(), Secret: page64(secret)}
	r := enrolRequest{ID: p.ID, DeviceID: keys.Device, EncPub: keys.Enc.Public, SignPub: keys.Sign.Public}
	tag := r.proof(p.Space, key, "tag")
	if len(tag) != 32 || !o.storeEnrol(keys, &p) {
		return 503, nil
	}
	body := enrolMap{"id": r.ID, "encPub": r.EncPub, "signPub": r.SignPub, "enrolNonce": page64(nonce), "tag": page64(tag), "commit": page64(pageHash(secret))}
	var reply struct{ ExpiresAt int64 }
	if !o.enrolCurrent() || o.call(o.row.Token, "POST", enrolPath, pageJSON(body), &reply) != 200 || reply.ExpiresAt <= parityNow().Unix() || reply.ExpiresAt > parityNow().Unix()+600 {
		return 503, nil
	}
	p.Expires = reply.ExpiresAt * 1000
	if !o.storeEnrol(keys, &p) {
		return 503, nil
	}
	o.enrolEnded = ""
	return 200, p.public(keys)
}

func (o *loginOwner) enrolRequest(id string) (enrolStatus, enrolRequest, int) {
	s, ok := o.enrolState()
	if !ok || !*s.Enrolled || o.session == nil || !o.session.Current() || s.Head != o.session.space.Pin ||
		s.Generation != o.session.space.Generation || s.Incarnation != o.session.space.Incarnation {
		return s, enrolRequest{}, 409
	}
	var selected enrolRequest
	for _, r := range s.PendingEnrolments {
		if r.ID != id {
			continue
		}
		if selected.ID != "" || r.DeviceID == o.row.Device || !slices.Contains(o.beat.LiveDeviceIDs, r.DeviceID) ||
			r.CreatedAt <= parityNow().Unix()-600 || r.CreatedAt > parityNow().Unix()+60 || !pagePoints(r.EncPub, r.SignPub) ||
			len(pageBytes(r.EnrolNonce)) != 16 || len(pageBytes(r.Tag)) != 32 {
			return s, enrolRequest{}, 410
		}
		selected = r
	}
	if selected.ID == "" {
		return s, selected, 410
	}
	return s, selected, 200
}

type enrolMode int

const (
	enrolTyped enrolMode = iota
	enrolCheck
	// Not typed by a person, so a wrong code does not spend an attempt.
	enrolQuiet
)

func (o *loginOwner) admitEnrol(id, code string, mode enrolMode, claim *enrolClaim) (int, enrolMap) {
	if !pageDeviceID.MatchString(id) {
		return 400, nil
	}
	s, r, status := o.enrolRequest(id)
	if status != 200 {
		return status, nil
	}
	if claim != nil && (r.DeviceID != claim.Device || r.EncPub != claim.Enc || r.SignPub != claim.Sign) {
		return 422, nil
	}
	key := enrolKey(code, pageBytes(r.EnrolNonce))
	defer clear(key)
	space := "acct:" + o.row.Account
	match := hmac.Equal(r.proof(space, key, "tag"), pageBytes(r.Tag))
	// PBKDF2 and the directory read can outlive a cancellation or a lease.
	current, waiting, status := o.enrolRequest(id)
	if status != 200 {
		return status, nil
	}
	if waiting != r || current.Head != s.Head {
		return 410, nil
	}
	if mode == enrolCheck {
		if !match {
			return 200, enrolMap{"check": nil}
		}
		return 200, enrolMap{"check": r.check(space, key)}
	}
	path := enrolPath + "/" + id
	if !match && mode == enrolQuiet {
		return 200, enrolMap{"approved": false, "attemptsLeft": true}
	}
	if !match {
		var reply struct{ Status string }
		status, data, err := o.session.Request(o.session.ctx, "POST", path+"/fail", nil)
		defer clear(data)
		if err != nil || status != 200 || !loginUnique(data) || json.Unmarshal(data, &reply) != nil || reply.Status == "" {
			return 503, nil
		}
		return 200, enrolMap{"approved": false, "attemptsLeft": reply.Status == "pending"}
	}
	prev, _, ok := o.enrolHead(s, "")
	if !ok {
		return 409, nil
	}
	var list struct{ Devices []struct{ ID, Kind string } }
	if o.call(o.row.Token, "GET", "/v1/devices", nil, &list) != 200 {
		return 503, nil
	}
	kind := ""
	for _, d := range list.Devices {
		if d.ID != r.DeviceID {
			continue
		}
		if kind != "" {
			return 409, nil
		}
		kind = "server"
		if d.Kind == "mobile" || d.Kind == "browser" {
			kind = d.Kind
		}
	}
	if kind == "" {
		return 410, nil
	}
	h := prev
	h.Seq++
	h.Prev = &s.Head.Digest
	h.At = uint64(parityNow().UnixMilli())
	h.Signer.Type, h.Signer.ID = "device", o.row.Device
	h.Devices = append(slices.Clone(prev.Devices), pageMember{r.DeviceID, kind, r.EncPub, r.SignPub, h.Seq, nil})
	if !h.valid(o.row.Account, s.Incarnation) || !h.follows(&prev, s.Head.Digest) {
		return 409, nil
	}
	raw := pageJSON(h)
	if len(raw) > 65535 {
		return 409, nil
	}
	sig, ok := o.session.Sign(pageAAD(loginLabel+"head", string(raw)))
	if !ok || !h.signedBy(&prev, raw, sig) {
		return 409, nil
	}
	adk, ok := o.session.SyncKey()
	defer clear(adk)
	if !ok || len(adk) != 32 {
		return 409, nil
	}
	digest := page64(pageHash(raw))
	wrap := enrolSeal(loginGrant{1, space, h.Incarnation, h.Generation, page64(adk), digest}, r, key)
	if wrap == "" {
		return 409, nil
	}
	body := pageJSON(enrolMap{"prevHead": s.Head.Digest, "head": enrolMap{"bytes": page64(raw), "signature": page64(sig)}, "wrap": wrap})
	_, waiting, status = o.enrolRequest(id)
	if status != 200 {
		return status, nil
	}
	if waiting != r {
		return 410, nil
	}
	var reply struct {
		OK    bool
		Head  loginPin
		Error string
	}
	status, data, err := o.session.Request(o.session.ctx, "POST", path+"/approve", body)
	defer clear(data)
	if err != nil || !loginUnique(data) || json.Unmarshal(data, &reply) != nil {
		return 503, nil
	}
	if status == 409 && reply.Error == "head_changed" {
		return 412, nil
	}
	if status == 409 || status == 410 || status == 404 {
		return 410, nil
	}
	if status != 200 || !reply.OK || reply.Head != (loginPin{h.Seq, digest}) || !o.session.Current() {
		return 503, nil
	}
	var keys loginKeys
	old := o.keys.Accounts[o.row.Account]
	if json.Unmarshal(old, &keys) != nil || keys.Device != o.row.Device || keys.Spaces[space] != o.session.space || !o.enrolCurrent() {
		return 503, nil
	}
	record := keys.Spaces[space]
	record.Pin = reply.Head
	keys.Spaces[space] = record
	o.session.Lock()
	o.keys.Accounts[o.row.Account] = pageJSON(keys)
	if !o.files.save(loginKeyFile, o.keys) {
		o.keys.Accounts[o.row.Account] = old
		return 503, nil
	}
	return 200, enrolMap{"approved": true}
}

func (o *loginOwner) enrolAction(q loginWire) any {
	var args struct {
		Account, ID, Body, From, To, Nonce string
		Wire                               json.RawMessage
	}
	if json.Unmarshal([]byte(q.Input), &args) != nil {
		return nil
	}
	if args.Account != o.row.Account || !o.enrolCurrent() {
		// Another machine chooses these. They must not end the owner's session.
		if q.Op == "enrol-claim" || q.Op == "enrol-vouch" || q.Op == "enrol-invited" {
			return enrolMap{"code": 404}
		}
		return nil
	}
	var body map[string]json.RawMessage
	if args.Body != "" && (!loginUnique([]byte(args.Body)) || json.Unmarshal([]byte(args.Body), &body) != nil || body == nil) {
		return nil
	}
	var code string
	// Only typing a code, starting a request and checking one read the body.
	coded := q.Op == "enrol-start" || q.Op == "enrol-approve" || q.Op == "enrol-check"
	if raw, found := body["code"]; coded && found {
		if json.Unmarshal(raw, &code) != nil || enrolCode(code) == "" {
			return enrolMap{"code": 400}
		}
		code = enrolCode(code)
	} else if q.Op == "enrol-start" {
		code = enrolNewCode()
	} else if coded {
		return enrolMap{"code": 400}
	}
	var result enrolMap
	var status int
	switch q.Op {
	case "enrol-start":
		status, result = o.startEnrol(code)
	case "enrol-cancel":
		if status = o.settleEnrol(true); status == 202 {
			status = 200
		}
	case "enrol-approve":
		status, result = o.admitEnrol(args.ID, code, enrolTyped, nil)
	case "enrol-check":
		status, result = o.admitEnrol(args.ID, code, enrolCheck, nil)
	case "enrol-match":
		status = o.confirmEnrol()
	case "enrol-invite":
		status, result = o.invite()
	case "enrol-invited":
		status, result = o.admitInvited()
	case "enrol-claim":
		status, result = o.claimEnrol(args.To, args.Nonce)
	case "enrol-vouch":
		status, result = o.vouchEnrol(args.From, args.To, args.Nonce, args.Wire)
	}
	if !o.enrolCurrent() {
		return nil
	}
	if status == 204 {
		status = 200
	}
	return enrolMap{"code": status, "result": result}
}

func (o *loginOwner) enrolView(reply enrolMap) {
	reply["requests"] = []enrolMap{}
	if o.index < 0 || o.next <= parityNow().UnixMilli() {
		return
	}
	if o.enrolEnded != "" {
		reply["ended"] = o.enrolEnded
	}
	// An approval that waits for the person to confirm the code outlives the request.
	if keys, p, ok := o.pendingEnrol(); ok && o.state == 202 && (p.Challenge != nil || p.Expires > parityNow().UnixMilli()) {
		view := p.public(keys)
		view["link"] = enrolLink("add-device", o.row.Account, p.Code, p.ID)
		reply["enrolment"] = view
	}
	if o.session != nil && o.session.Current() {
		reply["requests"] = o.enrolRequests
		if i := o.invitation; i != nil && i.expires > parityNow().UnixMilli() {
			reply["invitation"] = enrolMap{"link": enrolLink("join-account", o.row.Account, i.code, ""), "expiresAt": i.expires}
		}
		if o.joined != nil {
			reply["joined"] = o.joined
		}
		reply["generation"] = o.session.space.Generation
		devices := []enrolMap{}
		for _, member := range o.session.directory {
			if member.Revoked == nil && slices.Contains(o.beat.LiveDeviceIDs, member.ID) {
				devices = append(devices, enrolMap{"id": member.ID, "kind": member.Kind, "name": nil, "current": member.ID == o.row.Device})
			}
		}
		reply["devices"] = devices
	}
}

func (o *loginOwner) projectEnrolments(raw []json.RawMessage) {
	o.enrolRequests = []enrolMap{}
	if len(raw) == 0 {
		return
	}
	o.enrolSeen++
	var list struct {
		Devices []struct{ ID, Kind, Name string }
	}
	if o.call(o.row.Token, "GET", "/v1/devices", nil, &list) != 200 {
		return
	}
	for _, item := range raw {
		var r enrolRequest
		if json.Unmarshal(item, &r) != nil || !pageDeviceID.MatchString(r.ID) || !pageDeviceID.MatchString(r.DeviceID) ||
			r.CreatedAt <= parityNow().Unix()-600 || r.CreatedAt > parityNow().Unix()+60 {
			continue
		}
		for _, d := range list.Devices {
			if d.ID == r.DeviceID && slices.Contains(o.beat.LiveDeviceIDs, d.ID) {
				o.enrolRequests = append(o.enrolRequests, enrolMap{"id": r.ID, "deviceId": d.ID, "deviceName": d.Name, "kind": d.Kind, "createdAt": r.CreatedAt * 1000, "match": nil})
			}
		}
	}
}
