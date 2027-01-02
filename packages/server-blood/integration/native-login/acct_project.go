package main

import (
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
)

// Other parts of this server read the signed-in owner from loginHost: the
// browser sign-in, paired machines, notices, connect grants and addressed
// pages. This runtime owns the files, so it hands them a finished copy after
// every change and ends the copy before. They never write it back.
type acctProjected struct {
	key     string
	at      time.Time
	live    *atomic.Bool
	session *loginSession
	close   func()
}

func (s *acctProjected) retire() {
	if s == nil {
		return
	}
	s.live.Store(false)
	if s.close != nil {
		s.close()
	}
	if s.session != nil {
		s.session.Lock()
	}
}

// Its window is fixed when it is made, so a day-old copy is made again.
const acctProjectedFor = time.Hour

func (r *acctRuntime) project() {
	var row *acctRow
	var e *acctEntry
	lease := r.lease()
	if !r.blocked && r.api != "" && !r.stopped {
		if row = r.owner(); row != nil {
			if e = r.entry(row.Account); e != nil && (!e.holds() || lease == nil || lease.instance == nil) {
				e = nil
			}
		}
	}
	key := "none"
	if row != nil {
		facts := []any{row.Account, row.Token, row.Machine.Instance, row.Machine.Epoch, row.Machine.Push, lease != nil, ""}
		if e != nil {
			facts[6] = e.unlocked.head.digest
		}
		key = string(acctJSON(facts))
	}
	if r.shown != nil && r.shown.key == key && time.Since(r.shown.at) < acctProjectedFor {
		return
	}
	old := r.shown
	next := &acctProjected{key: key, at: parityNow(), live: &atomic.Bool{}}
	next.live.Store(true)
	var o *loginOwner
	if row != nil {
		if stat, err := os.Lstat(r.dir); err == nil {
			st, _ := stat.Sys().(*syscall.Stat_t)
			o = loginLoad(loginWire{Path: r.dir, Dev: uint64(st.Dev), Inode: st.Ino, API: r.api, Relay: r.relay, Proxy: currentLoginProxy()})
		}
	}
	if o != nil {
		o.files.live = next.live
		if o.index < 0 || o.row.Token != row.Token {
			o = nil
		}
	}
	if o != nil && e != nil {
		o.session = r.session(o, e, lease)
		next.session = o.session
	}
	loginMu.Lock()
	loginHost = o
	if o == nil {
		browserPublish(nil, "stop")
	} else {
		browserPublish(o, "project")
	}
	loginMu.Unlock()
	old.retire()
	if s := next.session; s != nil {
		if info, err := os.Lstat(r.dir); err == nil {
			a := &activation{loginSession: s, binding: s.b, config: r.dir, info: info}
			if revoke, ok := activateLease(&localPagesActive, localPagesSource{a, a, a}); ok {
				next.close = revoke
			}
		}
	}
	r.shown = next
}

func (r *acctRuntime) session(o *loginOwner, e *acctEntry, lease *acctLease) *loginSession {
	keys, h := e.deviceKeys(false), e.unlocked.head
	state := e.state()
	if keys == nil || state == nil {
		return nil
	}
	s := &loginSession{head: h.pageSignedHead, enc: keys.enc, sign: keys.sign, id: slices.Clone(e.unlocked.ring.id), adk: slices.Clone(e.unlocked.ring.key()),
		directory: h.Devices, space: state.Spaces[e.space], profile: r.dir, token: e.token, devices: slices.Clone(lease.live), snapshot: o.files,
		members: map[string]struct{ Enc, Sign []byte }{}}
	for _, key := range e.unlocked.ring.keys[:len(e.unlocked.ring.keys)-1] {
		s.previous = append(s.previous, slices.Clone(key))
	}
	for _, d := range h.Devices {
		if d.Revoked == nil {
			s.members[d.ID] = struct{ Enc, Sign []byte }{pageBytes(d.Enc), pageBytes(d.Sign)}
		}
	}
	root := r.roots[e.account].root
	if root == "" {
		root = h.digest
	}
	s.b = accountBinding{API: r.api, Relay: r.relay, Account: e.account, Device: e.device, Machine: *lease.instance,
		Credential: page64(pageRandom(24)), Generation: page64(pageRandom(24)), Incarnation: h.Incarnation, Keyspace: e.space,
		Root: root, Digest: h.digest, Dev: o.files.dev, Inode: o.files.ino, Epoch: uint64(lease.epoch)}
	var profile struct{ FirstName, LastName, Email string }
	json.Unmarshal(o.row.Profile, &profile)
	if s.b.Name = strings.TrimSpace(profile.FirstName + " " + profile.LastName); s.b.Name == "" {
		s.b.Name = profile.Email
	}
	s.arm(int64(lease.until - acctLeaseMS))
	return s
}

// What the setup of another machine asks: enrolment-claim.ts and provision.ts.
func (r *acctRuntime) inner(c acctCall) any {
	var q struct {
		Account, From, To, Nonce string
		NS, ID, Attachment       string
		Turn                     int
		Wire                     json.RawMessage
	}
	json.Unmarshal([]byte(c.Body), &q)
	switch c.Path {
	case "answer":
		r.answered([]byte(c.Body))
	case "edited":
		r.syncChanged(q.NS, true)
	case "writes-given":
		if done := r.turns[q.Turn]; done != nil {
			close(done)
			delete(r.turns, q.Turn)
		}
	case "open-draft":
		return r.openDraft(q.ID, q.Attachment)
	case "waiting":
		type waiting struct {
			Account string   `json:"account"`
			IDs     []string `json:"ids"`
		}
		out := []waiting{}
		for _, e := range r.refreshKeys() {
			if e.Keys != "ready" || len(e.Pending) == 0 {
				continue
			}
			ids := []string{}
			for _, p := range e.Pending {
				ids = append(ids, p.ID)
			}
			out = append(out, waiting{e.Account, ids})
		}
		return out
	case "invite":
		if e := r.entry(q.Account); e == nil || !e.holds() {
			return nil
		}
		r.openInvitation(q.Account)
		if e := r.entry(q.Account); e != nil && e.invitation != nil {
			return enrolShown(e.invitation.code)
		}
	case "claim":
		claim := r.enrolmentClaim(q.Account)
		if claim == nil {
			return nil
		}
		dir := r.openDir()
		if dir == nil {
			return nil
		}
		defer dir.Close()
		signer := acctMust(relaySigningKey(int(dir.Fd()), relayFrame{Op: "host-prepare"}))
		body := moveJSON(enrolClaim{q.Account, claim.ID, claim.Device, claim.Enc, claim.Sign, claim.Code})
		raw := acctMust(relaySignature(signer, claimStatement(relayIdentity(signer), q.To, q.Account, q.Nonce, body)))
		var sig struct{ Sig string }
		if json.Unmarshal(raw, &sig) != nil {
			panic(errors.New("The claim could not be signed"))
		}
		return map[string]any{"body": json.RawMessage(body), "key": pushJWK(signer), "signature": sig.Sig}
	case "vouch":
		claim, ok := claimOpen(q.From, q.To, q.Account, q.Nonce, q.Wire)
		if !ok {
			return nil
		}
		done := true
		if f := acctTry(func() {
			r.approveVouched(q.Account, acctClaim{claim.ID, claim.Device, claim.Enc, claim.Sign, claim.Code})
		}); f != nil {
			acctWarn("machine-work", "could not add a machine to the account: "+f.msg)
			code, _ := f.ceremony()
			done = f.code == "claim-mismatch" || f.code == "enrolment-ended" || code == "enrolment-ended"
		}
		return map[string]any{"id": claim.ID, "settled": done}
	}
	return nil
}
