package main

// #include <stdint.h>
import "C"

import (
	"context"
	"encoding/json"
	"net/url"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"
	"unsafe"
)

type loginWire struct {
	Path, API, Proxy, Relay, Op, Input, Version string
	Dev, Inode                                  uint64
	Managed                                     bool
	LocalConfig                                 string
}
type loginFlow struct {
	Code, Site              string
	Install                 *string
	Next, Expires, Interval int64
	Public                  map[string]any
}
type loginOwner struct {
	rotationAllowed     bool
	waitingRevocations  int
	enrolRequests       []enrolMap
	enrolEnded          string
	enrolSeen           uint64
	invitation          *enrolInvite
	joined              enrolMap
	files               loginFiles
	api, relay, version string
	kind                string
	store               loginStore
	keys                loginKeyStore
	row                 loginRecord
	index               int
	flow                *loginFlow
	draft               *loginDraft
	next                int64
	retry, confirmed    int64
	state               int
	session             *loginSession
	revoke              func()
	renewal             *loginRenewal
	applying            bool
	answered            int64
	beat                struct {
		Instance         struct{ ID string }
		NextHeartbeatSec int64
		Owner            struct {
			AccountID   string
			AccessEpoch uint64
		}
		LiveDeviceIDs      []string
		PushDevicesVersion *string
	}
}

var loginMu sync.Mutex
var loginHost *loginOwner
var loginWake int64

// The profile whose lease opened, until an answer or the owner ends it. A
// lease that lapsed meanwhile is being renewed, which is not signed out.
var loginOpened struct{ dev, ino uint64 }

func loginRenewing(dev, ino uint64) bool {
	loginMu.Lock()
	defer loginMu.Unlock()
	return loginOpened.ino != 0 && loginOpened.dev == dev && loginOpened.ino == ino && (loginHost == nil || loginHost.index >= 0)
}
func loginEnded() { loginOpened.dev, loginOpened.ino = 0, 0 }

var loginToken = regexp.MustCompile(`^oc_app_[A-Za-z0-9._-]+$`)

func (o *loginOwner) lock() {
	if o.session != nil {
		o.session.Lock()
		o.session = nil
	}
	if o.revoke != nil {
		o.revoke()
		o.revoke = nil
	}
	o.next, o.retry, o.confirmed = 0, 0, 0
}

func (o *loginOwner) due(now int64) bool {
	if o.session != nil && !o.session.inWindow(now) {
		o.lock()
		return true
	}
	if o.session != nil && o.session.renew.Load() {
		return now >= o.retry
	}
	if o.index >= 0 && browserBeat.Load() {
		return now >= o.retry
	}
	return now >= max(o.next, o.retry)
}

func loginUnavailable(status int) bool {
	return status == 429 || status >= 500 && status <= 599
}
func loginLoad(q loginWire) *loginOwner {
	setLoginProxy(q.Proxy)
	setLoginVersion(q.Version)
	files := loginFiles{path: q.Path, dev: q.Dev, ino: q.Inode}
	d := files.directory()
	if d == nil {
		return nil
	}
	defer d.Close()
	a, ok := loginRead(d, loginAccounts)
	defer clear(a)
	k, valid := loginRead(d, loginKeyFile)
	defer clear(k)
	if !ok || !valid {
		return nil
	}
	files.accounts, files.keys = page64(pageHash(a)), page64(pageHash(k))
	o := &loginOwner{api: q.API, relay: q.Relay, version: q.Version, files: files, index: -1, kind: "server"}
	if q.Managed {
		o.kind = "desktop"
		o.version = "managed"
	}
	if len(a) == 0 {
		o.store = loginStore{1, []json.RawMessage{}, []loginPending{}}
	} else if !loginUnique(a) ||
		json.Unmarshal(a, &o.store) != nil || o.store.Version != 1 || o.store.Accounts == nil || o.store.Pending == nil {
		return nil
	}
	if len(k) == 0 {
		o.keys = loginKeyStore{1, map[string]json.RawMessage{}}
	} else if !loginUnique(k) ||
		json.Unmarshal(k, &o.keys) != nil || o.keys.Version != 1 || o.keys.Accounts == nil {
		return nil
	}
	for i, raw := range o.store.Accounts {
		var row loginRecord
		if json.Unmarshal(raw, &row) != nil {
			return nil
		}
		if row.API != q.API {
			continue
		}
		if !loginToken.MatchString(row.Token) || !pageAccountID.MatchString(row.Account) || !pageDeviceID.MatchString(row.Device) {
			return nil
		}
		if o.index < 0 || row.Signed < o.row.Signed {
			o.index, o.row = i, row
		}
	}
	return o
}
func (o *loginOwner) call(token, method, path string, body []byte, target any) int {
	if !o.files.current() {
		return 0
	}
	var status int
	var raw []byte
	var err error
	if answer, ok := o.take(token, method, path, body); ok {
		status, raw, o.answered = answer.status, answer.raw, answer.at
		if status == 0 {
			err = accountUnavailable
		}
	} else {
		status, raw, err = loginHTTP(context.Background(), o.api, token, method, path, body)
		o.answered = parityNow().UnixMilli()
	}
	defer clear(raw)
	if !o.files.current() {
		return 0
	}
	if err != nil {
		if path == "/v1/instances/heartbeat" || path == "/v1/account" {
			return 503
		}
		return 0
	}
	if target != nil && status == 200 && (!loginUnique(raw) || json.Unmarshal(raw, target) != nil) {
		return 0
	}
	return status
}
func (o *loginOwner) start(input string, now int64) int {
	var data struct{ InstallID string }
	if input != "" && json.Unmarshal([]byte(input), &data) != nil {
		return 400
	}
	body := map[string]string{"deviceName": "OpenChamber", "kind": o.kind, "platform": runtime.GOOS, "appVersion": o.version}
	var install *string
	id := strings.TrimSpace(data.InstallID)
	if len(id) >= 8 && len(id) <= 128 {
		install = &id
		body["installId"] = id
	}
	var v struct {
		DeviceCode, UserCode, VerificationURI string
		VerificationURIComplete               *string
		ExpiresIn, Interval                   int64
	}
	status := o.call("", "POST", "/v1/auth/device/start", pageJSON(body), &v)
	if status != 200 {
		return status
	}
	u, err := url.Parse(v.VerificationURI)
	if err != nil || u.Host == "" || u.User != nil || (u.Scheme != "https" && !(u.Scheme == "http" && u.Hostname() == "127.0.0.1")) ||
		!strings.HasPrefix(v.DeviceCode, "oc_device_") || len(v.UserCode) < 4 || len(v.UserCode) > 20 || v.ExpiresIn < 1 || v.ExpiresIn > 86400 {
		return 0
	}
	if v.VerificationURIComplete != nil {
		full, e := url.Parse(*v.VerificationURIComplete)
		if e != nil || full.Scheme != u.Scheme || full.Host != u.Host || full.User != nil {
			return 0
		}
	}
	expires, interval := now+v.ExpiresIn*1000, max(5, min(v.Interval, 86400))*1000
	o.flow = &loginFlow{v.DeviceCode, u.Scheme + "://" + u.Host, install, now + interval, expires, interval, map[string]any{
		"userCode": v.UserCode, "verificationUri": v.VerificationURI, "verificationUriComplete": v.VerificationURIComplete, "expiresAt": expires, "state": "waiting"}}
	return 200
}
func (o *loginOwner) poll(now int64) int {
	f := o.flow
	if f == nil || f.Public["state"] != "waiting" || f.Next > now || f.Expires <= now || o.index >= 0 {
		return 0
	}
	var v struct {
		Status, Token string
		Device        struct{ ID string }
		Account       json.RawMessage
	}
	status := o.call("", "POST", "/v1/auth/device/token", pageJSON(map[string]string{"deviceCode": f.Code}), &v)
	if status == 429 {
		f.Interval += 5000
	}
	f.Next = now + f.Interval
	if status != 200 {
		return status
	}
	var account struct{ ID, Email string }
	if v.Status != "approved" || !loginToken.MatchString(v.Token) || !pageDeviceID.MatchString(v.Device.ID) ||
		json.Unmarshal(v.Account, &account) != nil || !pageAccountID.MatchString(account.ID) || account.Email == "" || len(account.Email) > 320 ||
		parityNow().UnixMilli() >= f.Expires {
		return 0
	}
	row := loginRecord{API: o.api, Account: account.ID, Device: v.Device.ID, Site: f.Site, Token: v.Token, Profile: v.Account, Install: f.Install, Signed: now, Checked: now,
		Machine: json.RawMessage(`{"instanceId":null,"relayServerId":null,"relayClaim":"none","lastHeartbeatAt":null,"accessEpoch":null,"liveDeviceIds":[],"pushDevicesVersion":null}`)}
	o.store.Accounts = append(o.store.Accounts, pageJSON(row))
	if !o.files.save(loginAccounts, o.store) {
		o.store.Accounts = o.store.Accounts[:len(o.store.Accounts)-1]
		return 0
	}
	o.row, o.index, o.flow = row, len(o.store.Accounts)-1, nil
	return 200
}
func (o *loginOwner) heartbeat(now int64) int {
	if o.index < 0 {
		return 0
	}
	var b loginOwner
	status := o.call(o.row.Token, "POST", "/v1/instances/heartbeat", o.heartbeatBody(), &b.beat)
	// A missed heartbeat can retain an existing generation only. Neither
	// the retry timer nor an offline restart may authorize a fresh unlock.
	if loginUnavailable(status) {
		o.next = 0
		o.state = 0
		o.retry = parityNow().UnixMilli() + 60000
		return status
	}
	o.lock()
	loginEnded()
	o.state = 0
	if status != 200 {
		return status
	}
	r := b.beat
	if r.Owner.AccountID != o.row.Account || r.Owner.AccessEpoch == 0 || r.Owner.AccessEpoch > 9007199254740991 ||
		!pageAccountID.MatchString(r.Instance.ID) || !slices.Contains(r.LiveDeviceIDs, o.row.Device) || r.NextHeartbeatSec < 1 || r.NextHeartbeatSec > 604800 {
		return 0
	}
	// The lease starts when the service answered, not when the answer is
	// applied. A clock that went backwards fails closed.
	if o.answered <= 0 || o.answered > parityNow().UnixMilli() || !o.applying && o.answered < now {
		return 0
	}
	now = o.answered
	claimed := o.claimed()
	o.row.Machine = pageJSON(map[string]any{"instanceId": r.Instance.ID, "relayServerId": claimed.Server, "relayClaim": claimed.State, "lastHeartbeatAt": now,
		"accessEpoch": r.Owner.AccessEpoch, "liveDeviceIds": r.LiveDeviceIDs, "pushDevicesVersion": r.PushDevicesVersion})
	o.store.Accounts[o.index] = pageJSON(o.row)
	if !o.files.save(loginAccounts, o.store) {
		return 0
	}
	o.beat, o.confirmed = r, now
	o.claim()
	o.next = now + r.NextHeartbeatSec*1000
	return 200
}
func (o *loginOwner) remove(now int64, queue bool) bool {
	if o.index < 0 {
		return false
	}
	o.lock()
	loginEnded()
	o.draft = nil
	o.store.Accounts = slices.Delete(o.store.Accounts, o.index, o.index+1)
	if queue {
		o.store.Pending = append(o.store.Pending, loginPending{o.api, o.row.Token, now})
	}
	if !o.files.save(loginAccounts, o.store) {
		return false
	}
	browserForget(o, o.row.Account)
	var k loginKeys
	if json.Unmarshal(o.keys.Accounts[o.row.Account], &k) == nil && k.Device == o.row.Device {
		delete(o.keys.Accounts, o.row.Account)
		if !o.files.save(loginKeyFile, o.keys) {
			return false
		}
	}
	o.row, o.index = loginRecord{}, -1
	return true
}
func (o *loginOwner) drain() bool {
	for i := len(o.store.Pending) - 1; i >= 0; i-- {
		item := o.store.Pending[i]
		if item.API != o.api || !loginToken.MatchString(item.Token) {
			continue
		}
		status := o.call(item.Token, "DELETE", "/v1/devices/self", nil, nil)
		if status != 200 && status != 401 {
			return false
		}
		next := o.store
		next.Pending = slices.Delete(slices.Clone(o.store.Pending), i, i+1)
		if !o.files.save(loginAccounts, next) {
			return false
		}
		o.store = next
	}
	return true
}
func (o *loginOwner) publish(check string) int {
	d := o.draft
	if d == nil || parityNow().After(d.until) || d.keys.Device != o.row.Device {
		return 410
	}
	normalized := strings.NewReplacer("-", "", " ", "", "I", "1", "L", "1", "O", "0").Replace(strings.ToUpper(check))
	if len(check) > 16 || normalized != d.kit[len(d.kit)-4:] {
		return 400
	}
	if d.replacement {
		if !o.rotationAllowed || o.live() == nil {
			return 409
		}
		o.lock()
		if status := o.heartbeat(parityNow().UnixMilli()); status != 200 {
			return status
		}
		status := o.refreshForRotation(nil, nil, d, 1)
		if status != 200 {
			o.next = 0
		}
		return status
	}
	old, exists := o.keys.Accounts[o.row.Account]
	if exists {
		var saved loginKeys
		if !loginUnusedKeys(old, o.row.Device, &saved) || saved.Enc != d.keys.Enc || saved.Sign != d.keys.Sign {
			return 409
		}
	}
	o.keys.Accounts[o.row.Account] = pageJSON(d.keys)
	if !o.files.save(loginKeyFile, o.keys) {
		if exists {
			o.keys.Accounts[o.row.Account] = old
		} else {
			delete(o.keys.Accounts, o.row.Account)
		}
		return 0
	}
	o.draft = nil
	var response struct{ OK bool }
	status := o.call(o.row.Token, "POST", "/v1/keys/setup", d.body, &response)
	if status == 200 && !response.OK {
		return 0
	}
	return status
}

// Only an authenticated, explicitly empty keyspace can retire an unpublished
// setup. Preserve the device identity. A committed pin is never reset here.
func (o *loginOwner) settleEmpty(raw json.RawMessage) int {
	var keys loginKeys
	if json.Unmarshal(raw, &keys) != nil || keys.Device != o.row.Device || keys.Spaces == nil || len(keys.Spaces) != 0 {
		return 409
	}
	if string(keys.Pending) == "null" {
		return 204
	}
	var pending loginSetup
	if json.Unmarshal(keys.Pending, &pending) != nil || pending.Type != "setup" || pending.Keyspace != "acct:"+o.row.Account ||
		pending.Generation != 1 || pending.Head.Seq != 1 || len(pageBytes(pending.Head.Digest)) != 32 ||
		len(pageBytes(pending.Incarnation)) != 16 || len(pageBytes(pending.SelfWrap)) < 95 {
		return 409
	}
	if _, _, ok := keys.open(); !ok {
		return 409
	}
	keys.Pending = nil
	o.keys.Accounts[o.row.Account] = pageJSON(keys)
	if !o.files.save(loginKeyFile, o.keys) {
		o.keys.Accounts[o.row.Account] = raw
		return 0
	}
	return 204
}

func (o *loginOwner) unlock() int {
	return o.refreshDevice(nil, nil)
}

// The ceremony owns admission. Check its result against the live service
// before replacing the pending record. Only login_renew may activate it.
func (o *loginOwner) saveDeviceKeys(keys loginKeys) bool {
	space := "acct:" + o.row.Account
	var prior *loginSpace
	if keys.Device != o.row.Device || len(keys.Spaces) != 1 || keys.Spaces[space].Pin.Seq == 0 || keys.Pending != nil && string(keys.Pending) != "null" {
		return false
	}
	if raw, found := o.keys.Accounts[o.row.Account]; found {
		var saved loginKeys
		if json.Unmarshal(raw, &saved) != nil || saved.Device != keys.Device || saved.Enc != keys.Enc || saved.Sign != keys.Sign ||
			saved.Spaces == nil || len(saved.Spaces) > 1 {
			return false
		}
		if len(saved.Spaces) == 1 {
			old := saved.Spaces[space]
			if old.Pin.Seq == 0 || string(saved.Pending) != "null" {
				return false
			}
			prior = &old
		}
		if string(saved.Pending) != "null" {
			var pending loginSetup
			if json.Unmarshal(saved.Pending, &pending) != nil || pending.Keyspace != space {
				return false
			}
			switch pending.Type {
			case "restore":
				// Retrying recovery can reseal the same key with a fresh nonce.
				// Preserve the original proposal as a required ancestor.
				prior = &loginSpace{pending.Incarnation, pending.Generation, pending.SelfWrap, pending.Head}
			case "enrol":
			default:
				return false
			}
		}
	}
	return o.refreshDevice(&keys, prior) == 200
}

func (o *loginOwner) refreshDevice(candidate *loginKeys, prior *loginSpace) int {
	attempts := 0
	if candidate == nil && o.rotationAllowed {
		attempts = 3
	}
	return o.refreshForRotation(candidate, prior, nil, attempts)
}

func (o *loginOwner) refreshForRotation(candidate *loginKeys, prior *loginSpace, draft *loginDraft, attempts int) int {
	if o.index < 0 || o.session != nil || o.revoke != nil || o.next <= parityNow().UnixMilli() ||
		o.beat.Owner.AccountID != o.row.Account || !slices.Contains(o.beat.LiveDeviceIDs, o.row.Device) {
		return 0
	}
	var state struct {
		State                      string
		Incarnation, Head          json.RawMessage
		Generation                 *uint32
		Enrolled, HasRecovery      *bool
		Devices, PendingEnrolments []json.RawMessage
		Revocations                []string
	}
	status := o.call(o.row.Token, "GET", "/v1/keys", nil, &state)
	if status != 200 {
		return status
	}
	var keys loginKeys
	raw, found := o.keys.Accounts[o.row.Account]
	if state.Generation == nil || state.Enrolled == nil || state.HasRecovery == nil || state.Revocations == nil ||
		state.Devices == nil || state.PendingEnrolments == nil {
		return 0
	}
	o.waitingRevocations = len(state.Revocations)
	if state.State == "none" && *state.Generation == 0 && string(state.Head) == "null" && string(state.Incarnation) == "null" &&
		!*state.Enrolled && !*state.HasRecovery && len(state.Revocations) == 0 && len(state.Devices) == 0 && len(state.PendingEnrolments) == 0 {
		if candidate != nil || draft != nil {
			return 409
		}
		if found {
			return o.settleEmpty(raw)
		}
		return 204
	}
	var pin loginPin
	var incarnation string
	if candidate != nil {
		keys = *candidate
	} else if json.Unmarshal(raw, &keys) != nil {
		return 409
	}
	if slices.Contains(state.Revocations, o.row.Device) || !*state.Enrolled && keys.Spaces["acct:"+o.row.Account].Pin.Seq != 0 {
		return 403
	}
	if state.State != "ready" || !*state.Enrolled || *state.Generation == 0 ||
		json.Unmarshal(state.Head, &pin) != nil || json.Unmarshal(state.Incarnation, &incarnation) != nil ||
		keys.Device != o.row.Device || keys.Spaces == nil {
		return 409
	}
	var dir pageDirectory
	var ring struct {
		Keyring    string
		Generation uint32
	}
	if code := o.call(o.row.Token, "GET", "/v1/keys/heads?after=0", nil, &dir); code != 200 {
		return code
	}
	dir.Incarnation = incarnation
	if code := o.call(o.row.Token, "GET", "/v1/keys/keyring", nil, &ring); code != 200 {
		return code
	}
	if ring.Generation != *state.Generation {
		return 409
	}
	fetch := func() string {
		var response struct {
			Wrap       string
			Generation uint32
		}
		status = o.call(o.row.Token, "GET", "/v1/keys/wrap", nil, &response)
		if status != 200 || response.Generation != ring.Generation {
			return ""
		}
		return response.Wrap
	}
	s, ok := loginUnlock(o.row.Account, keys, dir, pin, pageBytes(ring.Keyring), ring.Generation, fetch, prior)
	if status != 200 {
		return status
	}
	if !ok {
		return 409
	}
	s.arm(o.confirmed)
	if !o.files.current() || s.ctx.Err() != nil {
		s.Lock()
		return 0
	}
	var pending loginSetup
	rotating := json.Unmarshal(keys.Pending, &pending) == nil && pending.Type == "rotate"
	if old, exists := keys.Spaces[s.b.Keyspace]; candidate != nil || !exists || old != s.space || rotating {
		keys.Spaces[s.b.Keyspace] = s.space
		if !exists || rotating {
			keys.Pending = nil
		}
		o.keys.Accounts[o.row.Account] = pageJSON(keys)
		if !o.files.save(loginKeyFile, o.keys) {
			if found {
				o.keys.Accounts[o.row.Account] = raw
			} else {
				delete(o.keys.Accounts, o.row.Account)
			}
			s.Lock()
			return 0
		}
	}
	if draft != nil || len(state.Revocations) != 0 {
		defer s.Lock()
		if attempts == 0 || !o.rotationAllowed {
			return 409
		}
		s.profile, s.snapshot, s.token, s.b.API = o.files.path, o.files, o.row.Token, o.api
		if code := o.rotate(s, keys, state.Revocations, draft); code != 200 {
			if code == 409 && attempts > 1 {
				return o.refreshForRotation(nil, nil, nil, attempts-1)
			}
			o.next = min(o.next, parityNow().UnixMilli()+5000)
			return code
		}
		if draft != nil {
			o.draft = nil
			return 200
		}
		return o.refreshForRotation(nil, nil, nil, 0)
	}
	if candidate != nil {
		s.Lock()
		return 200
	}
	s.profile, s.snapshot, s.token = o.files.path, o.files, o.row.Token
	s.devices = slices.Clone(o.beat.LiveDeviceIDs)
	s.b.Dev, s.b.Inode, s.b.API, s.b.Relay = o.files.dev, o.files.ino, o.api, o.relay
	s.b.Machine, s.b.Epoch = o.beat.Instance.ID, o.beat.Owner.AccessEpoch
	s.b.Credential, s.b.Generation = page64(pageRandom(24)), page64(pageRandom(24))
	var profile struct{ FirstName, LastName, Email string }
	if json.Unmarshal(o.row.Profile, &profile) != nil || !s.Current() {
		s.Lock()
		return 0
	}
	s.b.Name = strings.TrimSpace(profile.FirstName + " " + profile.LastName)
	if s.b.Name == "" {
		s.b.Name = profile.Email
	}
	o.projectEnrolments(state.PendingEnrolments)
	o.session = s
	return 200
}

func loginExchange(q loginWire) any {
	setLoginProxy(q.Proxy)
	setLoginVersion(q.Version)
	o := loginHost
	if q.Op == "public" {
		if o != nil && (q.API != o.api || q.Relay != o.relay || q.Path != o.files.path || q.Dev != o.files.dev || q.Inode != o.files.ino || !o.files.current()) {
			o.lock()
			loginHost = nil
			o = nil
		}
		return map[string]bool{"pendingFlow": o != nil && o.flow != nil}
	}
	if q.Op == "enrol-waiting" {
		if o == nil || q.Path != o.files.path || q.API != o.api {
			return enrolMap{"seen": 0, "ids": []string{}, "invited": false, "account": ""}
		}
		return o.enrolWaiting()
	}
	if q.Op == "wake" {
		now := parityNow().UnixMilli()
		if now < loginWake {
			return map[string]bool{"due": false}
		}
		loginWake = now + 1000
		due := o == nil || o.index >= 0 && o.renewal.usable(o) || o.flow != nil && o.flow.Public["state"] == "waiting" && (now >= o.flow.Next || now >= o.flow.Expires)
		return map[string]bool{"due": due}
	}
	if q.Op == "applied" {
		loginReplacing.Store(false)
		if o != nil {
			o.applying = false
			o.renewal.drop()
			o.renewal = nil
		}
		return true
	}
	if q.Op == "stop" {
		loginEnded()
		if o != nil {
			o.renewal.drop()
			o.renewal = nil
			o.lock()
			loginHost = nil
		}
		return true
	}
	if o == nil {
		if q.Op != "view" {
			return nil
		}
		o = loginLoad(q)
		if o == nil {
			return nil
		}
		loginHost = o
	}
	if q.API != o.api || q.Relay != o.relay || q.Path != o.files.path || q.Dev != o.files.dev || q.Inode != o.files.ino || !o.files.current() {
		return nil
	}
	now := parityNow().UnixMilli()
	if o.draft != nil && parityNow().After(o.draft.until) {
		o.draft = nil
	}
	code := 200
	switch q.Op {
	case "view":
	case "apply":
		// Drop stale answers here. The next tick asks again.
		if !o.renewal.usable(o) {
			o.renewal.drop()
			o.renewal = nil
			return map[string]bool{"renewal": false}
		}
		o.applying = true
		loginReplacing.Store(true)
		return map[string]bool{"renewal": true, "refresh": o.renewal.refresh}
	case "recheck":
		code = o.recheck()
	case "lock":
		o.lock()
		o.state = 0
	case "cancel":
		o.flow = nil
	case "start":
		code = o.start(q.Input, now)
	case "poll":
		code = o.poll(now)
	case "expired", "denied", "failed":
		if o.flow == nil {
			return nil
		}
		o.flow.Public["state"] = q.Op
	case "refresh":
		var v struct{ Account json.RawMessage }
		code = o.call(o.row.Token, "GET", "/v1/account", nil, &v)
		if code != 200 && !loginUnavailable(code) {
			o.lock()
			loginEnded()
			o.state = 0
		}
		if code == 200 {
			var profile struct{ ID, Email string }
			if json.Unmarshal(v.Account, &profile) != nil || profile.ID != o.row.Account || profile.Email == "" || len(profile.Email) > 320 {
				return nil
			}
			o.row.Profile, o.row.Checked = v.Account, now
		}
	case "heartbeat":
		code = o.heartbeat(now)
	case "unlock":
		o.rotationAllowed = q.Input == "sync"
		code = o.settleEnrol(false)
		if code == 204 || code == 200 {
			code = o.unlock()
		} else if code == 202 {
			o.next = min(o.next, now+5000)
		}
		o.state = code
	case "activate":
		s := o.session
		if s == nil || !s.Current() || o.revoke != nil {
			return nil
		}
		if o.applying && o.renewal != nil {
			s.channel, o.renewal.channel = o.renewal.channel, nil
			defer func() {
				if s.channel != nil {
					s.channel.stop()
					s.channel = nil
				}
			}()
		}
		if loginActivated != nil {
			if q.Managed && q.Input != "sync" && q.Input != "sync-secrets" || !q.Managed && q.Input != "local-sync" {
				return nil
			}
			s.b.Secrets = q.Input == "sync-secrets"
			if !q.Managed {
				if q.LocalConfig == "" {
					return nil
				}
				s.localConfig = q.LocalConfig
			}
			s.b.Allowed = true
			revoke, ok := loginActivated(s)
			if !ok || revoke == nil || !s.Current() {
				if revoke != nil {
					revoke()
				}
				if s.outage {
					loginOpened.dev, loginOpened.ino = o.files.dev, o.files.ino
				}
				return nil
			}
			o.revoke = revoke
			loginOpened.dev, loginOpened.ino = o.files.dev, o.files.ino
		}
	case "enrol-start", "enrol-cancel", "enrol-check", "enrol-approve", "enrol-match", "enrol-invite", "enrol-invited", "enrol-claim", "enrol-vouch":
		return o.enrolAction(q)
	case "new-kit":
		if !o.rotationAllowed || o.live() == nil {
			return map[string]int{"code": 409}
		}
		if o.draft == nil || !o.draft.replacement {
			enc, sign, ok := loginGenerate()
			if !ok {
				return nil
			}
			kit, secret := loginNewCode()
			clear(secret)
			o.draft = &loginDraft{kit: kit, until: parityNow().Add(30 * time.Minute), replacement: true,
				keys: loginKeys{Device: o.row.Device, Enc: enc, Sign: sign}}
		}
		return map[string]string{"kit": o.draft.kit}
	case "prepare":
		if o.state != 204 {
			return nil
		}
		if o.draft == nil || o.draft.replacement {
			o.draft = loginPrepare(o.row.Account, o.row.Device, o.keys.Accounts[o.row.Account])
		}
		if o.draft == nil {
			return nil
		}
		return map[string]string{"kit": o.draft.kit}
	case "draft":
		if o.draft == nil {
			return map[string]int{"code": 404}
		}
		kind := "setup"
		if o.draft.replacement {
			kind = "new-kit"
		}
		return map[string]string{"kind": kind, "kit": o.draft.kit}
	case "discard":
		o.draft = nil
	case "restore":
		var args struct{ Account, Kit string }
		if json.Unmarshal([]byte(q.Input), &args) != nil || args.Account == "" || args.Account != o.row.Account {
			return nil
		}
		failure := o.restore(args.Kit)
		if !o.files.current() {
			return nil
		}
		return map[string]any{"failure": failure, "restored": failure == ""}
	case "publish":
		code = o.publish(q.Input)
	case "remove", "queue":
		if !o.remove(now, q.Op == "queue") {
			return nil
		}
		o.state = 0
		o.rotationAllowed, o.waitingRevocations = false, 0
		o.enrolEnded = ""
		o.enrolRequests, o.invitation, o.joined = nil, nil, nil
	case "drain":
		if !o.drain() {
			code = 502
		}
	default:
		return nil
	}
	if !o.files.current() {
		return nil
	}
	reply := map[string]any{"code": code, "account": o.row.Account, "due": o.due(parityNow().UnixMilli()), "pending": len(o.store.Pending) > 0,
		"unavailable": loginUnavailable(code),
		"state":       o.state, "draft": o.draft != nil, "ready": o.session != nil && o.session.Current()}
	if o.flow != nil {
		reply["flow"] = o.flow.Public
		reply["poll"] = o.flow.Public["state"] == "waiting" && now >= o.flow.Next
		reply["expired"] = now >= o.flow.Expires
	}
	o.enrolView(reply)
	reply["newKit"] = o.draft != nil && o.draft.replacement
	reply["waitingRevocations"] = o.waitingRevocations
	return reply
}

func loginDiscard() {
	if loginHost != nil {
		loginHost.renewal.drop()
		loginHost.lock()
		loginHost = nil
	}
}

//export oc_login_io
func oc_login_io(input *C.char, n C.uint64_t, out *C.char, limit C.uint64_t) (result C.uint64_t) {
	loginMu.Lock()
	defer loginMu.Unlock()
	defer func() {
		if recover() != nil {
			loginDiscard()
			result = 0
		}
	}()
	if n > 65536 || limit > 1048576 {
		return 0
	}
	var q loginWire
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), &q) != nil {
		return 0
	}
	answer := loginExchange(q)
	browserPublish(loginHost, q.Op)
	if answer == nil {
		loginDiscard()
		return 0
	}
	raw := pageJSON(answer)
	if len(raw) > int(limit) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), raw))
}
