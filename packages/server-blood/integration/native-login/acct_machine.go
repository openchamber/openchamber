package main

import (
	"cmp"
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"time"
)

// The heartbeat, the relay claim and the lease: openchamber-account/machine.ts.
const (
	acctLeaseMS       = float64(7 * 24 * 60 * 60_000)
	acctFirstBeat     = 10 * time.Second
	acctRetryBeat     = time.Minute
	acctConflictRetry = float64(5 * 60_000)
)

var acctInstallID = regexp.MustCompile(`^.{8,128}$`)

// What the Blood side knows about its own addresses. Route is the relay
// address other machines dial, without the signature this runtime adds.
type acctHostFacts struct {
	Lan       string      `json:"lan"`
	Tunnel    string      `json:"tunnel"`
	Callbacks []string    `json:"callbacks"`
	Relay     bool        `json:"relay"`
	RelayURL  string      `json:"relayUrl"`
	ServerID  string      `json:"serverId"`
	RelayKey  *machineJWK `json:"relayKey"`
	// Sessions working now. Kinds that upload when idle wait for none.
	Active int `json:"active"`
}

type acctLease struct {
	account, device string
	instance        *string
	epoch           float64
	live            []string
	until           float64
}

func (r *acctRuntime) lease() *acctLease {
	row := r.owner()
	if row == nil || row.Machine.Beat == nil || row.Machine.Epoch == nil || acctNow()-*row.Machine.Beat > acctLeaseMS {
		return nil
	}
	return &acctLease{row.Account, row.Device, row.Machine.Instance, *row.Machine.Epoch, row.Machine.Live, *row.Machine.Beat + acctLeaseMS}
}

func (r *acctRuntime) checkLease() {
	lease := r.lease()
	if r.holder != "" && (lease == nil || r.holder != lease.account) {
		r.access("lapsed", r.holder, nil, 0)
	}
	r.holder = ""
	r.project()
	if r.leaseEnd != nil {
		r.leaseEnd.Stop()
		r.leaseEnd = nil
	}
	if lease == nil {
		return
	}
	r.holder = lease.account
	if !r.stopped {
		r.leaseEnd = r.after(time.Duration(max(0, lease.until-acctNow())+1)*time.Millisecond, "openchamber-account", r.checkLease)
	}
}

func (r *acctRuntime) updateMachine(token string, change func(*acctMachine)) {
	r.update(func(f *acctFile) {
		for i := range f.Accounts {
			if f.Accounts[i].Token == token {
				change(&f.Accounts[i].Machine)
			}
		}
	})
}

func (r *acctRuntime) scheduleBeat(delay time.Duration) {
	if r.stopped {
		return
	}
	if r.beats.timer != nil {
		r.beats.timer.Stop()
	}
	r.beats.timer = r.after(delay, "openchamber-account", func() { r.beat() })
}

// The relay needs no account, so its signing key may already exist. main
// makes one when there is none.
func (r *acctRuntime) claimRelay(row acctRow) {
	dir := r.openDir()
	if dir == nil {
		return
	}
	defer dir.Close()
	key, err := relaySigningKey(int(dir.Fd()), relayFrame{Op: "host-prepare"})
	if err != nil {
		return
	}
	server := relayIdentity(key)
	same := row.Machine.Server != nil && *row.Machine.Server == server
	claimed := &r.beats.claimed
	if same && (row.Machine.Claim == "claimed" ||
		row.Machine.Claim == "conflict" && claimed.token == row.Token && acctNow()-claimed.at < acctConflictRetry) || r.unavailable() != "" {
		return
	}
	now := acctNow()
	claimed.token, claimed.at = row.Token, now
	at := strconv.FormatInt(int64(now), 10)
	raw, err := relaySignature(key, at+".claim."+server+"."+row.Device)
	var signed struct{ Sig string }
	if err != nil || json.Unmarshal(raw, &signed) != nil {
		return
	}
	given, status := r.relayClaim(row.Token, map[string]any{"publicKeyJwk": pushJWK(key), "ts": now, "sig": signed.Sig})
	switch status {
	case "ok":
		r.updateMachine(row.Token, func(m *acctMachine) { m.Server, m.Claim = &given, "claimed" })
	case "claimed_by_other":
		r.updateMachine(row.Token, func(m *acctMachine) { m.Server, m.Claim = &server, "conflict" })
	default:
		return
	}
	r.announce()
}

func (r *acctRuntime) endpoints(row acctRow) map[string]any {
	h := r.host
	out := map[string]any{"relay": h.Relay, "loginCallbacks": h.Callbacks}
	if h.Callbacks == nil {
		out["loginCallbacks"] = []string{}
	}
	if h.Lan != "" {
		out["lanUrl"] = h.Lan
		if sig := r.signRoute(row, "direct route", h.Lan); sig != "" {
			out["lanSig"] = sig
		}
	}
	if h.Tunnel != "" {
		out["tunnelUrl"] = h.Tunnel
	}
	if h.RelayURL != "" && h.RelayKey != nil {
		if sig := r.signRoute(row, "relay route", h.ServerID, h.RelayURL, string(pageJSON(h.RelayKey))); sig != "" {
			out["relayRoute"] = map[string]any{"relayUrl": h.RelayURL, "hostEncPubJwk": h.RelayKey, "sig": sig}
		}
	}
	return out
}

func (r *acctRuntime) signRoute(row acctRow, purpose string, fields ...string) string {
	members := r.members(row.Account)
	if members == nil || row.Machine.Instance == nil {
		return ""
	}
	message := pageAAD(append([]string{loginLabel + purpose, members.Keyspace, members.Incarnation, *row.Machine.Instance, row.Device}, fields...)...)
	sig := r.sign(row.Account, pageHash(message))
	if sig == nil {
		return ""
	}
	return page64(sig)
}

func (r *acctRuntime) beatOnce() {
	row := r.owner()
	if row == nil {
		return
	}
	body := map[string]any{"name": r.device.Name, "endpoints": r.endpoints(*row), "version": r.device.Version, "platform": r.device.Platform}
	if row.Install != nil && acctInstallID.MatchString(*row.Install) {
		body["installId"] = *row.Install
	}
	answer, status := r.heartbeat(row.Token, body)
	if status == "revoked" {
		if r.dropRevoked(*row) {
			r.announce(row.Profile.Email)
		}
		r.scheduleBeat(acctFirstBeat)
		return
	}
	if now := r.owner(); now == nil || now.Token != row.Token {
		r.beats.again = true
		return
	}
	if status != "ok" {
		r.scheduleBeat(acctRetryBeat)
		return
	}
	changed := row.Machine.Instance == nil || *row.Machine.Instance != answer.instance
	r.updateMachine(row.Token, func(m *acctMachine) {
		at, epoch := acctNow(), answer.epoch
		m.Instance, m.Beat, m.Epoch, m.Live, m.Push = &answer.instance, &at, &epoch, answer.live, answer.push
	})
	r.project()
	r.access("reconcile", row.Account, answer.live, answer.epoch)
	if changed {
		r.announce()
		r.beats.again = true
	}
	for _, latest := range r.read().Accounts {
		if latest.Token == row.Token {
			r.claimRelay(latest)
			break
		}
	}
	r.scheduleBeat(time.Duration(answer.next * float64(time.Second)))
}

// One heartbeat at a time. A request meanwhile repeats it once more.
func (r *acctRuntime) beat() <-chan struct{} {
	if r.beats.running != nil {
		r.beats.again = true
		return r.beats.running
	}
	done := make(chan struct{})
	r.beats.running = done
	r.spawn("openchamber-account", func() {
		defer func() { r.beats.running = nil; close(done) }()
		for again := true; again; again = r.beats.again {
			r.beats.again = false
			if f := acctTry(r.beatOnce); f != nil {
				acctWarn("openchamber-account", "heartbeat failed: "+f.msg)
				r.scheduleBeat(acctRetryBeat)
			}
		}
		r.checkLease()
	})
	return done
}

// machine-list.ts and checkRoutes of account-core.
type acctRoute struct {
	Kind   string      `json:"kind"`
	Label  string      `json:"label,omitempty"`
	URL    string      `json:"url,omitempty"`
	Relay  string      `json:"relayUrl,omitempty"`
	Server string      `json:"serverId,omitempty"`
	Key    *machineJWK `json:"hostEncPubJwk,omitempty"`
	Sig    *string     `json:"sig"`
}
type acctListed struct {
	Source   string      `json:"source"`
	ID       string      `json:"id"`
	Instance *string     `json:"instanceId"`
	Server   *string     `json:"serverId"`
	Name     string      `json:"name"`
	Surface  string      `json:"surface"`
	Platform *string     `json:"platform"`
	Version  *string     `json:"version"`
	Online   bool        `json:"online"`
	Seen     *float64    `json:"lastSeenAt"`
	Relay    string      `json:"relay"`
	Current  bool        `json:"current"`
	Routes   []acctRoute `json:"routes"`
	Check    string      `json:"routeCheck"`
}

func (r *acctRuntime) machines(account string) []acctListed {
	r.require()
	row := r.rowOf(account)
	if row == nil {
		return nil
	}
	var devices []acctDevice
	second, both := "", make(chan struct{})
	r.spawn("openchamber-account", func() {
		defer close(both)
		devices, second = r.listDevices(row.Token)
	})
	instances, first := r.listInstances(row.Token)
	r.wait(both)
	if first == "revoked" || second == "revoked" {
		if r.dropRevoked(*row) {
			r.announce(row.Profile.Email)
		}
		return nil
	}
	if first != "ok" || second != "ok" {
		acctUnavailable("unreachable")
	}
	now := float64(parityNow().Unix())
	byDevice := map[string]acctInstance{}
	for _, item := range instances {
		byDevice[item.device] = item
	}
	members := r.members(account)
	out := []acctListed{}
	for _, d := range devices {
		e := acctListed{Source: "account", ID: d.id, Name: d.kind, Surface: "server", Platform: d.system, Version: d.version, Seen: d.seen, Relay: "none",
			Current: d.id == row.Device, Routes: []acctRoute{}}
		if d.kind == "desktop" || d.kind == "mobile" || d.kind == "browser" {
			e.Surface = d.kind
		}
		for _, name := range []*string{d.system, d.model, d.name} {
			if name != nil {
				e.Name = *name
			}
		}
		e.Online = d.seen != nil && now-*d.seen < 15*60
		if item, ok := byDevice[d.id]; ok {
			delete(byDevice, d.id)
			id, seen := item.id, item.seen
			e.Instance, e.Server, e.Name, e.Online, e.Seen = &id, item.server, item.name, item.online, &seen
			e.Platform, e.Version = cmp.Or(item.system, d.system), cmp.Or(item.version, d.version)
			if item.relay {
				e.Relay = "connected"
			} else if item.server != nil && *item.server != "" {
				e.Relay = "claimed"
			}
			if item.lan != nil && *item.lan != "" {
				e.Routes = append(e.Routes, acctRoute{Kind: "direct", Label: "lan", URL: *item.lan, Sig: item.lanSig})
			}
			if item.route != nil && item.server != nil && *item.server != "" {
				key := item.route.key
				e.Routes = append(e.Routes, acctRoute{Kind: "relay", Relay: item.route.url, Server: *item.server, Key: &key, Sig: item.route.sig})
			}
		}
		e.checkRoutes(members)
		out = append(out, e)
	}
	flag := func(v bool) int {
		if v {
			return 0
		}
		return 1
	}
	seen := func(e acctListed) float64 {
		if e.Seen == nil {
			return 0
		}
		return *e.Seen
	}
	slices.SortStableFunc(out, func(a, b acctListed) int {
		return cmp.Or(cmp.Compare(flag(a.Instance != nil), flag(b.Instance != nil)), cmp.Compare(flag(a.Online), flag(b.Online)), cmp.Compare(seen(b), seen(a)))
	})
	return out
}

// Only an address that machine signed with its account key is offered.
func (e *acctListed) checkRoutes(members *acctMembers) {
	if len(e.Routes) == 0 {
		e.Check = "none"
		return
	}
	if members == nil {
		e.Check = "unchecked"
		return
	}
	kept, refused := []acctRoute{}, false
	for _, route := range e.Routes {
		unsigned := route.Sig == nil || *route.Sig == ""
		if route.Kind == "direct" && unsigned {
			continue
		}
		holds := false
		if !unsigned && e.Instance != nil {
			fields := []string{*e.Instance, e.ID, route.URL}
			purpose := "direct route"
			if route.Kind == "relay" {
				purpose = "relay route"
				fields = []string{*e.Instance, e.ID, route.Server, route.Relay, string(pageJSON(route.Key))}
			}
			holds = members.verifies(e.ID, *route.Sig, purpose, fields...)
		}
		if holds {
			kept = append(kept, route)
		} else {
			refused = true
		}
	}
	e.Routes, e.Check = kept, "none"
	if refused {
		e.Check = "refused"
	} else if len(kept) > 0 {
		e.Check = "verified"
	}
}

func (r *acctRuntime) connectGrant(account, instance, device string) any {
	status := func(name string) any { return map[string]string{"status": name} }
	members := r.members(account)
	if members == nil {
		for _, entry := range r.keysStatus() {
			if entry.Account == account && entry.Keys == "needs-setup" {
				return status("needs_setup")
			}
		}
		return status("needs_enrolment")
	}
	r.require()
	row := r.rowOf(account)
	if row == nil {
		return status("not_signed_in")
	}
	grant, expires, no, result := r.createGrant(row.Token, instance)
	switch result {
	case "ok":
	case "rejected":
		return struct {
			Status   string  `json:"status"`
			Code     string  `json:"code"`
			Approval *string `json:"approvalUrl"`
		}{"rejected", no.code, no.approval}
	case "revoked":
		if r.dropRevoked(*row) {
			r.announce(row.Profile.Email)
		}
		return status("not_signed_in")
	case "not_enabled":
		acctUnavailable(result)
	default:
		acctUnavailable("unreachable")
	}
	nonce, at := page64(pageRandom(16)), int64(acctNow())
	sig := r.sign(account, pageHash(pageAAD(loginLabel+"connect", members.Keyspace, members.Incarnation, grant, instance, device, members.Device, nonce, strconv.FormatInt(at, 10))))
	if sig == nil {
		return status("needs_enrolment")
	}
	return map[string]any{"status": "ok", "grant": grant, "expiresIn": expires,
		"proof": map[string]any{"deviceId": members.Device, "nonce": nonce, "at": at, "sig": page64(sig)}}
}

func (r *acctRuntime) wake(instance string) string {
	r.require()
	rows := r.rows()
	if len(rows) == 0 {
		return "not_signed_in"
	}
	answer := "unknown"
	for _, row := range rows {
		switch result := r.wakeInstance(row.Token, instance); result {
		case "ok":
			return "woken"
		case "rate_limited":
			answer = result
		case "revoked":
			if r.dropRevoked(row) {
				r.announce(row.Profile.Email)
			}
		case "not_enabled", "unreachable":
			acctUnavailable(result)
		}
	}
	return answer
}
