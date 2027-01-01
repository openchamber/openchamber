package main

// #include <stdint.h>
import "C"

import (
	"context"
	"encoding/json"
	"net"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"ocplace/plat"
)

// Sign-in to this server with its owner's account. The reactor asks here on
// every request of such a session, so nothing in this file waits for loginMu:
// a request to the account service can hold that one for 15 seconds.

const browserDevicesFile = "account-browser-devices.json"
const browserLiveMS = int64(3 * time.Minute / time.Millisecond)

// Ask again before the answer runs out, so an open page never waits for it.
const browserRefreshMS = int64(2 * time.Minute / time.Millisecond)
const browserRetryMS = int64(10 * time.Second / time.Millisecond)

// What the persisted heartbeat grants. It outlives an outage and a restart
// for seven days, unlike the unlocked session.
type browserLease struct {
	files                                 loginFiles
	api, token, account, device, instance string
	epoch                                 uint64
	beat                                  int64
	keys                                  loginKeys
	enrolled                              bool
}

type browserVerdict struct {
	live      bool
	at, retry int64
}
type browserSettled struct {
	seq, revision uint64
	digest        string
	live          map[string]bool
}

var browserMu sync.Mutex
var browserHost struct {
	known    bool
	lease    *browserLease
	verdicts map[string]browserVerdict
	checks   map[string]bool
	settled  map[string]browserSettled
}

// One writer at a time for the device file.
var browserFileMu sync.Mutex

var browserCallbacks atomic.Pointer[[]string]
var browserLan atomic.Pointer[string]
var browserBeat atomic.Bool

// The caller holds loginMu. A renewal is matched by its body, so the same
// address keeps one signature.
var browserSigned struct{ message, sig string }

func browserKey(account, device string) string { return account + "\n" + device }

func (l *browserLease) current(now int64) bool {
	return l != nil && now >= l.beat && now-l.beat <= loginWindowMS
}

// The caller holds loginMu.
func browserPublish(o *loginOwner, op string) {
	if op == "wake" || op == "public" || op == "applied" || op == "apply" {
		return
	}
	browserMu.Lock()
	defer browserMu.Unlock()
	h := &browserHost
	if h.verdicts == nil {
		h.verdicts, h.checks, h.settled = map[string]browserVerdict{}, map[string]bool{}, map[string]browserSettled{}
	}
	if op == "stop" {
		h.known, h.lease = true, nil
		return
	}
	if o == nil {
		return
	}
	var next *browserLease
	if o.index >= 0 {
		var machine struct {
			InstanceID      *string
			LastHeartbeatAt *int64
			AccessEpoch     *uint64
		}
		if json.Unmarshal(o.row.Machine, &machine) == nil && machine.InstanceID != nil && machine.LastHeartbeatAt != nil && machine.AccessEpoch != nil {
			next = &browserLease{files: o.files, api: o.api, token: o.row.Token, account: o.row.Account, device: o.row.Device,
				instance: *machine.InstanceID, epoch: *machine.AccessEpoch, beat: *machine.LastHeartbeatAt}
			next.enrolled = json.Unmarshal(o.keys.Accounts[o.row.Account], &next.keys) == nil
		}
	}
	h.known, h.lease = true, next
	if s := o.session; s != nil && next != nil && s.b.Account == next.account {
		live := map[string]bool{}
		for id := range s.members {
			live[id] = true
		}
		browserSettle(next.account, s.space.Pin.Seq, s.b.Digest, live)
		// The first heartbeat had no keys to sign the address with.
		if lan := browserLan.Load(); lan != nil && *lan != "" && browserSigned.message == "" && o.lanSignature(*lan) != "" {
			browserBeat.Store(true)
		}
	}
}

// The caller holds browserMu. An older head never replaces a newer one.
func browserSettle(account string, seq uint64, digest string, live map[string]bool) {
	h := &browserHost
	old := h.settled[account]
	if old.digest == digest || seq < old.seq {
		return
	}
	h.settled[account] = browserSettled{seq, old.revision + 1, digest, live}
	now := time.Now().UnixMilli()
	for key, verdict := range h.verdicts {
		device, ok := strings.CutPrefix(key, account+"\n")
		if ok && verdict.live && !live[device] {
			h.verdicts[key] = browserVerdict{live: false, at: now}
		}
	}
}

// Signing out removes the devices too: they belong to this server's instance.
func browserForget(o *loginOwner, account string) {
	browserMu.Lock()
	for key := range browserHost.verdicts {
		if strings.HasPrefix(key, account+"\n") {
			delete(browserHost.verdicts, key)
		}
	}
	delete(browserHost.settled, account)
	browserMu.Unlock()
	browserUpdate(o.files, func(f *browserFile) bool {
		_, found := f.Accounts[account]
		delete(f.Accounts, account)
		return found
	})
}

func browserLeaseNow() *browserLease {
	browserMu.Lock()
	defer browserMu.Unlock()
	if l := browserHost.lease; l.current(time.Now().UnixMilli()) {
		return l
	}
	return nil
}

type browserMember struct {
	ID      string `json:"id"`
	Enc     string `json:"encPub"`
	Sign    string `json:"signPub"`
	Revoked bool   `json:"revoked"`
}
type browserMembers struct {
	Keyspace    string          `json:"keyspace"`
	Incarnation string          `json:"incarnation"`
	Devices     []browserMember `json:"devices"`
}
type browserMembership struct {
	Status  string          `json:"status"`
	Reason  string          `json:"reason,omitempty"`
	Members *browserMembers `json:"members,omitempty"`
}

func browserUnavailable(reason string) browserMembership {
	return browserMembership{Status: "unavailable", Reason: reason}
}

// A fresh, verified view of who holds the account's keys. The chain must
// extend the head this server pinned, so the service cannot invent a browser.
func (l *browserLease) read(ctx context.Context) (*browserMembers, string) {
	ask := func(path string, target any) string {
		status, raw, err := loginHTTP(ctx, l.api, l.token, "GET", path, nil)
		defer clear(raw)
		if err != nil || status == 0 || loginUnavailable(status) {
			return "unknown"
		}
		if status != 200 || !loginUnique(raw) || json.Unmarshal(raw, target) != nil {
			return "not_ready"
		}
		return ""
	}
	var state struct {
		State       string
		Incarnation string
		Head        *loginPin
		Enrolled    bool
	}
	if reason := ask("/v1/keys", &state); reason != "" {
		return nil, reason
	}
	if state.State == "none" {
		return nil, "needs_setup"
	}
	pin := l.keys.Spaces["acct:"+l.account].Pin
	space := l.keys.Spaces["acct:"+l.account]
	if state.State != "ready" || !state.Enrolled || state.Head == nil || !l.enrolled || l.keys.Device != l.device ||
		pin.Seq == 0 || state.Incarnation != space.Incarnation {
		return nil, "not_ready"
	}
	var dir pageDirectory
	if reason := ask("/v1/keys/heads?after=0", &dir); reason != "" {
		return nil, reason
	}
	dir.Incarnation = state.Incarnation
	head, chain, ok := dir.verify(l.account)
	seq := uint64(len(chain))
	if !ok || seq < pin.Seq || chain[pin.Seq-1] != pin.Digest || state.Head.Seq != seq || state.Head.Digest != head.Digest {
		return nil, "not_ready"
	}
	if _, live := head.Devices[l.device]; !live {
		return nil, "not_ready"
	}
	var last pageSignedHead
	for _, row := range dir.Heads {
		if raw := pageBytes(row.Bytes); page64(pageHash(raw)) == head.Digest && json.Unmarshal(raw, &last) != nil {
			return nil, "not_ready"
		}
	}
	members := &browserMembers{Keyspace: last.Keyspace, Incarnation: last.Incarnation}
	live := map[string]bool{}
	for _, d := range last.Devices {
		members.Devices = append(members.Devices, browserMember{d.ID, d.Enc, d.Sign, d.Revoked != nil})
		if d.Revoked == nil {
			live[d.ID] = true
		}
	}
	browserMu.Lock()
	defer browserMu.Unlock()
	if browserHost.lease == nil || browserHost.lease.token != l.token {
		return nil, "not_ready"
	}
	// A slower answer must not restore a device that a newer head removed.
	if old := browserHost.settled[l.account]; old.seq > seq {
		return nil, "unknown"
	}
	browserSettle(l.account, seq, head.Digest, live)
	return members, ""
}

func (l *browserLease) membership(ctx context.Context, device, sign string) browserMembership {
	members, reason := l.read(ctx)
	if members == nil {
		return browserUnavailable(reason)
	}
	result := browserMembership{Status: "absent", Members: members}
	for _, d := range members.Devices {
		if d.ID != device {
			continue
		}
		switch {
		case d.Revoked:
			result.Status = "revoked"
		case sign != "" && d.Sign != sign:
			result.Status = "other_key"
		default:
			result.Status = "member"
		}
	}
	return result
}

func (l *browserLease) check(device string) {
	key := browserKey(l.account, device)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	result := browserUnavailable("unknown")
	defer func() {
		_ = recover()
		browserMu.Lock()
		defer browserMu.Unlock()
		delete(browserHost.checks, key)
		if browserHost.lease == nil || browserHost.lease.token != l.token {
			return
		}
		now := time.Now().UnixMilli()
		if result.Reason == "unknown" {
			// The last answer stands while the service cannot be asked.
			verdict := browserHost.verdicts[key]
			verdict.retry = now + browserRetryMS
			browserHost.verdicts[key] = verdict
			return
		}
		live := result.Status == "member"
		if latest := browserHost.settled[l.account]; live && !latest.live[device] {
			live = false
		}
		browserHost.verdicts[key] = browserVerdict{live: live, at: now}
	}()
	result = l.membership(ctx, device, "")
	if result.Status == "revoked" {
		browserUpdate(l.files, func(f *browserFile) bool {
			found := false
			for id, row := range f.Accounts[l.account] {
				if row.Device == device {
					delete(f.Accounts[l.account], id)
					found = true
				}
			}
			return found
		})
	}
}

const (
	browserEnded   = 0
	browserCurrent = 1
	browserPending = 2
	browserRemoved = 3
)

// The caller holds browserMu.
func browserState(account, device string, epoch uint64) C.int {
	h := &browserHost
	if !h.known {
		return browserPending
	}
	now := time.Now().UnixMilli()
	l := h.lease
	if !l.current(now) || l.account != account || epoch < l.epoch || device == "" {
		return browserEnded
	}
	key := browserKey(account, device)
	verdict, asked := h.verdicts[key]
	fresh := verdict.at != 0 && now >= verdict.at && now-verdict.at < browserLiveMS
	due := !fresh || now-verdict.at >= browserRefreshMS
	waiting := verdict.retry != 0 && now < verdict.retry
	if due && !waiting && !h.checks[key] {
		h.checks[key] = true
		go l.check(device)
	}
	if !fresh && (!asked || !waiting) {
		return browserPending
	}
	if verdict.live {
		return browserCurrent
	}
	return browserRemoved
}

// 0 ended, 1 current, 2 a check is running, 3 the browser is not a member.
//
//export oc_login_browser_state
func oc_login_browser_state(account *C.char, an C.uint64_t, device *C.char, dn C.uint64_t, epoch C.uint64_t) C.int {
	if an == 0 || an > 80 || dn > 80 {
		return browserEnded
	}
	a, d := C.GoStringN(account, C.int(an)), ""
	if dn > 0 {
		d = C.GoStringN(device, C.int(dn))
	}
	browserMu.Lock()
	defer browserMu.Unlock()
	return browserState(a, d, uint64(epoch))
}

type browserRow struct {
	Device string `json:"deviceId"`
	Token  string `json:"token"`
	API    string `json:"apiUrl"`
	Enc    string `json:"encPub"`
	Sign   string `json:"signPub"`
}
type browserFile struct {
	Version  int                              `json:"version"`
	Accounts map[string]map[string]browserRow `json:"accounts"`
}

// Like main, a missing or unreadable file reads as empty: the browser then
// becomes a new device instead of staying locked out.
func browserRead(d *os.File) browserFile {
	empty := browserFile{1, map[string]map[string]browserRow{}}
	raw, ok := loginRead(d, browserDevicesFile)
	defer clear(raw)
	var f browserFile
	if !ok || len(raw) == 0 || !loginUnique(raw) || json.Unmarshal(raw, &f) != nil || f.Version != 1 || f.Accounts == nil {
		return empty
	}
	for _, rows := range f.Accounts {
		for _, row := range rows {
			if row.Device == "" || len(row.Device) > 80 || !strings.HasPrefix(row.Token, "oc_app_") || row.API == "" || row.Enc == "" || row.Sign == "" {
				return empty
			}
		}
	}
	return f
}

func browserUpdate(files loginFiles, change func(*browserFile) bool) bool {
	browserFileMu.Lock()
	defer browserFileMu.Unlock()
	d := files.directory()
	if d == nil {
		return false
	}
	defer d.Close()
	f := browserRead(d)
	if !change(&f) {
		return true
	}
	raw, err := json.MarshalIndent(f, "", "  ")
	defer clear(raw)
	if err != nil {
		return false
	}
	raw = append(raw, '\n')
	fd, temp := int(d.Fd()), ".browser-"+page64(pageRandom(18))
	handle, err := plat.Openat(fd, temp, syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return false
	}
	defer plat.Unlinkat(fd, temp)
	file := os.NewFile(uintptr(handle), temp)
	_, err = file.Write(raw)
	flushed := err == nil && file.Sync() == nil
	return file.Close() == nil && flushed && plat.Renameat(fd, temp, fd, browserDevicesFile) == nil && d.Sync() == nil
}

var browserKeyID = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

func (l *browserLease) redeem(code, verifier, name, platform string) map[string]any {
	body := map[string]any{"code": code, "codeVerifier": verifier}
	if name != "" {
		body["browserDevice"] = map[string]string{"name": name, "platform": platform}
	}
	status, raw, err := loginHTTP(context.Background(), l.api, l.token, "POST", "/v1/instance-logins/redeem", pageJSON(body))
	defer clear(raw)
	var failure struct{ Error string }
	_ = json.Unmarshal(raw, &failure)
	if err != nil || status == 0 || status >= 500 || status == 404 && failure.Error == "auth_not_enabled" ||
		status == 401 && failure.Error == "token_revoked" {
		return map[string]any{"status": "unavailable"}
	}
	var answer struct {
		Account struct {
			ID, Email, Name *string
			AccessEpoch     *uint64
		}
		Access        string
		BrowserDevice *struct{ ID, Token string }
	}
	valid := status == 200 && loginUnique(raw) && json.Unmarshal(raw, &answer) == nil && answer.Account.ID != nil &&
		answer.Account.Email != nil && answer.Account.Name != nil && answer.Account.AccessEpoch != nil &&
		slices.Contains([]string{"owner", "shared", "member", "viewer"}, answer.Access)
	if d := answer.BrowserDevice; valid && d != nil && (d.ID == "" || len(d.ID) > 80 || !strings.HasPrefix(d.Token, "oc_app_")) {
		valid = false
	}
	if !valid {
		return map[string]any{"status": "rejected"}
	}
	reply := map[string]any{"status": "ok", "account": *answer.Account.ID, "epoch": *answer.Account.AccessEpoch, "access": answer.Access}
	if d := answer.BrowserDevice; d != nil {
		reply["device"] = map[string]string{"id": d.ID, "token": d.Token}
	}
	return reply
}

type browserCall struct {
	Op, Account, API, Proxy, Device, Token, Sign, Enc, Key string
	Code, Verifier, Name, Platform                         string
	Keys, Callbacks                                        []string
	Since                                                  uint64
	Lan                                                    string
}

func browserExchange(q browserCall) any {
	setLoginProxy(q.Proxy)
	switch q.Op {
	case "addresses":
		return map[string]any{"url": browserLanURL(), "addresses": browserAddresses()}
	case "callbacks":
		next := slices.Clone(q.Callbacks)
		if old := browserCallbacks.Swap(&next); old == nil && len(next) != 0 || old != nil && !slices.Equal(*old, next) {
			browserBeat.Store(true)
		}
		if old := browserLan.Swap(&q.Lan); old == nil && q.Lan != "" || old != nil && *old != q.Lan {
			browserBeat.Store(true)
		}
		return true
	case "revision":
		browserMu.Lock()
		defer browserMu.Unlock()
		return map[string]uint64{"revision": browserHost.settled[q.Account].revision}
	}
	l := browserLeaseNow()
	if q.Op == "target" {
		if l == nil {
			return map[string]any{}
		}
		return map[string]any{"api": l.api, "instance": l.instance, "account": l.account, "epoch": l.epoch}
	}
	if l == nil || q.Account != "" && q.Account != l.account {
		if q.Op == "membership" {
			return browserUnavailable("not_ready")
		}
		return nil
	}
	switch q.Op {
	case "redeem":
		return l.redeem(q.Code, q.Verifier, q.Name, q.Platform)
	case "membership":
		return l.membership(context.Background(), q.Device, q.Sign)
	case "vouch":
		browserMu.Lock()
		defer browserMu.Unlock()
		latest, found := browserHost.settled[l.account]
		if q.Device == "" || found && latest.revision != q.Since && !latest.live[q.Device] {
			return false
		}
		browserHost.verdicts[browserKey(l.account, q.Device)] = browserVerdict{live: true, at: time.Now().UnixMilli()}
		return true
	case "find":
		browserFileMu.Lock()
		defer browserFileMu.Unlock()
		d := l.files.directory()
		if d == nil {
			return map[string]any{}
		}
		defer d.Close()
		rows := browserRead(d).Accounts[l.account]
		for _, id := range q.Keys {
			if row, ok := rows[id]; ok && row.API == q.API {
				return map[string]string{"id": row.Device, "token": row.Token, "key_id": id}
			}
		}
		return map[string]any{}
	case "save":
		if !browserKeyID.MatchString(q.Key) || q.Device == "" || !strings.HasPrefix(q.Token, "oc_app_") || q.API != l.api || q.Enc == "" || q.Sign == "" {
			return nil
		}
		return browserUpdate(l.files, func(f *browserFile) bool {
			if f.Accounts[l.account] == nil {
				f.Accounts[l.account] = map[string]browserRow{}
			}
			f.Accounts[l.account][q.Key] = browserRow{q.Device, q.Token, q.API, q.Enc, q.Sign}
			return true
		})
	case "drop":
		return browserUpdate(l.files, func(f *browserFile) bool {
			_, found := f.Accounts[l.account][q.Key]
			delete(f.Accounts[l.account], q.Key)
			return found
		})
	}
	return nil
}

// The IPv4 addresses of this machine that another device could use.
func browserAddresses() []string {
	found := []string{}
	rows, err := net.InterfaceAddrs()
	if err != nil {
		return found
	}
	for _, row := range rows {
		if network, ok := row.(*net.IPNet); ok {
			if ip := network.IP.To4(); ip != nil && !ip.IsLoopback() && !ip.IsLinkLocalUnicast() && !ip.IsUnspecified() {
				found = append(found, ip.String())
			}
		}
	}
	return found
}

// An address the owner set, such as the host's one for a container.
func browserLanURL() string {
	raw := strings.TrimSpace(os.Getenv("OPENCHAMBER_LAN_URL"))
	u, err := url.Parse(raw)
	if raw == "" || err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" || u.Path != "" && u.Path != "/" || u.RawQuery != "" || u.Fragment != "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}

// The caller holds loginMu.
func (o *loginOwner) lanSignature(lan string) string {
	s := o.live()
	if s == nil || lan == "" || s.b.Machine == "" {
		return ""
	}
	message := pageAAD("openchamber-account-v1 direct route", s.b.Keyspace, s.b.Incarnation, s.b.Machine, s.b.Device, lan)
	key := s.b.Digest + string(message)
	if browserSigned.message != key {
		sig, ok := s.Sign(pageHash(message))
		if !ok {
			return ""
		}
		browserSigned.message, browserSigned.sig = key, page64(sig)
	}
	return browserSigned.sig
}

// The service sends a browser back only to an address from the heartbeat, and
// the account's other machines dial the signed one.
func (o *loginOwner) endpoints() map[string]any {
	endpoints := map[string]any{}
	if rows := browserCallbacks.Load(); rows != nil && len(*rows) != 0 {
		endpoints["loginCallbacks"] = *rows
	}
	if lan := browserLan.Load(); lan != nil && *lan != "" {
		endpoints["lanUrl"] = *lan
		if sig := o.lanSignature(*lan); sig != "" {
			endpoints["lanSig"] = sig
		}
	}
	return endpoints
}

//export oc_login_browser
func oc_login_browser(input *C.char, n C.uint64_t, out *C.char, limit C.uint64_t) (result C.uint64_t) {
	defer func() {
		if recover() != nil {
			result = 0
		}
	}()
	if n == 0 || n > 65536 || limit > 1<<20 {
		return 0
	}
	raw := C.GoBytes(unsafe.Pointer(input), C.int(n))
	defer clear(raw)
	var q browserCall
	if json.Unmarshal(raw, &q) != nil {
		return 0
	}
	answer := browserExchange(q)
	if answer == nil {
		return 0
	}
	data := pageJSON(answer)
	defer clear(data)
	if len(data) > int(limit) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), data))
}
