package main

import (
	"bytes"
	"context"
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/base32"
	"encoding/json"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

// Account-core's 28 Crockford digits encode 140 bits. Append a zero
// digit for base32's last byte, whose low nibble must be zero.
func loginParseKit(text string) []byte {
	compact := strings.Map(func(r rune) rune {
		switch {
		case r == '-' || unicode.IsSpace(r) || r == '\ufeff':
			return -1
		case r == 'I' || r == 'L':
			return '1'
		case r == 'O':
			return '0'
		}
		return r
	}, strings.ToUpper(text))
	if len(compact) == 37 {
		compact = strings.TrimPrefix(compact, "0CRK1")
	}
	if len(compact) != 32 {
		return nil
	}
	alphabet := base32.NewEncoding("0123456789ABCDEFGHJKMNPQRSTVWXYZ").WithPadding(base32.NoPadding)
	if alphabet.EncodeToString(pageHash([]byte(loginLabel + "kit check" + compact[:28])))[:4] != compact[28:] {
		return nil
	}
	secret, err := alphabet.DecodeString(compact[:28] + "0")
	if err != nil || len(secret) != 18 {
		clear(secret)
		return nil
	}
	return secret
}

type loginRecovery struct {
	pageDirectory
	RecoveryBox, RecoveryWrap, Keyring string
}

func (o *loginOwner) recoveryCurrent() bool {
	return o.index >= 0 && o.row.Account == o.beat.Owner.AccountID && o.beat.Owner.AccessEpoch > 0 &&
		slices.Contains(o.beat.LiveDeviceIDs, o.row.Device) && o.next > parityNow().UnixMilli() && o.files.current()
}

// Only known error codes cross the native boundary. Never relay service
// messages or include the submitted kit in a diagnostic.
func (o *loginOwner) openRecovery(secret []byte, space string, answer *loginRecovery) string {
	auth, err := hkdf.Key(sha256.New, secret, []byte(space), loginLabel+"recovery auth", 32)
	defer clear(auth)
	if err != nil || !o.recoveryCurrent() {
		return "unreachable"
	}
	input := pageJSON(map[string]string{"admission": page64(auth)})
	defer clear(input)
	ctx, cancel := context.WithDeadline(context.Background(), time.UnixMilli(o.next))
	defer cancel()
	status, raw, err := loginHTTP(ctx, o.api, o.row.Token, "POST", "/v1/keys/recovery/open", input)
	defer clear(raw)
	if err != nil || !o.recoveryCurrent() {
		return "unreachable"
	}
	if status == 401 {
		return "unauthorized"
	}
	if !loginUnique(raw) {
		return "unreachable"
	}
	if status != 200 {
		var failure struct{ Error string }
		if status >= 400 && status < 500 && json.Unmarshal(raw, &failure) == nil {
			switch failure.Error {
			case "bad_admission":
				return "wrong-kit"
			case "no_recovery":
				return "not-set-up"
			case "rate_limited":
				return "rate_limited"
			}
		}
		return "unreachable"
	}
	if json.Unmarshal(raw, answer) != nil {
		return "unreachable"
	}
	return ""
}

func (o *loginOwner) restoreFromKit(secret []byte) string {
	account, device := o.row.Account, o.row.Device
	space := "acct:" + account
	var response loginRecovery
	if failure := o.openRecovery(secret, space, &response); failure != "" {
		return failure
	}
	raw := pageBytes(response.RecoveryBox)
	if len(raw) < 29 || raw[0] != 1 {
		return "wrong-kit"
	}
	gcm := pageGCM(secret, []byte(space), loginLabel+"recovery box")
	plain, err := gcm.Open(nil, raw[1:13], raw[13:], pageAAD(loginLabel+"recovery box", "\x01", space))
	defer clear(plain)
	var box loginBox
	if err != nil || json.Unmarshal(plain, &box) != nil || !bytes.Equal(plain, pageJSON(box)) ||
		box.V != 1 || box.Space != space || box.Since < 1 {
		return "wrong-kit"
	}
	response.Incarnation = box.Inc
	head, chain, valid := response.verify(account)
	if !valid || head.Root != box.First {
		return "fork-detected"
	}
	var h pageSignedHead
	for _, row := range response.Heads {
		data := pageBytes(row.Bytes)
		if page64(pageHash(data)) == head.Digest {
			if json.Unmarshal(data, &h) != nil {
				return "fork-detected"
			}
			break
		}
	}
	recovery := loginKeys{Enc: loginPair{box.Enc, h.Recovery.Enc}, Sign: loginPair{box.Sign, h.Recovery.Sign}}
	enc, sign, valid := recovery.open()
	if !valid || uint64(box.Since) != h.Recovery.Since {
		return "old-kit"
	}
	grant, valid := loginOpenGrant(enc, "recovery-key", h, pageBytes(response.RecoveryWrap))
	if !valid || !slices.Contains(chain, grant.Head) {
		return "keys-unreadable"
	}
	adk := pageBytes(grant.Key)
	defer clear(adk)
	id, valid := loginOpenRing(h, pageBytes(response.Keyring), adk)
	clear(id)
	if !valid {
		return "keys-unreadable"
	}
	listed := false
	for _, member := range h.Devices {
		if member.ID == device {
			if member.Revoked != nil {
				return "revoked"
			}
			listed = true
		}
	}
	if !o.recoveryCurrent() {
		return "unreachable"
	}
	var status struct {
		State, Incarnation    string
		Head                  loginPin
		Generation            uint32
		Revocations           []string
		Enrolled, HasRecovery *bool
	}
	code := o.call(o.row.Token, "GET", "/v1/keys", nil, &status)
	if code == 401 {
		return "unauthorized"
	}
	pin := loginPin{h.Seq, head.Digest}
	if code != 200 || status.State != "ready" || status.Head != pin || status.Generation != h.Generation ||
		status.Incarnation != h.Incarnation || status.Revocations == nil || len(status.Revocations) != 0 ||
		status.Enrolled == nil || *status.Enrolled != listed || status.HasRecovery == nil || !*status.HasRecovery {
		return "not-ready"
	}
	keys := loginKeys{Device: device, Spaces: map[string]loginSpace{}}
	saved, exists := o.keys.Accounts[account]
	if exists {
		if json.Unmarshal(saved, &keys) != nil || keys.Device != device || keys.Spaces == nil {
			return "keys-unreadable"
		}
		if _, _, valid := keys.open(); !valid {
			return "keys-unreadable"
		}
		if prior, ok := keys.Spaces[space]; ok {
			if prior.Incarnation != h.Incarnation || prior.Pin.Seq == 0 || prior.Pin.Seq > h.Seq ||
				chain[prior.Pin.Seq-1] != prior.Pin.Digest || !listed {
				return "fork-detected"
			}
		}
		if string(keys.Pending) != "null" {
			var pending loginSetup
			if json.Unmarshal(keys.Pending, &pending) != nil || pending.Type != "restore" || pending.Keyspace != space ||
				pending.Incarnation != h.Incarnation || pending.Head.Seq == 0 ||
				(listed && (pending.Head.Seq > h.Seq || chain[pending.Head.Seq-1] != pending.Head.Digest)) {
				return "not-ready"
			}
		}
	} else {
		if listed {
			return "keys-unreadable"
		}
		keys.Enc, keys.Sign, valid = loginGenerate()
		if !valid {
			return "keys-unreadable"
		}
	}
	var signed map[string]string
	if listed {
		member := head.Devices[device]
		if page64(member.Enc) != keys.Enc.Public || page64(member.Sign) != keys.Sign.Public {
			return "keys-unreadable"
		}
	} else {
		next := h
		next.Seq++
		next.Prev = &head.Digest
		next.At = uint64(parityNow().UnixMilli())
		next.Signer.Type, next.Signer.ID = "recovery", ""
		next.Devices = append(slices.Clone(h.Devices), pageMember{device, "server", keys.Enc.Public, keys.Sign.Public, next.Seq, nil})
		data := pageJSON(next)
		if len(data) > 65535 || !next.valid(account, h.Incarnation) || !next.follows(&h, head.Digest) {
			return "not-ready"
		}
		sig := loginSignature(sign, pageAAD(loginLabel+"head", string(data)))
		if !next.signedBy(&h, data, sig) {
			return "keys-unreadable"
		}
		pin = loginPin{next.Seq, page64(pageHash(data))}
		signed = map[string]string{"bytes": page64(data), "signature": page64(sig)}
	}
	grant.Head = pin.Digest
	wrap := grant.seal("device-key", pageBytes(keys.Enc.Public))
	if wrap == "" || !o.recoveryCurrent() {
		return "not-ready"
	}
	if o.session != nil || o.revoke != nil {
		o.lock()
		o.state = 0
		if code := o.heartbeat(parityNow().UnixMilli()); code != 200 {
			if code == 401 {
				return "unauthorized"
			}
			return "unreachable"
		}
	}
	if !listed {
		// Record the exact proposal before publication. A lost response can
		// only become usable after unlock verifies the committed chain.
		keys.Pending = pageJSON(map[string]any{"type": "restore", "keyspace": space, "incarnation": h.Incarnation,
			"generation": h.Generation, "head": pin, "selfWrap": wrap})
		o.keys.Accounts[account] = pageJSON(keys)
		if !o.files.save(loginKeyFile, o.keys) {
			if exists {
				o.keys.Accounts[account] = saved
			} else {
				delete(o.keys.Accounts, account)
			}
			return "unreachable"
		}
		if !o.recoveryCurrent() {
			return "not-ready"
		}
		var answer struct {
			OK   bool
			Head loginPin
		}
		code := o.call(o.row.Token, "POST", "/v1/keys/devices/self", pageJSON(map[string]any{
			"prevHead": head.Digest, "head": signed, "wrap": wrap,
		}), &answer)
		if code == 401 {
			return "unauthorized"
		}
		if code != 200 || !answer.OK || answer.Head != pin {
			return "unreachable"
		}
	}
	keys.Pending = nil
	keys.Spaces[space] = loginSpace{h.Incarnation, h.Generation, wrap, pin}
	if !o.recoveryCurrent() || !o.saveDeviceKeys(keys) {
		return "not-ready"
	}
	o.draft = nil
	return ""
}

func (o *loginOwner) restore(text string) string {
	if text == "" || utf8.RuneCountInString(text) > 128 {
		return "invalid-input"
	}
	secret := loginParseKit(text)
	defer clear(secret)
	if secret == nil {
		return "bad-kit"
	}
	if o.index < 0 {
		return "not-ready"
	}
	if !o.recoveryCurrent() {
		o.lock()
		o.state = 0
		code := o.heartbeat(parityNow().UnixMilli())
		if code == 401 {
			return "unauthorized"
		}
		if code != 200 {
			return "unreachable"
		}
	}
	return o.restoreFromKit(secret)
}
