package main

import (
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// Sign-in, several accounts, checks and sign-out: openchamber-account/runtime.ts.
type acctDeviceInfo struct{ Name, Kind, Platform, Version string }

type acctSignIn struct {
	User     string  `json:"userCode"`
	URI      string  `json:"verificationUri"`
	Complete *string `json:"verificationUriComplete"`
	Expires  float64 `json:"expiresAt"`
	State    string  `json:"state"`
}
type acctFlow struct {
	device  string
	install *string
	every   time.Duration
	timer   *time.Timer
	public  acctSignIn
}
type acctPublic struct {
	ID      string  `json:"id"`
	Email   string  `json:"email"`
	First   *string `json:"firstName"`
	Last    *string `json:"lastName"`
	Avatar  bool    `json:"hasAvatar"`
	Managed *string `json:"managedBy"`
	Site    string  `json:"siteUrl"`
	Signed  float64 `json:"signedInAt"`
	Checked float64 `json:"checkedAt"`
	Owner   bool    `json:"owner"`
}
type acctPublicMachine struct {
	Instance *string `json:"instanceId"`
	Relay    string  `json:"relay"`
}
type acctStatus struct {
	Available  bool               `json:"available"`
	Host       string             `json:"apiHost"`
	Production bool               `json:"production"`
	Accounts   []acctPublic       `json:"accounts"`
	SignIn     *acctSignIn        `json:"signIn"`
	Reachable  bool               `json:"reachable"`
	Machine    *acctPublicMachine `json:"machine"`
}

const (
	failGone          = "unavailable"
	acctProduction    = "https://api.openchamber.dev"
	acctRevalidate    = 5 * time.Minute
	acctFirstCheck    = 10 * time.Second
	acctRevokeKeep    = float64(30 * 24 * 60 * 60_000)
	acctSignOutWait   = 5 * time.Second
	acctKeysPollEvery = 5 * time.Minute
)

func acctUnavailable(reason string) { panic(&acctFail{kind: failGone, code: reason, msg: reason}) }

func (r *acctRuntime) unavailable() string {
	if r.blocked {
		return "enterprise_mode"
	}
	if r.api == "" {
		return "not_launched"
	}
	return ""
}

func (r *acctRuntime) require() {
	if reason := r.unavailable(); reason != "" {
		acctUnavailable(reason)
	}
}

func (r *acctRuntime) rows() []acctRow {
	if r.unavailable() != "" {
		return nil
	}
	return slices.DeleteFunc(r.read().Accounts, func(row acctRow) bool { return row.API != r.api })
}

func (r *acctRuntime) rowOf(account string) *acctRow {
	for _, row := range r.rows() {
		if row.Account == account {
			return &row
		}
	}
	return nil
}

func acctOwner(rows []acctRow) *acctRow {
	var first *acctRow
	for i := range rows {
		if first == nil || rows[i].Signed < first.Signed {
			first = &rows[i]
		}
	}
	return first
}

func (r *acctRuntime) owner() *acctRow { return acctOwner(r.rows()) }

func (r *acctRuntime) status() any {
	if reason := r.unavailable(); reason != "" {
		return struct {
			Available bool   `json:"available"`
			Reason    string `json:"reason"`
		}{false, reason}
	}
	rows := r.rows()
	owner := acctOwner(rows)
	u, _ := url.Parse(r.api)
	out := acctStatus{Available: true, Host: u.Host, Production: r.api == acctProduction, Accounts: []acctPublic{}, Reachable: r.reachable}
	for _, row := range rows {
		p := acctPublic{ID: row.Account, Email: row.Profile.Email, First: row.Profile.First, Last: row.Profile.Last, Avatar: row.Avatar != nil,
			Site: row.Site, Signed: row.Signed, Checked: row.Checked, Owner: row.Token == owner.Token}
		if row.Profile.Managed != nil && row.Profile.Managed.Name != "" {
			p.Managed = &row.Profile.Managed.Name
		}
		out.Accounts = append(out.Accounts, p)
	}
	if r.flow != nil {
		public := r.flow.public
		out.SignIn = &public
	}
	if owner != nil {
		out.Machine = &acctPublicMachine{owner.Machine.Instance, owner.Machine.Claim}
	}
	return out
}

func (r *acctRuntime) announce(gone ...string) {
	if r.stopped {
		return
	}
	if gone == nil {
		gone = []string{}
	}
	r.emit("openchamber:account.changed", struct {
		Status any      `json:"status"`
		Gone   []string `json:"signedOutRemotely"`
	}{r.status(), gone})
	r.reconcile(false)
	r.project()
}

func (r *acctRuntime) refreshAvatar(row acctRow, profile acctProfile) *acctAvatar {
	if profile.Avatar == nil || *profile.Avatar == "" {
		r.removeAvatar(row)
		return nil
	}
	source := *profile.Avatar
	if row.Avatar != nil && row.Avatar.Source == source && r.readAvatar(row) != nil {
		return row.Avatar
	}
	raw, kind := r.fetchAvatar(source)
	if raw == nil {
		return row.Avatar
	}
	r.writeAvatar(row, raw)
	return &acctAvatar{source, kind}
}

func (f *acctFile) queue(api, token string) {
	f.settle(token)
	f.Pending = append(f.Pending, acctPending{api, token, acctNow()})
}

func (f *acctFile) settle(token string) {
	f.Pending = slices.DeleteFunc(f.Pending, func(p acctPending) bool { return p.Token == token })
}

func (r *acctRuntime) flushRevocations() {
	done := []string{}
	for _, p := range r.read().Pending {
		if acctNow()-p.Since > acctRevokeKeep {
			done = append(done, p.Token)
			continue
		}
		if p.API != r.api {
			continue
		}
		if r.unavailable() != "" {
			break
		}
		if r.revokeSelf(p.Token) == "revoked" {
			done = append(done, p.Token)
		}
	}
	if len(done) > 0 {
		r.update(func(f *acctFile) {
			for _, token := range done {
				f.settle(token)
			}
		})
	}
}

func (r *acctRuntime) dropRevoked(row acctRow) bool {
	removed := false
	r.update(func(f *acctFile) {
		f.Accounts = slices.DeleteFunc(f.Accounts, func(item acctRow) bool {
			removed = removed || item.Token == row.Token
			return item.Token == row.Token
		})
	})
	if removed {
		r.removeAvatar(row)
		r.access("gone", row.Account, nil, 0)
	}
	return removed
}

func (r *acctRuntime) validateOnce(withOwner bool) {
	if r.unavailable() != "" {
		return
	}
	r.flushRevocations()
	rows := r.rows()
	owner := acctOwner(rows)
	gone := []string{}
	unreachable, changed := false, false
	for _, row := range rows {
		if !withOwner && row.Token == owner.Token {
			continue
		}
		if r.unavailable() != "" {
			return
		}
		profile, status := r.getAccount(row.Token)
		if status == "revoked" {
			if r.dropRevoked(row) {
				gone = append(gone, row.Profile.Email)
				r.signedOut(row)
				changed = true
			}
			continue
		}
		if status != "ok" {
			unreachable = true
			continue
		}
		avatar := row.Avatar
		if r.unavailable() == "" {
			avatar = r.refreshAvatar(row, profile)
		}
		r.update(func(f *acctFile) {
			for i := range f.Accounts {
				if item := &f.Accounts[i]; item.API == row.API && item.Account == row.Account && item.Token == row.Token {
					item.Profile, item.Avatar, item.Checked = profile, avatar, acctNow()
				}
			}
		})
		changed = true
	}
	if r.reachable == unreachable {
		r.reachable = !unreachable
		changed = true
	}
	if changed {
		r.announce(gone...)
	}
	if len(gone) > 0 {
		r.beat()
	}
}

func (r *acctRuntime) validate(withOwner bool) <-chan struct{} {
	if r.checking == nil {
		done := make(chan struct{})
		r.checking = done
		r.spawn("openchamber-account", func() {
			defer func() { r.checking = nil; close(done) }()
			if f := acctTry(func() { r.validateOnce(withOwner) }); f != nil {
				acctWarn("openchamber-account", "check failed: "+f.msg)
			}
		})
	}
	return r.checking
}

func (r *acctRuntime) stopFlow() {
	if r.flow != nil && r.flow.timer != nil {
		r.flow.timer.Stop()
		r.flow.timer = nil
	}
}

func (r *acctRuntime) finishFlow(state string) {
	r.stopFlow()
	if r.flow != nil {
		r.flow.public.State = state
	}
	r.announce()
}

func (r *acctRuntime) abandon(token string) {
	acctTry(func() { r.update(func(f *acctFile) { f.queue(r.api, token) }) })
	if r.unavailable() != "" {
		return
	}
	r.spawn("openchamber-account", func() {
		if r.revokeSelf(token) == "revoked" {
			acctTry(func() { r.update(func(f *acctFile) { f.settle(token) }) })
		}
	})
}

func (r *acctRuntime) completeSignIn(flow *acctFlow, approved acctApproved) {
	if r.unavailable() != "" {
		r.abandon(approved.token)
		r.flow = nil
		r.announce()
		return
	}
	now := acctNow()
	row := acctRow{API: r.api, Account: approved.profile.ID, Device: approved.device, Site: acctOrigin(flow.public.URI), Token: approved.token,
		Profile: approved.profile, Install: flow.install, Signed: now, Checked: now, Machine: acctMachine{Claim: "none", Live: []string{}}}
	if f := acctTry(func() {
		r.update(func(f *acctFile) {
			for i, item := range f.Accounts {
				if item.API == row.API && item.Account == row.Account {
					row.Signed = item.Signed
					f.Accounts = slices.Delete(f.Accounts, i, i+1)
					f.queue(row.API, item.Token)
					break
				}
			}
			f.Accounts = append(f.Accounts, row)
		})
	}); f != nil {
		acctWarn("openchamber-account", "could not save the credential: "+f.msg)
		r.abandon(approved.token)
		r.finishFlow("failed")
		return
	}
	r.flow = nil
	r.reachable = true
	r.announce()
	r.beat()
	r.spawn("openchamber-account", func() {
		if avatar := r.refreshAvatar(row, approved.profile); avatar != nil {
			r.update(func(f *acctFile) {
				for i := range f.Accounts {
					if f.Accounts[i].Token == row.Token {
						f.Accounts[i].Avatar = avatar
					}
				}
			})
			r.announce()
		}
	})
}

func (r *acctRuntime) schedulePoll(flow *acctFlow) {
	flow.timer = r.after(flow.every, "openchamber-account", func() { r.pollOnce(flow) })
}

func (r *acctRuntime) pollOnce(flow *acctFlow) {
	if r.flow != flow || r.stopped {
		return
	}
	flow.timer = nil
	if r.unavailable() != "" {
		r.flow = nil
		r.announce()
		return
	}
	if acctNow() >= flow.public.Expires {
		r.finishFlow("expired")
		return
	}
	approved, status := r.pollDevice(flow.device)
	if r.flow != flow || r.stopped {
		if status == "approved" {
			r.abandon(approved.token)
		}
		return
	}
	switch status {
	case "approved":
		r.completeSignIn(flow, approved)
	case "denied", "expired":
		r.finishFlow(status)
	case "invalid", "not_enabled":
		r.finishFlow("failed")
	case "slow_down":
		flow.every += 5 * time.Second
		r.schedulePoll(flow)
	default:
		r.schedulePoll(flow)
	}
}

func (r *acctRuntime) startSignIn(install *string) acctSignIn {
	r.require()
	r.startSeq++
	seq := r.startSeq
	if install == nil {
		install = r.installID()
	}
	started, status := r.startDevice(install)
	if seq != r.startSeq || r.stopped {
		acctUnavailable("unreachable")
	}
	if status == "not_enabled" {
		acctUnavailable(status)
	}
	if status != "ok" {
		r.reachable = false
		r.announce()
		acctUnavailable("unreachable")
	}
	r.stopFlow()
	flow := &acctFlow{device: started.device, install: install, every: time.Duration(max(5, started.interval) * float64(time.Second)),
		public: acctSignIn{started.user, started.uri, started.complete, acctNow() + started.expires*1000, "waiting"}}
	r.flow = flow
	r.reachable = true
	r.schedulePoll(flow)
	r.announce()
	return flow.public
}

func (r *acctRuntime) cancelSignIn() {
	r.startSeq++
	r.stopFlow()
	r.flow = nil
	r.announce()
}

func (r *acctRuntime) signOut(account string) bool {
	r.require()
	row := r.rowOf(account)
	if row == nil {
		return true
	}
	r.update(func(f *acctFile) {
		f.Accounts = slices.DeleteFunc(f.Accounts, func(item acctRow) bool { return item.API == r.api && item.Account == account })
		f.queue(r.api, row.Token)
	})
	r.removeAvatar(*row)
	r.access("gone", account, nil, 0)
	r.signedOut(*row)
	r.announce()
	r.beat()
	done := make(chan bool, 1)
	r.spawn("openchamber-account", func() { done <- r.revokeSelf(row.Token) == "revoked" })
	revoked := false
	r.await(func() {
		select {
		case revoked = <-done:
		case <-time.After(acctSignOutWait):
		}
	})
	if revoked {
		r.update(func(f *acctFile) { f.settle(row.Token) })
	}
	return revoked
}

func (r *acctRuntime) refreshAccounts() any {
	checked := r.validate(true)
	// main sends a waiting sign-out just before the heartbeat, so the answer
	// no longer lists that device.
	if len(r.read().Pending) > 0 {
		r.wait(checked)
	}
	beaten := r.beat()
	r.wait(checked)
	r.wait(beaten)
	return r.status()
}

// package-manager.ts writes the same file for the update check.
func (r *acctRuntime) installID() *string {
	path := filepath.Join(r.configDir, "install-id-web")
	if raw, err := os.ReadFile(path); err == nil {
		if id := strings.TrimSpace(string(raw)); id != "" {
			return &id
		}
	}
	b := pageRandom(16)
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	const hex = "0123456789abcdef"
	id := ""
	for i, c := range b {
		if i == 4 || i == 6 || i == 8 || i == 10 {
			id += "-"
		}
		id += string(hex[c>>4]) + string(hex[c&15])
	}
	if os.MkdirAll(r.configDir, 0777) != nil || os.WriteFile(path, []byte(id+"\n"), 0600) != nil {
		return nil
	}
	return &id
}
