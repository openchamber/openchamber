package main

import (
	"slices"
	"time"
)

// The keys of every signed-in account: account-core keys/runtime.ts.
type acctEntry struct {
	r                      *acctRuntime
	account, token, device string
	space                  string

	keys       string
	unlocked   *acctUnlocked
	server     *acctServer
	named      []acctNamed
	draft      *acctDraft
	enrolment  *acctShown
	ended      *string
	invitation *acctInvitation
	challenges map[string]acctPinned
	choices    map[string][]string
	joined     *acctJoined
	err        *string
	queue      <-chan struct{}
	poll       *time.Timer
	dropped    bool
}
type acctDraft struct {
	kind, kit string
	publish   func() *acctUnlocked
	recovery  *acctRecovery
	at        float64
}
type acctInvitation struct {
	code    string
	expires float64
	tried   map[string]bool
}
type acctJoined struct {
	Device string  `json:"deviceId"`
	At     float64 `json:"at"`
}
type acctRoot struct{ inc, root, code string }

type acctMember struct {
	ID      string `json:"id"`
	Kind    string `json:"kind"`
	Enc     string `json:"encPub"`
	Sign    string `json:"signPub"`
	Revoked bool   `json:"revoked"`
}
type acctMembers struct {
	Device, Keyspace, Incarnation, Digest string
	Seq                                   uint64
	Devices                               []acctMember
}

type acctPublicEnrolment struct {
	Code      string  `json:"code"`
	Expires   float64 `json:"expiresAt"`
	Check     string  `json:"check"`
	Match     *string `json:"match"`
	Confirmed bool    `json:"matchConfirmed"`
	Link      string  `json:"link"`
}
type acctPublicInvitation struct {
	Link    string  `json:"link"`
	Expires float64 `json:"expiresAt"`
}
type acctPublicMatch struct {
	State   string   `json:"state"`
	Choices []string `json:"choices,omitempty"`
}
type acctPublicPending struct {
	ID      string           `json:"id"`
	Device  string           `json:"deviceId"`
	Created float64          `json:"createdAt"`
	Match   *acctPublicMatch `json:"match"`
	Name    *string          `json:"deviceName"`
	Kind    *string          `json:"kind"`
}
type acctPublicDevice struct {
	ID      string  `json:"id"`
	Name    *string `json:"name"`
	Kind    string  `json:"kind"`
	Current bool    `json:"current"`
}
type acctPublicKeys struct {
	Account     string                `json:"accountId"`
	Keys        string                `json:"keys"`
	Syncs       bool                  `json:"syncs"`
	Draft       *string               `json:"draft"`
	Enrolment   *acctPublicEnrolment  `json:"enrolment"`
	Invitation  *acctPublicInvitation `json:"invitation"`
	Joined      *acctJoined           `json:"joined"`
	Ended       *string               `json:"enrolmentEnded"`
	Pending     []acctPublicPending   `json:"pendingEnrolments"`
	Devices     []acctPublicDevice    `json:"devices"`
	Generation  uint32                `json:"generation"`
	Revocations int                   `json:"waitingRevocations"`
	Safety      *string               `json:"safetyCode"`
	Root        *string               `json:"safetyRoot"`
	Error       *string               `json:"error"`
}

const (
	acctDraftKeep      = float64(30 * 60_000)
	acctInvitationKeep = float64(10 * 60_000)
	acctEnrolmentPoll  = 3 * time.Second
)

func (r *acctRuntime) entry(account string) *acctEntry {
	for _, e := range r.entries {
		if e.account == account {
			return e
		}
	}
	return nil
}

func (e *acctEntry) holds() bool {
	return e.unlocked != nil && (e.keys == "ready" || e.keys == "rotating")
}

func (r *acctRuntime) syncAccount() string {
	if rows := r.rows(); len(rows) > 0 {
		return rows[0].Account
	}
	return ""
}

func (e *acctEntry) nameOf(device string) *acctNamed {
	for i := range e.named {
		if e.named[i].ID == device {
			return &e.named[i]
		}
	}
	return nil
}

func (e *acctEntry) public(syncing string) acctPublicKeys {
	out := acctPublicKeys{Account: e.account, Keys: e.keys, Syncs: e.account == syncing, Joined: e.joined, Ended: e.ended,
		Pending: []acctPublicPending{}, Devices: []acctPublicDevice{}, Error: e.err}
	if e.draft != nil {
		out.Draft = &e.draft.kind
	}
	if p := e.enrolment; p != nil && e.keys == "waiting-approval" {
		out.Enrolment = &acctPublicEnrolment{p.Code, p.Expires, p.Check, p.match, p.confirmed, enrolLink("add-device", e.account, enrolCode(p.Code), p.ID)}
	}
	if i := e.invitation; i != nil && e.unlocked != nil {
		out.Invitation = &acctPublicInvitation{enrolLink("join-account", e.account, i.code, ""), i.expires}
	}
	if e.unlocked != nil {
		out.Generation = e.unlocked.ring.generation()
		if root, found := e.r.roots[e.account]; found && root.inc == e.unlocked.inc {
			out.Safety, out.Root = &root.code, &root.root
		}
	} else if e.server != nil {
		out.Generation = e.server.Generation
	}
	if e.server == nil {
		return out
	}
	out.Revocations = len(e.server.Revocations)
	if e.keys == "ready" || e.keys == "rotating" {
		for _, p := range e.server.Pending {
			row := acctPublicPending{ID: p.ID, Device: p.Device, Created: p.Created * 1000, Match: e.match(p)}
			if d := e.nameOf(p.Device); d != nil {
				row.Name, row.Kind = d.Name, &d.Kind
			}
			out.Pending = append(out.Pending, row)
		}
	}
	for _, d := range e.server.Devices {
		row := acctPublicDevice{d.ID, d.Name, d.Kind, d.ID == e.device}
		if known := e.nameOf(d.ID); known != nil {
			row.Kind = known.Kind
			if row.Name == nil {
				row.Name = known.Name
			}
		}
		out.Devices = append(out.Devices, row)
	}
	return out
}

func (r *acctRuntime) snapshot() []acctPublicKeys {
	out, syncing := []acctPublicKeys{}, r.syncAccount()
	for _, e := range r.entries {
		out = append(out, e.public(syncing))
	}
	return out
}

func (r *acctRuntime) announceKeys() {
	if r.stopped {
		return
	}
	r.emit("openchamber:account-keys.changed", map[string]any{"accounts": r.snapshot()})
	r.observe()
	r.project()
}

// live-members.ts: who may use this machine, once per verified head.
func (r *acctRuntime) observe() {
	for _, e := range r.entries {
		if !e.holds() {
			delete(r.heads, e.account)
			continue
		}
		head := e.unlocked.head
		if r.heads[e.account] == head.digest {
			continue
		}
		r.heads[e.account] = head.digest
		live := []string{}
		for _, d := range head.Devices {
			if d.Revoked == nil {
				live = append(live, d.ID)
			}
		}
		r.membersChanged(e.account, head.pin(), live)
	}
}

func (r *acctRuntime) members(account string) *acctMembers {
	e := r.entry(account)
	if e == nil || !e.holds() {
		return nil
	}
	h := e.unlocked.head
	out := &acctMembers{Device: e.device, Keyspace: e.space, Incarnation: e.unlocked.inc, Digest: h.digest, Seq: h.Seq}
	for _, d := range h.Devices {
		out.Devices = append(out.Devices, acctMember{d.ID, d.Kind, d.Enc, d.Sign, d.Revoked != nil})
	}
	return out
}

func (m *acctMembers) verifies(device, sig, purpose string, fields ...string) bool {
	raw := pageBytes(sig)
	for _, d := range m.Devices {
		if d.ID == device {
			return !d.Revoked && len(raw) == 64 && machineVerify(pageBytes(d.Sign), raw,
				pageHash(pageAAD(append([]string{loginLabel + purpose, m.Keyspace, m.Incarnation}, fields...)...)))
		}
	}
	return false
}

func (r *acctRuntime) sign(account string, message []byte) []byte {
	e := r.entry(account)
	if e == nil || !e.holds() {
		return nil
	}
	keys := e.deviceKeys(false)
	if keys == nil {
		return nil
	}
	return loginSignature(keys.sign, message)
}

// The first head names the account for good. Its code is compared by people.
func (e *acctEntry) identity() {
	u := e.unlocked
	if u == nil || !e.holds() {
		return
	}
	if root, found := e.r.roots[e.account]; found && root.inc == u.inc {
		return
	}
	root := e.firstDigest(u.head)
	e.r.roots[e.account] = acctRoot{u.inc, root, acctSafetyCode(root)}
	e.r.announceKeys()
}

// The storage the keys open, or empty when they open none.
func (e *acctEntry) opens() string {
	if !e.holds() {
		return ""
	}
	return e.unlocked.inc
}

func (e *acctEntry) notify(before string) {
	after := e.opens()
	if after != "" {
		e.r.spawn("account-keys", func() { acctTry(e.identity) })
	}
	if before != after {
		e.r.keysChanged(e.account, after)
	}
}

func (e *acctEntry) serialize(task func()) {
	before, done := e.queue, make(chan struct{})
	e.queue = done
	defer close(done)
	e.r.wait(before)
	if e.dropped {
		acctRefuse("unknown_account", 404, "This account left this machine")
	}
	task()
}

func (e *acctEntry) classify(f *acctFail) {
	msg := f.msg
	switch {
	case f.kind == failUnreadable:
		e.keys, e.err = "keys-unreadable", &msg
		return
	case f.kind == failAPI && (f.code == "offline" || f.code == "rate_limited" || f.status >= 500):
		e.keys = "offline"
		return
	case f.kind == failAPI && f.status == 401:
		e.keys = "revoked"
		e.r.spawn("openchamber-account", func() { e.r.refreshAccounts() })
		return
	case f.kind == failCore && f.code == "unsupported-format":
		e.keys, e.err = f.code, &msg
		return
	}
	if code, _ := f.ceremony(); code == "revoked" || code == "fork-detected" || code == "keys-unreadable" || code == "incarnation-changed" {
		e.keys = code
	}
	e.err = &msg
}

func (e *acctEntry) schedulePoll() {
	if e.poll != nil || e.r.stopped {
		return
	}
	e.poll = e.r.after(acctEnrolmentPoll, "account-keys", func() {
		e.poll = nil
		if e.r.entry(e.account) == e {
			e.r.reconcile(false)
			if e.r.entry(e.account) == e {
				e.refresh()
			}
		}
	})
}

func (e *acctEntry) match(p acctEnrolment) *acctPublicMatch {
	if p.Challenge == nil {
		return nil
	}
	if p.Challenge.Device != e.device {
		return &acctPublicMatch{State: "elsewhere"}
	}
	if _, found := e.challenges[p.ID]; !found {
		return &acctPublicMatch{State: "lost"}
	}
	if choices, found := e.choices[p.ID]; found {
		return &acctPublicMatch{"choose", choices}
	}
	return &acctPublicMatch{State: "waiting"}
}

func (e *acctEntry) prepareMatches() {
	pending := []acctEnrolment{}
	if e.server != nil {
		pending = e.server.Pending
	}
	for id := range e.challenges {
		if !slices.ContainsFunc(pending, func(p acctEnrolment) bool { return p.ID == id }) {
			delete(e.challenges, id)
			delete(e.choices, id)
		}
	}
	waiting := false
	for _, p := range pending {
		pinned, found := e.challenges[p.ID]
		if _, chosen := e.choices[p.ID]; !found || chosen {
			continue
		}
		if p.Enc != pinned.Enc || p.Sign != pinned.Sign || p.Commit != pinned.Commit {
			delete(e.challenges, p.ID)
			continue
		}
		code := e.matchFor(pinned, p.Reveal)
		if code == "" {
			waiting = true
			continue
		}
		e.choices[p.ID] = acctChoices(code)
	}
	if waiting {
		e.schedulePoll()
	}
}

func (e *acctEntry) tryInvitation() {
	i := e.invitation
	if i == nil {
		return
	}
	if i.expires <= acctNow() {
		e.invitation = nil
		return
	}
	u := e.unlocked
	if u == nil || e.server == nil {
		return
	}
	for _, p := range e.server.Pending {
		if i.tried[p.ID] {
			continue
		}
		i.tried[p.ID] = true
		joined := false
		if f := acctTry(func() {
			known := e.named
			e.fetchDevices()
			kind := e.kindOf(p.Device)
			e.named = known
			v := e.approveEnrolment(u, p, i.code, kind, false, func() bool { return e.invitation == i && i.expires > acctNow() })
			if !v.ok {
				return
			}
			e.unlocked, e.invitation, e.joined = v.unlocked, nil, &acctJoined{p.Device, acctNow()}
			e.server = e.fetchStatus()
			e.fetchDevices()
			joined = true
		}); f != nil {
			delete(i.tried, p.ID)
			acctWarn("account-keys", "could not add a device through the invitation: "+f.msg)
		}
		if joined {
			return
		}
	}
	e.schedulePoll()
}

func (e *acctEntry) rotateIfWaiting() {
	for attempt := 0; attempt < 3; attempt++ {
		if e.unlocked == nil || e.server == nil || len(e.server.Revocations) == 0 || !e.server.Enrolled {
			return
		}
		e.keys = "rotating"
		e.r.announceKeys()
		f := acctTry(func() {
			e.unlocked = e.rotate(e.unlocked, e.server.Revocations, nil)
			e.server = e.fetchStatus()
			e.keys = "ready"
		})
		if f == nil {
			return
		}
		retry := f.kind == failAPI && (f.code == "head_changed" || f.code == "version_conflict" || f.code == "invalid_head")
		if !retry || attempt == 2 {
			panic(f)
		}
		e.server = e.fetchStatus()
		e.unlocked = e.unlock()
	}
}

func (e *acctEntry) record() (loginSpace, bool) {
	if state := e.state(); state != nil {
		record, found := state.Spaces[e.space]
		return record, found
	}
	return loginSpace{}, false
}

func (e *acctEntry) refreshOnce() {
	before := e.opens()
	e.err = nil
	if f := acctTry(e.look); f != nil {
		ready := e.keys == "ready"
		e.classify(f)
		if e.keys == "checking" {
			e.keys = "offline"
		}
		if e.keys != "offline" {
			e.unlocked = nil
			if ready && e.keys == "ready" {
				e.keys = "keys-unreadable"
			}
			acctWarn("account-keys", e.keys+": "+f.msg)
		}
	}
	e.notify(before)
	e.r.announceKeys()
}

func (e *acctEntry) look() {
	e.server = e.fetchStatus()
	var pending *acctCeremony
	if state := e.state(); state != nil {
		pending = state.Pending
	}
	if pending != nil && pending.Type != "enrol" {
		e.settlePublished(pending)
	}
	record, found := e.record()
	server := e.server
	switch {
	case server.State == "none":
		e.unlocked = nil
		e.keys = "needs-setup"
		if found {
			e.keys = "incarnation-changed"
		}
	case found && record.Incarnation != server.Inc:
		e.unlocked = nil
		e.keys = "incarnation-changed"
	case found:
		e.follow()
		e.keys = "ready"
		if len(server.Revocations) > 0 || len(server.Pending) > 0 {
			e.fetchDevices()
		}
		e.rotateIfWaiting()
		e.tryInvitation()
		e.prepareMatches()
	case pending != nil && pending.Type == "enrol":
		switch progress := e.checkEnrolment(pending); progress.state {
		case "waiting":
			e.keys, e.enrolment = "waiting-approval", progress.shown
			e.schedulePoll()
		case "done":
			e.unlocked, e.enrolment, e.ended = progress.unlocked, nil, nil
			e.server = e.fetchStatus()
			e.keys = "ready"
		default:
			e.enrolment, e.ended, e.keys = nil, &progress.ended, "needs-enrolment"
		}
	default:
		e.unlocked = nil
		e.keys = "needs-enrolment"
		if server.Enrolled {
			e.keys = "keys-unreadable"
		}
	}
	if e.keys != "ready" {
		e.fetchDevices()
	}
}

// The newest head, unless it is the one that is open.
func (e *acctEntry) follow() {
	if e.unlocked == nil || e.server.Head == nil || e.unlocked.head.digest != e.server.Head.Digest {
		e.unlocked = e.unlock()
	}
}

func (e *acctEntry) refresh() { e.serialize(e.refreshOnce) }

func (r *acctRuntime) refreshKeys() []acctPublicKeys {
	r.reconcile(false)
	all := []<-chan struct{}{}
	for _, e := range r.entries {
		all = append(all, r.refreshSoon(e))
	}
	for _, done := range all {
		r.wait(done)
	}
	return r.snapshot()
}

func (r *acctRuntime) refreshSoon(e *acctEntry) <-chan struct{} {
	done := make(chan struct{})
	r.spawn("account-keys", func() {
		defer close(done)
		acctTry(e.refresh)
	})
	return done
}

func (r *acctRuntime) dropEntry(e *acctEntry) {
	e.dropped = true
	if e.poll != nil {
		e.poll.Stop()
	}
	r.entries = slices.DeleteFunc(r.entries, func(item *acctEntry) bool { return item == e })
	r.closeChannel(e.token)
	r.keysChanged(e.account, "")
}

func (r *acctRuntime) reconcile(quiet bool) {
	if r.stopped {
		return
	}
	rows := r.rows()
	for _, e := range slices.Clone(r.entries) {
		if !slices.ContainsFunc(rows, func(row acctRow) bool { return row.Account == e.account && row.Token == e.token }) {
			r.dropEntry(e)
		}
	}
	for _, row := range rows {
		if r.entry(row.Account) != nil {
			continue
		}
		e := &acctEntry{r: r, account: row.Account, token: row.Token, device: row.Device, space: "acct:" + row.Account, keys: "checking",
			challenges: map[string]acctPinned{}, choices: map[string][]string{}}
		r.entries = append(r.entries, e)
		r.openChannel(e)
		r.refreshSoon(e)
	}
	syncing := ""
	if len(rows) > 0 {
		syncing = rows[0].Account
	}
	if syncing != r.syncing {
		r.syncing = syncing
		for _, e := range slices.Clone(r.entries) {
			r.keysChanged(e.account, e.opens())
		}
	}
	if !quiet {
		r.announceKeys()
	}
}

func (r *acctRuntime) keysStatus() []acctPublicKeys {
	r.reconcile(true)
	return r.snapshot()
}

func (r *acctRuntime) forgetKeys(account, device string) {
	e := r.entry(account)
	if e != nil {
		last := e.queue
		r.dropEntry(e)
		r.wait(last)
	}
	r.removeKeys(account, device)
	r.forgetSync("acct:" + account)
	r.announceKeys()
}

func (r *acctRuntime) entryOf(account string) *acctEntry {
	r.reconcile(false)
	e := r.entry(account)
	if e == nil {
		acctRefuse("unknown_account", 404, "This account is not signed in here")
	}
	return e
}

// One action of a person, with the refusals they can read.
func (r *acctRuntime) act(account string, task func(*acctEntry)) {
	e := r.entryOf(account)
	before := e.opens()
	f := acctTry(func() { e.serialize(func() { task(e) }) })
	e.notify(before)
	r.announceKeys()
	if f == nil {
		return
	}
	if f.kind != failAction {
		if code, msg := f.ceremony(); code != "" {
			acctRefuse(code, 409, msg)
		}
		if f.kind == failAPI {
			if f.code == "offline" {
				acctRefuse("unreachable", 502, f.msg)
			}
			acctRefuse(f.code, 409, f.msg)
		}
	}
	panic(f)
}

func (e *acctEntry) liveDraft(kind string) *acctDraft {
	d := e.draft
	if d == nil || d.kind != kind {
		return nil
	}
	if acctNow()-d.at > acctDraftKeep {
		e.draft = nil
		return nil
	}
	return d
}

func (e *acctEntry) needReady(msg string) {
	if e.keys != "ready" || e.unlocked == nil {
		acctRefuse("not-ready", 409, msg)
	}
}

func (r *acctRuntime) beginSetup(account string) (kit string) {
	r.act(account, func(e *acctEntry) {
		if d := e.liveDraft("setup"); d != nil {
			kit = d.kit
			return
		}
		d := &acctDraft{kind: "setup"}
		d.kit, d.publish = e.prepareSetup()
		d.at = acctNow()
		e.draft, kit = d, d.kit
	})
	return kit
}

func (r *acctRuntime) beginNewKit(account string) (kit string) {
	r.act(account, func(e *acctEntry) {
		e.needReady("Keys are not ready on this device")
		if d := e.liveDraft("new-kit"); d != nil {
			kit = d.kit
			return
		}
		recovery := acctNewRecovery()
		e.draft, kit = &acctDraft{kind: "new-kit", kit: recovery.kit, recovery: recovery, at: acctNow()}, recovery.kit
	})
	return kit
}

func (r *acctRuntime) draft(account string) *acctDraft {
	e := r.entryOf(account)
	if e.draft == nil {
		return nil
	}
	return e.liveDraft(e.draft.kind)
}

func (r *acctRuntime) discardDraft(account string) {
	r.entryOf(account).draft = nil
	r.announceKeys()
}

func (e *acctEntry) settled(u *acctUnlocked) {
	e.unlocked = u
	e.server = e.fetchStatus()
	e.keys = "ready"
}

func (r *acctRuntime) confirmDraft(account, check string) {
	r.act(account, func(e *acctEntry) {
		var d *acctDraft
		if e.draft != nil {
			d = e.liveDraft(e.draft.kind)
		}
		if d == nil {
			acctRefuse("no-draft", 410, "The recovery kit expired; start again")
		}
		if !acctKitMatches(d.kit, check) {
			acctRefuse("wrong-check", 400, "Those are not the last four characters of the kit")
		}
		if d.kind == "setup" {
			e.unlocked = d.publish()
		} else {
			if e.unlocked == nil {
				acctRefuse("not-ready", 409, "Keys are not ready on this device")
			}
			e.server = e.fetchStatus()
			e.unlocked = e.unlock()
			e.unlocked = e.rotate(e.unlocked, e.server.Revocations, d.recovery)
		}
		e.draft = nil
		e.settled(e.unlocked)
	})
}

func (r *acctRuntime) openInvitation(account string) {
	r.act(account, func(e *acctEntry) {
		e.needReady("This device does not hold the account key")
		e.invitation = &acctInvitation{enrolNewCode(), acctNow() + acctInvitationKeep, map[string]bool{}}
		e.joined = nil
		e.schedulePoll()
	})
}

func (r *acctRuntime) closeInvitation(account string) {
	r.act(account, func(e *acctEntry) { e.invitation = nil })
}

func (r *acctRuntime) confirmMatchHere(account string) {
	r.act(account, func(e *acctEntry) {
		state := e.state()
		if state == nil || state.Pending == nil || state.Pending.Type != "enrol" || state.Pending.Challenge == nil {
			acctCeremonyFail("not-enrolled", "There is no code to confirm")
		}
		state.Pending.Confirmed = true
		e.setPending(state.Pending)
		if e.enrolment != nil {
			e.enrolment.confirmed = true
		}
		e.refreshOnce()
	})
}

func (r *acctRuntime) enrol(account string, code *string) (out *acctStarted) {
	r.act(account, func(e *acctEntry) {
		if state := e.state(); state != nil && state.Pending != nil && state.Pending.Type == "enrol" {
			progress := e.checkEnrolment(state.Pending)
			if progress.state == "waiting" {
				progress = acctProgress{}
				if last := e.cancelEnrolment(state.Pending); last != nil {
					progress = *last
				}
			}
			if progress.state == "done" {
				e.settled(progress.unlocked)
				return
			}
		}
		started := e.startEnrolment(code)
		e.enrolment, e.ended, e.keys = &acctShown{acctStarted: started}, nil, "waiting-approval"
		e.schedulePoll()
		out = &started
	})
	return out
}

func (r *acctRuntime) cancelEnrol(account string) {
	r.act(account, func(e *acctEntry) {
		var progress *acctProgress
		if state := e.state(); state != nil && state.Pending != nil && state.Pending.Type == "enrol" {
			progress = e.cancelEnrolment(state.Pending)
		}
		e.enrolment = nil
		if progress != nil && progress.state == "done" {
			e.settled(progress.unlocked)
			return
		}
		e.keys = "needs-enrolment"
	})
}

func (e *acctEntry) waitingRequest(id string) acctEnrolment {
	for _, p := range e.server.Pending {
		if p.ID == id {
			return p
		}
	}
	acctRefuse("enrolment-ended", 410, "That request is no longer waiting")
	return acctEnrolment{}
}

// admit.ts: a head that changed meanwhile starts the approval again.
func (e *acctEntry) admitRetrying(id string, one func(acctEnrolment, *acctUnlocked, string) acctVerdict) (v acctVerdict) {
	for attempt := 0; ; attempt++ {
		e.server = e.fetchStatus()
		e.follow()
		e.rotateIfWaiting()
		u := e.unlocked
		p := e.waitingRequest(id)
		e.fetchDevices()
		f := acctTry(func() {
			if v = one(p, u, e.kindOf(p.Device)); v.ok {
				e.unlocked = v.unlocked
				e.server = e.fetchStatus()
			}
		})
		if f == nil {
			return v
		}
		if !(f.kind == failAPI && f.code == "head_changed") || attempt >= 2 {
			panic(f)
		}
	}
}

func (r *acctRuntime) approve(account, id, code string) (v acctVerdict) {
	r.act(account, func(e *acctEntry) {
		v = e.admitRetrying(id, func(p acctEnrolment, u *acctUnlocked, kind string) acctVerdict {
			return e.approveEnrolment(u, p, code, kind, true, nil)
		})
	})
	return v
}

func (r *acctRuntime) checkCode(account, id, code string) (check *string) {
	r.act(account, func(e *acctEntry) {
		e.server = e.fetchStatus()
		check = e.checkFor(e.waitingRequest(id), code)
	})
	return check
}

// What another machine of the same person may vouch for, while this one waits.
type acctClaim struct {
	ID     string `json:"enrolmentId"`
	Device string `json:"deviceId"`
	Enc    string `json:"encPub"`
	Sign   string `json:"signPub"`
	Code   string `json:"code"`
}

func (r *acctRuntime) enrolmentClaim(account string) (out *acctClaim) {
	e := r.entryOf(account)
	e.serialize(func() {
		state := e.state()
		if e.keys != "waiting-approval" || state == nil || state.Pending == nil || state.Pending.Type != "enrol" || state.Pending.Expires <= acctNow() {
			return
		}
		keys := e.ownKeys(false)
		out = &acctClaim{state.Pending.ID, e.device, keys.encPub, keys.signPub, enrolShown(state.Pending.Code)}
	})
	return out
}

func (r *acctRuntime) approveVouched(account string, claim acctClaim) (ok bool) {
	r.act(account, func(e *acctEntry) {
		ok = e.admitRetrying(claim.ID, func(p acctEnrolment, u *acctUnlocked, kind string) acctVerdict {
			if p.Device != claim.Device || p.Enc != claim.Enc || p.Sign != claim.Sign {
				acctRefuse("claim-mismatch", 409, "The request is not the one the device described")
			}
			return e.approveEnrolment(u, p, claim.Code, kind, false, nil)
		}).ok
		if ok {
			e.joined = &acctJoined{claim.Device, acctNow()}
		}
	})
	return ok
}

func (r *acctRuntime) startMatch(account, id string) {
	r.act(account, func(e *acctEntry) {
		if e.keys != "ready" && e.keys != "rotating" {
			acctRefuse("not-ready", 409, "This device does not hold the account key")
		}
		e.server = e.fetchStatus()
		p := e.waitingRequest(id)
		if p.Enc == "" || p.Sign == "" || p.Commit == "" {
			acctRefuse("match-unsupported", 409, "That device cannot compare codes; type its code instead")
		}
		pinned := acctPinned{p, page64(pageRandom(32))}
		if f := acctTry(func() {
			e.api("POST", e.enrolmentPath(id, "challenge"), map[string]string{"nonce": pinned.nonce}, func(s *acctShape, m map[string]any) {
				if s.challenge(s.object(m["challenge"])) == nil {
					s.fail()
				}
			})
		}); f != nil {
			if f.kind == failAPI && f.code == "challenge_set" {
				acctRefuse("match-elsewhere", 409, "Another device is already confirming this request")
			}
			panic(f)
		}
		e.challenges[id] = pinned
		delete(e.choices, id)
		e.server = e.fetchStatus()
		e.prepareMatches()
		e.schedulePoll()
	})
}

func (r *acctRuntime) confirmMatch(account, id, chosen string) (v acctVerdict) {
	r.act(account, func(e *acctEntry) {
		pinned, found := e.challenges[id]
		if !found {
			acctRefuse("match-not-started", 409, "Start confirming this request first")
		}
		v = e.admitRetrying(id, func(p acctEnrolment, u *acctUnlocked, kind string) acctVerdict {
			return e.approveByMatch(u, p, pinned, chosen, kind)
		})
		delete(e.challenges, id)
		delete(e.choices, id)
	})
	return v
}

func (r *acctRuntime) denyEnrolment(account, id string) {
	r.act(account, func(e *acctEntry) {
		e.deny(id)
		e.server = e.fetchStatus()
	})
}

func (r *acctRuntime) restore(account, kit string) {
	r.act(account, func(e *acctEntry) {
		e.settled(e.restoreFromKit(kit))
		e.enrolment = nil
		e.rotateIfWaiting()
	})
}

func (r *acctRuntime) rejoin(account string) {
	r.act(account, func(e *acctEntry) {
		if e.state() != nil {
			e.saveState(func(k *acctKeys) {
				delete(k.Spaces, e.space)
				k.Pending = nil
			})
		}
		e.unlocked = nil
		e.refreshOnce()
	})
}
