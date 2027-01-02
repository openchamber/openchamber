package main

import (
	"bytes"
	"context"
	"fmt"
	"strings"
	"sync"
	"syscall"
	"time"
)

// fd 15 is a single private socket for the lifetime of the native process.
// The supervisor creates it and only its paired Core inherits the other end.
var statusWire = sync.OnceValue(func() *statusChannel {
	socket := openStatusSocket()
	if socket == nil {
		return nil
	}
	return &statusChannel{socket: socket}
})

type statusChannel struct {
	sync.Mutex
	socket *statusSocket
	serial uint64
}

type statusBorrow struct {
	wire            *statusChannel
	pin             accountBinding
	life            context.Context
	instance, epoch string
	current         func() bool
}

func (a *activation) pairedStatus(b accountBinding, grant string) pairedStatusOwner {
	c := a.pairedConnection(b, "sign-ins", grant)
	if c == nil {
		return nil
	}
	return (*statusBorrow)(c)
}

// Only a sign-in borrower gets the OAuth reader. File owners can observe
// the same supervised connection's lifetime without sending a request.
type pairedConnection statusBorrow

func (a *activation) pairedConnection(b accountBinding, namespace, grant string) *pairedConnection {
	if a == nil || a.loginSession == nil || grant == "" || !b.Allowed || b != a.Binding() {
		return nil
	}
	active := accountActive.Load()
	parts := strings.Split(a.registration, "\t")
	if active == nil || active.source != a || len(parts) != 6 || parts[0] != b.Generation ||
		parts[3] != "opencode" || parts[4] != "" || parts[5] == "0" {
		return nil
	}
	// SyncGrant itself verifies the live login, policy and registration on
	// both sides of the consent lookup. Also pin the exact activation, even
	// when a replacement has the same account binding.
	held := func() bool {
		return active.binding == b && accountActive.Load() == active && active.lifetime.Err() == nil && a.ctx.Err() == nil
	}
	current := func() bool { return held() && a.SyncGrant(b, namespace) == grant && held() }
	if !current() {
		return nil
	}
	owner := &pairedConnection{statusWire(), b, active.lifetime, parts[1], parts[5], current}
	if owner.Generation(b) == "" {
		return nil
	}
	return owner
}

func (o *statusBorrow) Lifetime() context.Context { return o.life }

func (o *statusBorrow) Generation(b accountBinding) string {
	return (*pairedConnection)(o).Generation(b)
}

func (o *pairedConnection) Generation(b accountBinding) string {
	if o.wire == nil || b != o.pin || o.life.Err() != nil || !o.current() {
		return ""
	}
	var one [1]byte
	n, _, err := syscall.Recvfrom(15, one[:], syscall.MSG_PEEK|syscall.MSG_DONTWAIT)
	if err != syscall.EAGAIN && (err != nil || n <= 0) {
		return ""
	}
	return b.Generation + ":" + o.instance + ":" + o.epoch
}

func (o *statusBorrow) receive() []byte { return o.wire.socket.receive(o.instance) }

func (o *statusBorrow) ReadOAuthStatus(ctx context.Context) ([]byte, error) {
	w := o.wire
	w.Lock()
	defer w.Unlock()
	current := func() bool { return ctx.Err() == nil && o.Generation(o.pin) != "" }
	if !current() {
		return nil, accountUnavailable
	}
	w.serial++
	ticket := fmt.Sprintf("%s:%s:%s:%d:%d:%d", o.pin.Generation, o.instance, o.epoch, o.pin.Dev, o.pin.Inode, w.serial)
	// Drain a denied response too: switching consent must not desynchronize
	// the next borrower. A malformed exchange retires this socket permanently.
	finished := false
	defer func() {
		if !finished {
			w.socket.retire()
		}
	}()
	send := func(op string) bool {
		return w.socket.send([]byte(op + " " + ticket))
	}
	if !w.socket.deadline(parityNow().Add(5*time.Second)) || !send("read") ||
		!bytes.Equal(o.receive(), []byte("before "+ticket)) {
		return nil, accountUnavailable
	}
	ok := current()
	if ok {
		if !send("allow") || !bytes.Equal(o.receive(), []byte("after "+ticket)) {
			return nil, accountUnavailable
		}
		ok = current()
	}
	op := "deny"
	if ok {
		op = "allow"
	}
	if !send(op) {
		return nil, accountUnavailable
	}
	response := o.receive()
	body, matched := bytes.CutPrefix(response, []byte("result "+ticket+"\n"))
	if !matched {
		return nil, accountUnavailable
	}
	finished = true
	if !ok || !current() || bytes.Equal(body, []byte("null")) {
		clear(response)
		return nil, accountUnavailable
	}
	return body, nil
}
