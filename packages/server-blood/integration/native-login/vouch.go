package main

import (
	"encoding/base32"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"time"
)

const claimDomain = "openchamber-enrolment-claim-v1"

// The approver a new device pinned when it was asked to compare codes.
type enrolChallenge struct {
	Nonce  string `json:"nonce"`
	Device string `json:"deviceId"`
	Sign   string `json:"approverSignPub"`
}

type enrolInvite struct {
	code    string
	expires int64
	tried   map[string]bool
}

// What a paired machine says about its own request. Field order is signed.
type enrolClaim struct {
	Account string `json:"accountId"`
	ID      string `json:"enrolmentId"`
	Device  string `json:"deviceId"`
	Enc     string `json:"encPub"`
	Sign    string `json:"signPub"`
	Code    string `json:"code"`
}

func enrolNewCode() string {
	return base32.NewEncoding(enrolAlphabet).EncodeToString(pageRandom(8))[:12]
}

func enrolShown(code string) string { return code[:4] + "-" + code[4:8] + "-" + code[8:] }

// Account-core links.ts writes a, c and then e.
func enrolLink(kind, account, code, id string) string {
	link := "openchamber://" + kind + "?a=" + url.QueryEscape(account) + "&c=" + url.QueryEscape(code)
	if id != "" {
		link += "&e=" + url.QueryEscape(id)
	}
	return link
}

func enrolMatch(id, enc, sign, approver, nonce, secret string) string {
	if !pagePoints(enc, sign) || len(pageBytes(approver)) != 65 || len(pageBytes(nonce)) != 32 || len(pageBytes(secret)) != 32 {
		return ""
	}
	sum := pageHash(pageAAD(loginLabel+"enrol match", id, string(pageBytes(enc)), string(pageBytes(sign)),
		string(pageBytes(approver)), string(pageBytes(nonce)), string(pageBytes(secret))))
	return fmt.Sprintf("%06d", binary.BigEndian.Uint32(sum)%1000000)
}

func (p enrolPending) match(keys loginKeys) string {
	if p.Challenge == nil || p.Secret == "" {
		return ""
	}
	return enrolMatch(p.ID, keys.Enc.Public, keys.Sign.Public, p.Challenge.Sign, p.Challenge.Nonce, p.Secret)
}

// Pin the approver from the verified chain before revealing the secret. The
// first challenge stays: a later one cannot replace what the person compares.
func (o *loginOwner) answerChallenge(keys loginKeys, p *enrolPending, asked *enrolChallenge, revealed bool) bool {
	if asked == nil || p.Secret == "" {
		return true
	}
	if p.Challenge == nil {
		s, ok := o.enrolState()
		if !ok || len(pageBytes(asked.Nonce)) != 32 {
			return ok
		}
		h, _, ok := o.enrolHead(s, "")
		if !ok {
			return false
		}
		for _, m := range h.Devices {
			if m.ID == asked.Device && m.Revoked == nil {
				p.Challenge = &enrolChallenge{asked.Nonce, m.ID, m.Sign}
			}
		}
		if p.Challenge == nil {
			return true
		}
		if !o.storeEnrol(keys, p) {
			return false
		}
	}
	if revealed || asked.Nonce != p.Challenge.Nonce {
		return true
	}
	// 409: another attempt already revealed it, or the request has ended.
	status := o.call(o.row.Token, "POST", enrolPath+"/"+p.ID+"/reveal", pageJSON(enrolMap{"secret": p.Secret}), nil)
	return status == 200 || status == 409
}

// A sealed grant is good only from the device whose code the person compared.
func (p enrolPending) openSealed(keys loginKeys, h pageSignedHead, digest string, wrap []byte) (loginGrant, bool) {
	if p.Challenge == nil || !p.Confirmed || h.Signer.Type != "device" || h.Signer.ID != p.Challenge.Device {
		return loginGrant{}, false
	}
	known := slices.ContainsFunc(h.Devices, func(m pageMember) bool {
		return m.ID == h.Signer.ID && m.Added < h.Seq && m.Sign == p.Challenge.Sign
	})
	enc, _, ok := keys.open()
	if !known || !ok {
		return loginGrant{}, false
	}
	g, ok := loginOpenGrant(enc, "device-key", h, wrap)
	return g, ok && g.Head == digest
}

func (o *loginOwner) confirmEnrol() int {
	keys, p, ok := o.pendingEnrol()
	if !ok || p.Challenge == nil {
		return 409
	}
	p.Confirmed = true
	if !o.storeEnrol(keys, &p) {
		return 503
	}
	return 200
}

func (o *loginOwner) invite() (int, enrolMap) {
	if o.live() == nil || !o.enrolCurrent() {
		return 409, nil
	}
	o.invitation = &enrolInvite{enrolNewCode(), parityNow().Add(10 * time.Minute).UnixMilli(), map[string]bool{}}
	o.joined = nil
	return 200, enrolMap{"code": o.invitation.code, "expiresAt": o.invitation.expires}
}

// The code proves which request the invitation was given to. A request that
// it does not open is left alone, without spending one of its attempts.
func (o *loginOwner) admitInvited() (int, enrolMap) {
	i := o.invitation
	if i == nil || i.expires <= parityNow().UnixMilli() {
		o.invitation = nil
		return 200, enrolMap{"approved": false, "open": false}
	}
	s, ok := o.enrolState()
	if !ok || !*s.Enrolled {
		return 409, nil
	}
	for _, r := range s.PendingEnrolments {
		if i.tried[r.ID] || !pageDeviceID.MatchString(r.ID) {
			continue
		}
		status, result := o.admitEnrol(r.ID, i.code, enrolQuiet, nil)
		if status != 200 && status != 410 {
			return status, nil
		}
		i.tried[r.ID] = true
		if status == 200 && result["approved"] == true {
			o.invitation = nil
			o.joined = enrolMap{"deviceId": r.DeviceID, "at": parityNow().UnixMilli()}
			return 200, enrolMap{"approved": true, "open": false}
		}
	}
	return 200, enrolMap{"approved": false, "open": true}
}

func claimStatement(from, to, account, nonce string, body json.RawMessage) string {
	return string(moveJSON([]string{claimDomain, from, to, account + ":" + nonce, moveDigest(body)}))
}

// The machine describes its own request and signs that for one hub and nonce.
func (o *loginOwner) claimEnrol(hub, nonce string) (int, enrolMap) {
	keys, p, ok := o.pendingEnrol()
	if !ok || hub == "" || p.Expires <= parityNow().UnixMilli() {
		return 404, nil
	}
	dir := o.files.directory()
	if dir == nil {
		return 503, nil
	}
	defer dir.Close()
	signer, err := relaySigningKey(int(dir.Fd()), relayFrame{Op: "sign"})
	if err != nil {
		return 503, nil
	}
	body := moveJSON(enrolClaim{o.row.Account, p.ID, keys.Device, keys.Enc.Public, keys.Sign.Public, enrolShown(p.Code)})
	raw, err := relaySignature(signer, claimStatement(relayIdentity(signer), hub, o.row.Account, nonce, body))
	var sig struct{ Sig string }
	if err != nil || json.Unmarshal(raw, &sig) != nil {
		return 503, nil
	}
	return 200, enrolMap{"body": body, "key": pushJWK(signer), "signature": sig.Sig}
}

// Open what a machine answered. from is the server ID the hub pinned for it.
func claimOpen(from, to, account, nonce string, wire json.RawMessage) (enrolClaim, bool) {
	var frame struct {
		Body      json.RawMessage
		Key       map[string]string
		Signature string
	}
	var claim enrolClaim
	if from == "" || to == "" || !loginUnique(wire) || json.Unmarshal(wire, &frame) != nil || len(frame.Key) != 4 ||
		frame.Key["kty"] != "EC" || frame.Key["crv"] != "P-256" ||
		!projectSigned(from, frame.Key, claimStatement(from, to, account, nonce, frame.Body), frame.Signature) ||
		json.Unmarshal(frame.Body, &claim) != nil {
		return claim, false
	}
	return claim, claim.Account == account && pageDeviceID.MatchString(claim.ID) && pageDeviceID.MatchString(claim.Device) &&
		pagePoints(claim.Enc, claim.Sign) && enrolCode(claim.Code) != ""
}

// Approve only the request with exactly the keys the machine signed for.
func (o *loginOwner) vouchEnrol(from, to, nonce string, wire json.RawMessage) (int, enrolMap) {
	claim, ok := claimOpen(from, to, o.row.Account, nonce, wire)
	if !ok {
		return 404, nil
	}
	status, result := o.admitEnrol(claim.ID, enrolCode(claim.Code), enrolQuiet, &claim)
	if status == 200 && result["approved"] == true {
		o.joined = enrolMap{"deviceId": claim.Device, "at": parityNow().UnixMilli()}
	}
	if result == nil {
		result = enrolMap{}
	}
	result["id"] = claim.ID
	return status, result
}

// Read by a background loop once a second. It never touches files or network.
func (o *loginOwner) enrolWaiting() enrolMap {
	ids := []string{}
	if o.session != nil && o.session.ctx.Err() == nil {
		for _, r := range o.enrolRequests {
			ids = append(ids, r["id"].(string))
		}
	}
	return enrolMap{"seen": o.enrolSeen, "ids": ids, "invited": o.invitation != nil, "account": o.row.Account}
}
