package main

import (
	"bytes"
	"crypto/ecdh"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
)

// The signed chain of account-core head.ts, the grants of wrap.ts and the key
// file of account-keys/key-file.ts. Names of errors reach the page, so they
// are main's own. The primitives are those the managed login already uses.
type acctHead struct {
	pageSignedHead
	raw, sig []byte
	digest   string
}
type acctWireHead struct {
	Bytes     string `json:"bytes"`
	Signature string `json:"signature"`
}

func (h acctHead) wire() acctWireHead { return acctWireHead{page64(h.raw), page64(h.sig)} }
func (h acctHead) pin() loginPin      { return loginPin{h.Seq, h.digest} }
func (h acctHead) member(id string) *pageMember {
	for i := range h.Devices {
		if h.Devices[i].ID == id {
			return &h.Devices[i]
		}
	}
	return nil
}

func acctInvalid(msg string) { acctThrow(failCore, "invalid-head", msg) }
func acctFork(msg string)    { acctThrow(failCore, "fork-detected", msg) }

func acctParseHead(raw, sig []byte) acctHead {
	h := acctHead{raw: raw, sig: sig, digest: page64(pageHash(raw))}
	if json.Unmarshal(raw, &h.pageSignedHead) != nil {
		acctThrow(failCore, "unsupported-format", "Not JSON")
	}
	if !bytes.Equal(pageJSON(h.pageSignedHead), raw) {
		acctThrow(failCore, "unsupported-format", "Document is not in canonical form")
	}
	ids := map[string]bool{}
	for _, d := range h.Devices {
		ids[d.ID] = true
	}
	if len(ids) != len(h.Devices) {
		acctInvalid("Device ids repeat")
	}
	if (h.Seq == 1) != (h.Prev == nil) {
		acctInvalid("Only the first head has no previous head")
	}
	for _, d := range h.Devices {
		if d.Added > h.Seq {
			acctInvalid("Device added after this head")
		}
		if d.Revoked != nil && (*d.Revoked > h.Seq || *d.Revoked <= d.Added) {
			acctInvalid("Bad revocation sequence")
		}
	}
	if h.Recovery.Since > h.Seq {
		acctInvalid("Recovery set after this head")
	}
	if h.Signer.Type == "device" && !ids[h.Signer.ID] {
		acctInvalid("Signer is not a listed device")
	}
	if !h.valid(strings.TrimPrefix(h.Keyspace, "acct:"), h.Incarnation) {
		acctThrow(failCore, "unsupported-format", "Unexpected document: Invalid input")
	}
	return h
}

func acctFirst(h acctHead) acctHead {
	switch {
	case h.Seq != 1 || h.Prev != nil:
		acctInvalid("Not a first head")
	case h.Generation != 1:
		acctInvalid("The first head is generation 1")
	case len(h.Devices) != 1:
		acctInvalid("The first head lists one device")
	case h.Devices[0].Added != 1 || h.Devices[0].Revoked != nil:
		acctInvalid("The first device is added at 1")
	case h.Recovery.Since != 1:
		acctInvalid("The first recovery is set at 1")
	case h.Signer.Type != "device" || h.Signer.ID != h.Devices[0].ID:
		acctInvalid("The first head is signed by its device")
	}
	if !h.signedBy(nil, h.raw, h.sig) {
		acctThrow(failCore, "bad-signature", "Head signature does not verify")
	}
	return h
}

func acctNext(prev, h acctHead) acctHead {
	if h.Keyspace != prev.Keyspace || h.Incarnation != prev.Incarnation {
		acctInvalid("Keyspace or incarnation changed")
	}
	if h.Seq != prev.Seq+1 {
		acctInvalid("Sequence does not follow")
	}
	if h.Prev == nil || *h.Prev != prev.digest {
		acctFork("Head does not extend the previous head")
	}
	if !h.follows(&prev.pageSignedHead, prev.digest) {
		acctInvalid("The head does not follow the previous one")
	}
	if h.Signer.Type == "device" {
		if d := prev.member(h.Signer.ID); d == nil {
			acctInvalid("Signer is not a device of the previous head")
		} else if d.Revoked != nil {
			acctInvalid("Signer is revoked")
		}
	}
	if !h.signedBy(&prev.pageSignedHead, h.raw, h.sig) {
		acctThrow(failCore, "bad-signature", "Head signature does not verify")
	}
	return h
}

func acctOrder(heads []acctHead) []acctHead {
	heads = slices.Clone(heads)
	sort.SliceStable(heads, func(i, j int) bool { return heads[i].Seq < heads[j].Seq })
	out := heads[:0]
	for _, h := range heads {
		if n := len(out); n > 0 && out[n-1].Seq == h.Seq {
			if out[n-1].digest != h.digest {
				acctFork("Two heads share a sequence number")
			}
			continue
		}
		out = append(out, h)
	}
	return out
}

func acctChainFrom(anchor acctHead, heads []acctHead) acctHead {
	for _, h := range acctOrder(heads) {
		if h.Seq < anchor.Seq {
			continue
		}
		if h.Seq == anchor.Seq {
			if h.digest != anchor.digest {
				acctFork("A verified head was replaced")
			}
			continue
		}
		anchor = acctNext(anchor, h)
	}
	return anchor
}

func acctAt(heads []acctHead, seq uint64) *acctHead {
	for i := range heads {
		if heads[i].Seq == seq {
			return &heads[i]
		}
	}
	return nil
}

func acctAdvance(pin loginPin, heads []acctHead) acctHead {
	pinned := acctAt(acctOrder(heads), pin.Seq)
	if pinned == nil {
		acctFork("The pinned head is missing")
	}
	if pinned.digest != pin.Digest {
		acctFork("The pinned head was replaced")
	}
	return acctChainFrom(*pinned, heads)
}

func (k *acctDeviceKeys) signHead(h pageSignedHead) acctHead {
	raw := pageJSON(h)
	return acctParseHead(raw, loginSignature(k.sign, pageAAD(loginLabel+"head", string(raw))))
}

func acctFollowing(prev acctHead) pageSignedHead {
	h := prev.pageSignedHead
	digest := prev.digest
	h.Devices = slices.Clone(h.Devices)
	h.Seq, h.Prev, h.At = prev.Seq+1, &digest, uint64(acctNow())
	h.Signer.Type, h.Signer.ID = "device", ""
	return h
}

// openKeyGrant. A code key makes the code-bound form, bound to the enrolment.
func acctOpenGrant(enc *ecdh.PrivateKey, purpose, space, inc string, generation uint32, codeKey []byte, binding string, w []byte) loginGrant {
	mode := byte(1)
	if codeKey != nil {
		mode = 2
	}
	if len(w) < 95 {
		acctThrow(failCore, "unsupported-format", "Wrap too short")
	}
	if w[0] != 1 {
		acctThrow(failCore, "unsupported-format", "Unknown wrap format")
	}
	if w[1] != 1 && w[1] != 2 {
		acctThrow(failCore, "unsupported-format", "Unknown wrap mode")
	}
	if w[1] != mode {
		acctThrow(failCore, "payload-mismatch", "Wrap mode is not the expected one")
	}
	peer, err := ecdh.P256().NewPublicKey(w[2:67])
	var shared []byte
	if err == nil {
		shared, err = enc.ECDH(peer)
	}
	if err != nil {
		acctThrow(failCore, "unsupported-format", "Wrap carries an invalid ephemeral key")
	}
	material := slices.Concat(shared, codeKey)
	clear(shared)
	defer clear(material)
	pub := enc.PublicKey().Bytes()
	aad := pageAAD(loginLabel+"wrap", purpose, space, inc, string(binary.BigEndian.AppendUint32(nil, generation)), page64(pageHash(pub)), binding)
	raw, err := pageGCM(material, pageHash(slices.Concat(w[:67], pub)), loginLabel+"wrap "+purpose).Open(nil, w[67:79], w[79:], aad)
	if err != nil {
		acctThrow(failCore, "bad-ciphertext", "Decryption failed")
	}
	defer clear(raw)
	var g loginGrant
	if json.Unmarshal(raw, &g) != nil || !bytes.Equal(pageJSON(g), raw) || g.V != 1 || len(pageBytes(g.Key)) != 32 || len(pageBytes(g.Head)) != 32 {
		acctThrow(failCore, "unsupported-format", "Document is not in canonical form")
	}
	if g.Space != space || g.Inc != inc || g.Generation != generation {
		acctThrow(failCore, "payload-mismatch", "Key grant is for another keyspace or generation")
	}
	return g
}

func acctSalt(space, inc string) []byte { return []byte(space + "\x00" + inc) }

func (h acctHead) assertCommit(key []byte) {
	if loginCommit(key, acctSalt(h.Keyspace, h.Incarnation), h.Generation) != h.Commit {
		acctThrow(failCore, "key-commit-mismatch", "Key does not match the head")
	}
}

// openKeyring and sealKeyring. keys holds every generation from the first.
type acctRing struct {
	id   []byte
	keys [][]byte
}

func (r acctRing) generation() uint32 { return uint32(len(r.keys)) }
func (r acctRing) key() []byte        { return r.keys[len(r.keys)-1] }

func acctOpenRing(h acctHead, raw, key []byte) acctRing {
	if page64(pageHash(raw)) != h.Ring {
		acctThrow(failCore, "payload-mismatch", "Keyring is not the one the head commits to")
	}
	var previous [][]byte
	id, ok := loginReadRing(h.pageSignedHead, raw, key, &previous)
	if !ok {
		acctThrow(failCore, "payload-mismatch", "Keyring disagrees with the granted key")
	}
	return acctRing{id, append(previous, bytes.Clone(key))}
}

func (r acctRing) seal(space, inc string) []byte {
	ring := loginRing{1, space, inc, r.generation(), page64(r.id), map[string]string{}}
	for i, key := range r.keys {
		ring.Keys[itoa(i+1)] = page64(key)
	}
	plain := loginRingBytes(ring)
	defer clear(plain)
	prefix := binary.BigEndian.AppendUint32([]byte{1}, r.generation())
	return append(prefix, pageEncrypt(pageGCM(r.key(), acctSalt(space, inc), loginLabel+"keyring"), plain, pageAAD(loginLabel+"keyring", string(prefix), space, inc))...)
}

// account-keys.json. Entries of other accounts stay as they are.
type acctCeremony struct {
	Type       string         `json:"type"`
	Space      string         `json:"keyspace"`
	Inc        string         `json:"incarnation,omitempty"`
	Generation uint32         `json:"generation,omitempty"`
	Head       *loginPin      `json:"head,omitempty"`
	Wrap       string         `json:"selfWrap,omitempty"`
	ID         string         `json:"enrolmentId,omitempty"`
	Key        string         `json:"codeKey,omitempty"`
	Code       string         `json:"code,omitempty"`
	Expires    float64        `json:"expiresAt,omitempty"`
	Secret     string         `json:"secret,omitempty"`
	Challenge  *acctChallenge `json:"challenge,omitempty"`
	Confirmed  bool           `json:"matchConfirmed,omitempty"`
}
type acctChallenge struct {
	Nonce    string `json:"nonce"`
	Device   string `json:"deviceId"`
	Approver string `json:"approverSignPub"`
}
type acctKeys struct {
	Device  string                `json:"deviceId"`
	Spaces  map[string]loginSpace `json:"keyspaces"`
	Pending *acctCeremony         `json:"pending"`
	Enc     *loginPair            `json:"encKey"`
	Sign    *loginPair            `json:"signKey"`
}
type acctKeyFile struct {
	Version  int                        `json:"version"`
	Accounts map[string]json.RawMessage `json:"accounts"`
}

func acctUnreadable(msg string) { acctThrow(failUnreadable, "", msg) }

func (r *acctRuntime) readKeyFile() (file acctKeyFile, damaged bool) {
	raw, err := os.ReadFile(filepath.Join(r.dir, loginKeyFile))
	if os.IsNotExist(err) {
		return acctKeyFile{1, map[string]json.RawMessage{}}, false
	}
	if err != nil {
		acctUnreadable("The key file cannot be read: " + err.Error())
	}
	if json.Unmarshal(raw, &file) != nil || file.Version != 1 || file.Accounts == nil {
		return file, true
	}
	return file, false
}

func (s *acctShape) pair(v any) *loginPair {
	if v == nil {
		return nil
	}
	m := s.object(v)
	j := s.object(m["privateJwk"])
	pair := loginPair{loginJWK{s.text(j, "kty"), s.text(j, "crv"), s.text(j, "x"), s.text(j, "y"), s.text(j, "d")}, s.text(m, "publicKey")}
	if len(j) != 5 || pair.Private.Kty != "EC" || pair.Private.Crv != "P-256" {
		s.fail()
	}
	for _, part := range []string{pair.Private.X, pair.Private.Y, pair.Private.D} {
		if len(pageBytes(part)) != 32 {
			s.fail()
		}
	}
	return &pair
}

func (s *acctShape) pin(v any) loginPin {
	m := s.object(v)
	return loginPin{uint64(s.whole(m, "seq", 1, acctSafe)), s.text(m, "digest")}
}

func (s *acctShape) ceremony(v any) *acctCeremony {
	if v == nil {
		return nil
	}
	m := s.object(v)
	p := &acctCeremony{Type: s.text(m, "type"), Space: s.text(m, "keyspace")}
	switch p.Type {
	case "setup", "restore", "rotate":
		head := s.pin(m["head"])
		p.Inc, p.Generation, p.Head, p.Wrap = s.text(m, "incarnation"), uint32(s.whole(m, "generation", 1, 1<<32-1)), &head, s.text(m, "selfWrap")
	case "enrol":
		p.ID, p.Key, p.Code, p.Expires = s.text(m, "enrolmentId"), s.text(m, "codeKey"), s.text(m, "code"), s.number(m, "expiresAt")
		if secret := s.optional(m, "secret"); secret != nil {
			p.Secret = *secret
		}
		if asked, found := m["challenge"]; found {
			c := s.object(asked)
			p.Challenge = &acctChallenge{s.text(c, "nonce"), s.text(c, "deviceId"), s.text(c, "approverSignPub")}
		}
		if _, found := m["matchConfirmed"]; found {
			p.Confirmed = s.yes(m, "matchConfirmed")
		}
	default:
		s.fail()
	}
	return p
}

func acctReadKeys(raw json.RawMessage) (*acctKeys, bool) {
	v, ok := acctParse(raw)
	s := &acctShape{bad: !ok}
	m := s.object(v)
	for _, name := range []string{"encKey", "signKey", "pending"} {
		if _, found := m[name]; !found {
			s.fail()
		}
	}
	k := &acctKeys{s.text(m, "deviceId"), map[string]loginSpace{}, s.ceremony(m["pending"]), s.pair(m["encKey"]), s.pair(m["signKey"])}
	for name, v := range s.object(m["keyspaces"]) {
		row := s.object(v)
		k.Spaces[name] = loginSpace{s.text(row, "incarnation"), uint32(s.whole(row, "generation", 1, 1<<32-1)), s.text(row, "selfWrap"), s.pin(row["pin"])}
	}
	return k, !s.bad
}

func (r *acctRuntime) keyFile() acctKeyFile {
	file, damaged := r.readKeyFile()
	if damaged {
		acctUnreadable("The key file is damaged")
	}
	return file
}

func (r *acctRuntime) writeKeyFile(file acctKeyFile) {
	if err := os.MkdirAll(r.dir, 0700); err != nil {
		panic(err)
	}
	acctWrite(filepath.Join(r.dir, loginKeyFile), acctPretty(file))
}

// The state of one account, or nil when this device has none.
func (e *acctEntry) state() *acctKeys {
	raw, found := e.r.keyFile().Accounts[e.account]
	if !found {
		return nil
	}
	k, ok := acctReadKeys(raw)
	if !ok {
		acctUnreadable("This account's keys in the key file are damaged")
	}
	if k.Device != e.device {
		return nil
	}
	return k
}

func (e *acctEntry) saveState(change func(*acctKeys)) {
	k := e.state()
	if k == nil {
		k = &acctKeys{Device: e.device, Spaces: map[string]loginSpace{}}
	}
	change(k)
	file := e.r.keyFile()
	file.Accounts[e.account] = acctJSON(k)
	e.r.writeKeyFile(file)
}

func (e *acctEntry) setPending(p *acctCeremony) { e.saveState(func(k *acctKeys) { k.Pending = p }) }
func (e *acctEntry) saveRecord(space loginSpace, p *acctCeremony) {
	e.saveState(func(k *acctKeys) { k.Spaces[e.space], k.Pending = space, p })
}

func (r *acctRuntime) removeKeys(account, device string) {
	file, damaged := r.readKeyFile()
	if damaged {
		path := filepath.Join(r.dir, loginKeyFile)
		if err := os.Rename(path, fmt.Sprintf("%s.unreadable-%d", path, int64(acctNow()))); err != nil && !os.IsNotExist(err) {
			panic(err)
		}
		return
	}
	if k, ok := acctReadKeys(file.Accounts[account]); ok && k.Device != device {
		return
	}
	delete(file.Accounts, account)
	r.writeKeyFile(file)
}
