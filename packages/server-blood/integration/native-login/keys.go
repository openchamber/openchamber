package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"slices"
	"strconv"
	"time"
)

// Account-core wire documents. Preserve field order for canonical encodings.
const loginLabel = "openchamber-account-v1 "

type loginJWK struct {
	Kty string `json:"kty"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
	D   string `json:"d"`
}
type loginPair struct {
	Private loginJWK `json:"privateJwk"`
	Public  string   `json:"publicKey"`
}
type loginPin struct {
	Seq    uint64 `json:"seq"`
	Digest string `json:"digest"`
}
type loginSpace struct {
	Incarnation string   `json:"incarnation"`
	Generation  uint32   `json:"generation"`
	Wrap        string   `json:"selfWrap"`
	Pin         loginPin `json:"pin"`
}
type loginKeys struct {
	Device  string                `json:"deviceId"`
	Enc     loginPair             `json:"encKey"`
	Sign    loginPair             `json:"signKey"`
	Spaces  map[string]loginSpace `json:"keyspaces"`
	Pending json.RawMessage       `json:"pending"`
}
type loginRing struct {
	V          int               `json:"v"`
	Space      string            `json:"keyspace"`
	Inc        string            `json:"incarnation"`
	Generation uint32            `json:"generation"`
	ID         string            `json:"idKey"`
	Keys       map[string]string `json:"keys"`
}
type loginGrant struct {
	V          int    `json:"v"`
	Space      string `json:"keyspace"`
	Inc        string `json:"incarnation"`
	Generation uint32 `json:"generation"`
	Key        string `json:"key"`
	Head       string `json:"head"`
}
type loginBox struct {
	V     int      `json:"v"`
	Space string   `json:"keyspace"`
	Inc   string   `json:"incarnation"`
	Enc   loginJWK `json:"encPrivateJwk"`
	Sign  loginJWK `json:"signPrivateJwk"`
	First string   `json:"firstHead"`
	Since int      `json:"sinceSeq"`
}
type loginDraft struct {
	kit         string
	until       time.Time
	keys        loginKeys
	body        []byte
	replacement bool
}

func loginPairFor(scalar, point []byte) loginPair {
	defer clear(scalar)
	return loginPair{loginJWK{"EC", "P-256", page64(point[1:33]), page64(point[33:]), page64(scalar)}, page64(point)}
}
func loginGenerate() (loginPair, loginPair, bool) {
	enc, e := ecdh.P256().GenerateKey(rand.Reader)
	sign, s := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if e != nil || s != nil {
		return loginPair{}, loginPair{}, false
	}
	d, err := sign.Bytes()
	pub, err2 := sign.PublicKey.Bytes()
	if err != nil || err2 != nil {
		return loginPair{}, loginPair{}, false
	}
	return loginPairFor(enc.Bytes(), enc.PublicKey().Bytes()), loginPairFor(d, pub), true
}
func (k loginKeys) open() (*ecdh.PrivateKey, *ecdsa.PrivateKey, bool) {
	d, s := pageBytes(k.Enc.Private.D), pageBytes(k.Sign.Private.D)
	defer clear(d)
	defer clear(s)
	enc, err := ecdh.P256().NewPrivateKey(d)
	sign, err2 := ecdsa.ParseRawPrivateKey(elliptic.P256(), s)
	if err != nil || err2 != nil {
		return nil, nil, false
	}
	pub, err := sign.PublicKey.Bytes()
	return enc, sign, err == nil && k.Enc == loginPairFor(bytes.Clone(d), enc.PublicKey().Bytes()) &&
		k.Sign == loginPairFor(bytes.Clone(s), pub)
}
func loginSignature(key *ecdsa.PrivateKey, message []byte) []byte {
	r, s, err := ecdsa.Sign(rand.Reader, key, pageHash(message))
	if err != nil {
		return nil
	}
	out := make([]byte, 64)
	r.FillBytes(out[:32])
	s.FillBytes(out[32:])
	return out
}
func loginCommit(adk, salt []byte, generation uint32) string {
	key, err := hkdf.Key(sha256.New, adk, salt, loginLabel+"key commit", 32)
	if err != nil {
		return ""
	}
	defer clear(key)
	mac := hmac.New(sha256.New, key)
	mac.Write(binary.BigEndian.AppendUint32(nil, generation))
	return page64(mac.Sum(nil))
}
func (g loginGrant) aad(purpose string, pub []byte) []byte {
	return pageAAD(loginLabel+"wrap", purpose, g.Space, g.Inc, string(binary.BigEndian.AppendUint32(nil, g.Generation)), page64(pageHash(pub)), "")
}
func (g loginGrant) seal(purpose string, pub []byte) string {
	peer, err := ecdh.P256().NewPublicKey(pub)
	if err != nil {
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
	prefix := append([]byte{1, 1}, eph.PublicKey().Bytes()...)
	gcm := pageGCM(shared, pageHash(append(prefix, pub...)), loginLabel+"wrap "+purpose)
	plain := pageJSON(g)
	defer clear(plain)
	return page64(append(prefix, pageEncrypt(gcm, plain, g.aad(purpose, pub))...))
}
func loginPrepare(account, device string, saved json.RawMessage) *loginDraft {
	if !pageAccountID.MatchString(account) || !pageDeviceID.MatchString(device) {
		return nil
	}
	space, inc := "acct:"+account, page64(pageRandom(16))
	keys := loginKeys{Device: device, Spaces: map[string]loginSpace{}}
	if saved != nil {
		if !loginUnusedKeys(saved, device, &keys) {
			return nil
		}
	} else {
		var ok bool
		keys.Enc, keys.Sign, ok = loginGenerate()
		if !ok {
			return nil
		}
	}
	enc, sign := keys.Enc, keys.Sign
	re, rs, valid := loginGenerate()
	if !valid {
		return nil
	}
	_, priv, ok := keys.open()
	if !ok {
		return nil
	}
	adk, id := pageRandom(32), pageRandom(32)
	defer clear(adk)
	defer clear(id)
	salt := []byte(space + "\x00" + inc)
	prefix := []byte{1, 0, 0, 0, 1}
	plain := pageJSON(loginRing{1, space, inc, 1, page64(id), map[string]string{"1": page64(adk)}})
	defer clear(plain)
	ring := append(prefix, pageEncrypt(pageGCM(adk, salt, loginLabel+"keyring"), plain, pageAAD(loginLabel+"keyring", string(prefix), space, inc))...)
	h := pageSignedHead{V: 1, Keyspace: space, Incarnation: inc, Seq: 1, Generation: 1, Commit: loginCommit(adk, salt, 1),
		Ring: page64(pageHash(ring)), Devices: []pageMember{{device, "server", enc.Public, sign.Public, 1, nil}}, At: uint64(parityNow().UnixMilli())}
	h.Signer.Type, h.Signer.ID = "device", device
	h.Recovery.Enc, h.Recovery.Sign, h.Recovery.Since = re.Public, rs.Public, 1
	raw := pageJSON(h)
	digest := page64(pageHash(raw))
	sig := loginSignature(priv, pageAAD(loginLabel+"head", string(raw)))
	if !h.valid(account, inc) || !h.signedBy(nil, raw, sig) {
		return nil
	}
	grant := loginGrant{1, space, inc, 1, page64(adk), digest}
	wrap, recovery := grant.seal("device-key", pageBytes(enc.Public)), grant.seal("recovery-key", pageBytes(re.Public))
	if wrap == "" || recovery == "" {
		return nil
	}
	kit, secret := loginNewCode()
	defer clear(secret)
	recoveryBox, admission := loginSealBox(secret, loginBox{1, space, inc, re.Private, rs.Private, digest, 1})
	if recoveryBox == "" {
		return nil
	}
	body := pageJSON(map[string]any{"head": map[string]string{"bytes": page64(raw), "signature": page64(sig)}, "keyring": page64(ring),
		"wrap": wrap, "recoveryWrap": recovery, "recoveryBox": recoveryBox, "recoveryAdmissionHash": admission})
	keys.Pending = pageJSON(map[string]any{"type": "setup", "keyspace": space, "incarnation": inc, "generation": 1, "head": loginPin{1, digest}, "selfWrap": wrap})
	return &loginDraft{kit, parityNow().Add(30 * time.Minute), keys, body, false}
}

func loginNewCode() (string, []byte) {
	secret := pageRandom(18)
	secret[17] &= 0xf0
	alphabet := base32.NewEncoding("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
	code := alphabet.EncodeToString(secret)[:28]
	code += alphabet.EncodeToString(pageHash([]byte(loginLabel + "kit check" + code)))[:4]
	kit := "OCRK1"
	for i := 0; i < len(code); i += 4 {
		kit += "-" + code[i:i+4]
	}
	return kit, secret
}

func loginSealBox(secret []byte, material loginBox) (string, string) {
	space := material.Space
	boxPlain := pageJSON(material)
	defer clear(boxPlain)
	box := append([]byte{1}, pageEncrypt(pageGCM(secret, []byte(space), loginLabel+"recovery box"), boxPlain, pageAAD(loginLabel+"recovery box", "\x01", space))...)
	auth, err := hkdf.Key(sha256.New, secret, []byte(space), loginLabel+"recovery auth", 32)
	if err != nil {
		return "", ""
	}
	defer clear(auth)
	return page64(box), page64(pageHash(auth))
}

type loginSetup struct {
	Type, Keyspace, Incarnation, SelfWrap string
	Generation                            uint32
	Head                                  loginPin
}

func loginUnusedKeys(raw json.RawMessage, device string, keys *loginKeys) bool {
	return json.Unmarshal(raw, keys) == nil && keys.Device == device && keys.Spaces != nil &&
		len(keys.Spaces) == 0 && string(keys.Pending) == "null"
}

// Require the original local pin, signed chain, device membership, self wrap,
// current key commitment and authenticated keyring before making keys usable.
func loginUnlock(account string, keys loginKeys, dir pageDirectory, pin loginPin, ring []byte, generation uint32, fetch func() string, prior *loginSpace) (*loginSession, bool) {
	head, chain, ok := dir.verify(account)
	space := "acct:" + account
	local, found := keys.Spaces[space]
	if !found {
		var pending loginSetup
		if json.Unmarshal(keys.Pending, &pending) != nil || (pending.Type != "setup" && pending.Type != "restore") || pending.Keyspace != space ||
			(pending.Type == "setup" && (pending.Head.Seq != 1 || pending.Generation != 1)) {
			return nil, false
		}
		local = loginSpace{pending.Incarnation, pending.Generation, pending.SelfWrap, pending.Head}
	}
	if !ok || pin.Seq != uint64(len(chain)) || pin.Digest != head.Digest || local.Pin.Seq == 0 || local.Pin.Seq > pin.Seq ||
		chain[local.Pin.Seq-1] != local.Pin.Digest || head.Incarnation != local.Incarnation || local.Generation == 0 || local.Generation > generation {
		return nil, false
	}
	if prior != nil && (prior.Pin.Seq == 0 || prior.Pin.Seq > local.Pin.Seq || chain[prior.Pin.Seq-1] != prior.Pin.Digest ||
		prior.Incarnation != local.Incarnation || prior.Generation == 0 || prior.Generation > local.Generation) {
		return nil, false
	}
	var pending loginSetup
	if found && json.Unmarshal(keys.Pending, &pending) == nil && pending.Type == "rotate" {
		if pending.Keyspace != space || pending.Incarnation != local.Incarnation ||
			pending.Head.Seq != local.Pin.Seq+1 || pending.Generation != local.Generation+1 {
			return nil, false
		}
		if pending.Head.Seq <= pin.Seq && chain[pending.Head.Seq-1] == pending.Head.Digest {
			local = loginSpace{pending.Incarnation, pending.Generation, pending.SelfWrap, pending.Head}
		}
	}
	member, live := head.Devices[keys.Device]
	enc, sign, valid := keys.open()
	if !live || !valid || page64(member.Enc) != keys.Enc.Public || page64(member.Sign) != keys.Sign.Public {
		return nil, false
	}
	var h, pinned pageSignedHead
	for _, row := range dir.Heads {
		raw := pageBytes(row.Bytes)
		digest := page64(pageHash(raw))
		if digest == head.Digest {
			if json.Unmarshal(raw, &h) != nil {
				return nil, false
			}
		}
		if digest == local.Pin.Digest {
			if json.Unmarshal(raw, &pinned) != nil {
				return nil, false
			}
		}
	}
	if h.Generation != generation || pinned.Generation != local.Generation {
		return nil, false
	}
	grant, ok := loginOpenGrant(enc, "device-key", pinned, pageBytes(local.Wrap))
	if !ok || !slices.Contains(chain[:local.Pin.Seq], grant.Head) {
		return nil, false
	}
	if generation != local.Generation {
		grant, ok = loginOpenGrant(enc, "device-key", h, pageBytes(fetch()))
		if !ok || !slices.Contains(chain[local.Pin.Seq:], grant.Head) {
			return nil, false
		}
		grant.Head = head.Digest
		local.Wrap = grant.seal("device-key", member.Enc)
		if local.Wrap == "" {
			return nil, false
		}
	}
	adk := pageBytes(grant.Key)
	defer clear(adk)
	var previous [][]byte
	id, ok := loginReadRing(h, ring, adk, &previous)
	if !ok {
		return nil, false
	}
	return &loginSession{head: h, enc: enc, sign: sign, id: id, adk: bytes.Clone(adk), previous: previous, members: head.Devices, directory: h.Devices, space: loginSpace{head.Incarnation, generation, local.Wrap, pin},
		b: accountBinding{Account: account, Device: keys.Device, Root: head.Root, Digest: head.Digest, Keyspace: space, Incarnation: head.Incarnation}}, true
}

func loginOpenGrant(enc *ecdh.PrivateKey, purpose string, h pageSignedHead, w []byte) (loginGrant, bool) {
	if enc == nil || (purpose != "device-key" && purpose != "recovery-key") || h.Generation == 0 ||
		len(w) < 95 || w[0] != 1 || w[1] != 1 {
		return loginGrant{}, false
	}
	pub, err := ecdh.P256().NewPublicKey(w[2:67])
	if err != nil {
		return loginGrant{}, false
	}
	shared, err := enc.ECDH(pub)
	if err != nil {
		return loginGrant{}, false
	}
	defer clear(shared)
	point := enc.PublicKey().Bytes()
	grant := loginGrant{V: 1, Space: h.Keyspace, Inc: h.Incarnation, Generation: h.Generation}
	gcm := pageGCM(shared, pageHash(append(bytes.Clone(w[:67]), point...)), loginLabel+"wrap "+purpose)
	raw, err := gcm.Open(nil, w[67:79], w[79:], grant.aad(purpose, point))
	defer clear(raw)
	var opened loginGrant
	if err != nil || json.Unmarshal(raw, &opened) != nil || !bytes.Equal(pageJSON(opened), raw) || opened.V != 1 ||
		opened.Space != h.Keyspace || opened.Inc != h.Incarnation || opened.Generation != h.Generation || len(pageBytes(opened.Head)) != 32 {
		return loginGrant{}, false
	}
	adk := pageBytes(opened.Key)
	defer clear(adk)
	if len(adk) != 32 || loginCommit(adk, []byte(h.Keyspace+"\x00"+h.Incarnation), h.Generation) != h.Commit {
		return loginGrant{}, false
	}
	return opened, true
}

func loginOpenRing(h pageSignedHead, ring, adk []byte) ([]byte, bool) {
	return loginReadRing(h, ring, adk, nil)
}

func loginReadRing(h pageSignedHead, ring, adk []byte, previous *[][]byte) ([]byte, bool) {
	salt := []byte(h.Keyspace + "\x00" + h.Incarnation)
	if len(adk) != 32 || h.Generation == 0 || len(ring) < 33 || ring[0] != 1 || binary.BigEndian.Uint32(ring[1:5]) != h.Generation ||
		page64(pageHash(ring)) != h.Ring || loginCommit(adk, salt, h.Generation) != h.Commit {
		return nil, false
	}
	plain, err := pageGCM(adk, salt, loginLabel+"keyring").Open(nil, ring[5:17], ring[17:], pageAAD(loginLabel+"keyring", string(ring[:5]), h.Keyspace, h.Incarnation))
	defer clear(plain)
	var r loginRing
	if err != nil || json.Unmarshal(plain, &r) != nil || r.V != 1 || r.Space != h.Keyspace || r.Inc != h.Incarnation ||
		r.Generation != h.Generation || len(r.Keys) != int(h.Generation) || r.Keys[strconv.Itoa(len(r.Keys))] != page64(adk) || len(pageBytes(r.ID)) != 32 {
		return nil, false
	}
	canonical := loginRingBytes(r)
	defer clear(canonical)
	if !bytes.Equal(canonical, plain) {
		return nil, false
	}
	if previous != nil {
		for i := 1; i < len(r.Keys); i++ {
			*previous = append(*previous, pageBytes(r.Keys[strconv.Itoa(i)]))
		}
	}
	return pageBytes(r.ID), true
}

func loginRingBytes(r loginRing) []byte {
	// Account-core writes integer property names in numeric order. Go maps
	// would place generation 10 before generation 2.
	var canonical bytes.Buffer
	rKeys := r.Keys
	r.Keys = nil
	prefix := pageJSON(r)
	canonical.Write(bytes.TrimSuffix(prefix, []byte("null}")))
	canonical.WriteByte('{')
	for i := 1; i <= len(rKeys); i++ {
		name := strconv.Itoa(i)
		key := rKeys[name]
		if len(pageBytes(key)) != 32 {
			clear(canonical.Bytes())
			return nil
		}
		if i > 1 {
			canonical.WriteByte(',')
		}
		canonical.WriteString(`"` + name + `":"` + key + `"`)
	}
	canonical.WriteString("}}")
	return canonical.Bytes()
}
