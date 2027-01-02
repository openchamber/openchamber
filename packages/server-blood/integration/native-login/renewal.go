package main

// #include <stdint.h>
import "C"

import (
	"context"
	"encoding/json"
	"runtime"
	"slices"
	"sync/atomic"
	"time"
	"unsafe"
)

// A renewal asks the Account service before the writer is taken and applies
// the answers under it. Admission is unchanged while a request is in flight,
// as in Web. The answers grant nothing by themselves: heartbeat, unlock and
// activate still verify each one against the pinned profile.
type loginAnswer struct {
	status int
	raw    []byte
	at     int64
}
type loginRenewal struct {
	token   string
	answers map[string]loginAnswer
	channel *loginChannel
	session *loginSession
	refresh bool
	until   time.Time
}
type loginFlight struct {
	done    chan struct{}
	waiting int
}

var loginFlying *loginFlight

// Set only while the writer replaces one session with the next. The reactor
// may pass a client on to the writer, where the full check runs again.
var loginReplacing atomic.Bool

//export oc_login_renewing
func oc_login_renewing() C.int {
	if loginReplacing.Load() {
		return 1
	}
	return 0
}

func loginAnswerKey(token, method, path string, body []byte) string {
	return token + "\n" + method + " " + path + "\n" + string(body)
}

func (r *loginRenewal) drop() {
	if r == nil {
		return
	}
	for _, answer := range r.answers {
		clear(answer.raw)
	}
	r.answers = nil
	if r.channel != nil {
		r.channel.stop()
		r.channel = nil
	}
}

// Channel loss while a request was in flight can carry a revocation. The
// answers may predate it, so they cannot replace the lost session.
func (r *loginRenewal) usable(o *loginOwner) bool {
	return r != nil && r.token == o.row.Token && o.index >= 0 && parityNow().Before(r.until) && r.session == o.live()
}

func (o *loginOwner) live() *loginSession {
	if o.session != nil && o.session.Current() {
		return o.session
	}
	return nil
}

func (o *loginOwner) take(token, method, path string, body []byte) (loginAnswer, bool) {
	if !o.applying || o.renewal == nil {
		return loginAnswer{}, false
	}
	key := loginAnswerKey(token, method, path, body)
	answer, ok := o.renewal.answers[key]
	delete(o.renewal.answers, key)
	return answer, ok
}

func (o *loginOwner) heartbeatBody() []byte {
	body := map[string]any{"name": "OpenChamber", "platform": runtime.GOOS, "version": o.version, "endpoints": o.endpoints()}
	if o.row.Install != nil {
		body["installId"] = *o.row.Install
	}
	return pageJSON(body)
}

// loginMu must not be held. The copied values are immutable.
func loginFetch(api, token string, beat []byte, pending []loginPending, refresh, keys bool, generation uint32) *loginRenewal {
	r := &loginRenewal{token: token, answers: map[string]loginAnswer{}, refresh: refresh}
	ask := func(token, method, path string, body []byte) loginAnswer {
		status, raw, err := loginHTTP(context.Background(), api, token, method, path, body)
		if err != nil {
			status, raw = 0, nil
		}
		answer := loginAnswer{status, raw, parityNow().UnixMilli()}
		r.answers[loginAnswerKey(token, method, path, body)] = answer
		return answer
	}
	defer func() { r.until = parityNow().Add(30 * time.Second) }()
	if refresh {
		for _, item := range pending {
			ask(item.Token, "DELETE", "/v1/devices/self", nil)
		}
		if ask(token, "GET", "/v1/account", nil).status == 401 {
			return r
		}
	}
	status := ask(token, "POST", "/v1/instances/heartbeat", beat).status
	if status == 0 || loginUnavailable(status) {
		if keys {
			ask(token, "GET", "/v1/keys", nil)
		}
		return r
	}
	if status != 200 {
		return r
	}
	var state struct {
		State      string
		Generation uint32
	}
	if answer := ask(token, "GET", "/v1/keys", nil); answer.status != 200 || json.Unmarshal(answer.raw, &state) != nil || state.State != "ready" {
		return r
	}
	if ask(token, "GET", "/v1/keys/heads?after=0", nil).status != 200 || ask(token, "GET", "/v1/keys/keyring", nil).status != 200 {
		return r
	}
	if generation != 0 && generation != state.Generation && ask(token, "GET", "/v1/keys/wrap", nil).status != 200 {
		return r
	}
	if loginActivated != nil {
		r.channel, _ = loginDial(context.Background(), api, token)
	}
	return r
}

// Fetch only when a renewal is due or the owner asks for one. The managed
// timer never waits and keeps a live session renewed on its own. Others wait
// for a request already in flight, one at a time, so a slow service cannot
// take every worker. As in Web, an owner's refresh then asks for itself: an
// answer from before the request says nothing about the service now.
func loginPrepareRenewal(q loginWire) {
	setLoginProxy(q.Proxy)
	setLoginVersion(q.Version)
	for range 3 {
		if loginPrepareOnce(q) {
			return
		}
	}
}

// False means that nothing usable came of it and the caller should try again.
func loginPrepareOnce(q loginWire) bool {
	loginMu.Lock()
	o := loginHost
	if o == nil {
		if o = loginLoad(q); o == nil {
			loginMu.Unlock()
			return true
		}
		loginHost = o
	}
	matches := q.API == o.api && q.Relay == o.relay && q.Path == o.files.path && q.Dev == o.files.dev && q.Inode == o.files.ino
	refresh, keys := q.Input == "refresh" || q.Input == "keys", q.Input == "keys"
	idle := !refresh && (!o.due(parityNow().UnixMilli()) || o.renewal.usable(o) || q.Managed && q.Op != "background" && o.live() != nil)
	if !matches || o.index < 0 || o.applying || idle || !o.files.current() {
		loginMu.Unlock()
		return true
	}
	if flight := loginFlying; flight != nil {
		if q.Op == "background" || flight.waiting > 0 {
			loginMu.Unlock()
			return true
		}
		flight.waiting++
		loginMu.Unlock()
		<-flight.done
		return false
	}
	flight := &loginFlight{done: make(chan struct{})}
	loginFlying = flight
	browserBeat.Store(false)
	api, token, beat := o.api, o.row.Token, o.heartbeatBody()
	var pending []loginPending
	for _, item := range o.store.Pending {
		if item.API == api && loginToken.MatchString(item.Token) {
			pending = append(pending, item)
		}
	}
	var saved loginKeys
	generation := uint32(0)
	if json.Unmarshal(o.keys.Accounts[o.row.Account], &saved) == nil {
		generation = saved.Spaces["acct:"+o.row.Account].Generation
	}
	session := o.live()
	loginMu.Unlock()
	stored := false
	run := func() {
		var r *loginRenewal
		defer func() {
			failed := recover() != nil
			loginMu.Lock()
			defer loginMu.Unlock()
			if r != nil {
				r.session = session
				if !failed && loginHost == o && !o.applying && r.usable(o) {
					o.renewal.drop()
					o.renewal = r
					stored = true
				} else {
					r.drop()
				}
			}
			loginFlying = nil
			close(flight.done)
		}()
		r = loginFetch(api, token, beat, pending, refresh, keys, generation)
		if session != nil && !session.Current() {
			// The old lease ended meanwhile. Ask again without it.
			r.drop()
			session = nil
			r = loginFetch(api, token, beat, pending, refresh, keys, generation)
		}
	}
	if q.Op == "background" {
		go run()
		return true
	}
	run()
	return stored
}

//export oc_login_prepare
func oc_login_prepare(input *C.char, n C.uint64_t) {
	if n > 65536 {
		return
	}
	var q loginWire
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), &q) == nil {
		loginPrepareRenewal(q)
	}
}

// An unavailable heartbeat keeps the lease, but Web closes access when the
// owner's own refresh cannot confirm the keys. Compare without reopening them.
func (o *loginOwner) recheck() int {
	var state struct {
		State       string
		Incarnation string
		Head        loginPin
		Generation  uint32
		Enrolled    bool
		Revocations []string
	}
	status := 0
	if answer, ok := o.take(o.row.Token, "GET", "/v1/keys", nil); ok {
		status = answer.status
		if status == 200 && (!loginUnique(answer.raw) || json.Unmarshal(answer.raw, &state) != nil) {
			status = 0
		}
		clear(answer.raw)
	}
	s := o.session
	if status == 200 && (s == nil || !s.Current() || state.State != "ready" || !state.Enrolled || state.Revocations == nil ||
		len(state.Revocations) != 0 || state.Head != s.space.Pin || state.Generation != s.space.Generation ||
		state.Incarnation != s.space.Incarnation || !slices.Contains(s.devices, o.row.Device)) {
		status = 409
	}
	if status != 200 {
		retry := o.retry
		o.lock()
		loginEnded()
		o.retry, o.state = retry, status
	}
	return status
}
