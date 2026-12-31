package main

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
)

// Credential is an opaque nonsecret identifier. Never put bearer bytes here.
type accountBinding struct {
	API, Relay, Account, Device, Machine, Credential      string
	Incarnation, Keyspace, Generation, Root, Name, Digest string
	Dev, Inode, Epoch                                     uint64
	Allowed, Secrets                                      bool
}

// Only the trusted, linked unlock owner can supply this interface. The source
// must check live policy, profile identity, verified head and channel continuity
// at each effect, and cancel transport on loss. No file constitutes a source.
type accountSource interface {
	Binding() accountBinding
	Current() bool
	Done() <-chan struct{}
	Sign([]byte) ([]byte, bool)
	Derive([]byte) ([]byte, bool)
	SyncKey() ([]byte, bool)
	Request(context.Context, string, string, []byte) (int, []byte, error)
}

// Only Pages can use the owner's paired Relay transport. The owner keeps
// the device credential private to the two service origins.
type accountRelaySource interface {
	EncryptionPublic() ([]byte, bool)
	Relay(context.Context, string, string, []byte) (int, []byte, error)
}

type accountGeneration struct {
	commit   sync.Mutex
	slot     *atomic.Pointer[accountGeneration]
	source   accountSource
	binding  accountBinding
	lifetime context.Context
	cancel   context.CancelFunc
}

var accountActive atomic.Pointer[accountGeneration]

// Local Core has no supervisor registration. Its two projections never
// publish an accountActive generation or share optional capabilities.
var localSyncActive atomic.Pointer[accountGeneration]
var localPagesActive atomic.Pointer[accountGeneration]
var accountTransition sync.Mutex
var accountUnavailable = errors.New("account unavailable")

func (g *accountGeneration) live() bool {
	if g == nil || g.lifetime.Err() != nil || g.slot.Load() != g {
		return false
	}
	select {
	case <-g.source.Done():
	default:
		if g.source.Current() && g.source.Binding() == g.binding && g.slot.Load() == g {
			return true
		}
	}
	g.retire()
	return false
}

// Serialize retirement with the final filesystem mutation. Source checks
// and cancellation can themselves retire a lease, so keep them outside.
func (g *accountGeneration) retire() {
	g.commit.Lock()
	g.slot.CompareAndSwap(g, nil)
	g.commit.Unlock()
	g.cancel()
}

func (l accountLease) commitIfCurrent(commit func() bool) bool {
	if !l.Current() {
		return false
	}
	g := l.g
	done := g.source.Done()
	g.commit.Lock()
	defer g.commit.Unlock()
	select {
	case <-done:
		return false
	default:
		return g.slot.Load() == g && l.ctx.Err() == nil && commit()
	}
}

// Replacement immediately retires every lease, even for an identical binding.
// The returned revoker cannot retire a subsequent generation.
func accountActivate(source accountSource) (func(), bool) {
	return activateLease(&accountActive, source)
}

func activateLease(slot *atomic.Pointer[accountGeneration], source accountSource) (func(), bool) {
	accountTransition.Lock()
	defer accountTransition.Unlock()
	if old := slot.Load(); old != nil {
		old.retire()
	}
	if source == nil || !source.Current() || source.Done() == nil {
		return nil, false
	}
	b := source.Binding()
	if b.API == "" || b.Account == "" || b.Device == "" || b.Machine == "" ||
		b.Credential == "" || b.Generation == "" || b.Incarnation == "" ||
		b.Keyspace == "" || b.Root == "" || b.Digest == "" || b.Inode == 0 {
		return nil, false
	}
	ctx, cancel := context.WithCancel(context.Background())
	g := &accountGeneration{slot: slot, source: source, binding: b, lifetime: ctx, cancel: cancel}
	revoke := g.retire
	slot.Store(g)
	if !g.live() {
		revoke()
		return nil, false
	}
	go func() {
		select {
		case <-source.Done():
			revoke()
		case <-ctx.Done():
		}
	}()
	return revoke, true
}

type accountLease struct {
	g      *accountGeneration
	ctx    context.Context
	cancel context.CancelFunc
	// Set only by a Sync transaction. See checkRound.
	round *checkRound
}

func accountAcquire() (accountLease, bool) {
	return accountActive.Load().acquire()
}

func pageAccountAcquire() (accountLease, bool) {
	if managed := accountActive.Load(); managed != nil {
		return managed.acquire()
	}
	return localPagesActive.Load().acquire()
}

// Confirms the live local Account owner, not the caller. The dispatcher
// must independently authenticate the local Core invocation.
func localPageOwner(l accountLease) bool {
	return l.g != nil && l.g.slot == &localPagesActive && l.Current()
}

func (g *accountGeneration) acquire() (accountLease, bool) {
	if !g.live() {
		return accountLease{}, false
	}
	ctx, cancel := context.WithCancel(g.lifetime)
	return accountLease{g: g, ctx: ctx, cancel: cancel}, true
}

func (l accountLease) Close() {
	if l.cancel != nil {
		l.cancel()
	}
}
func (l accountLease) Current() bool {
	return l.g != nil && l.ctx.Err() == nil && l.round.once("lease", l.g.live)
}
func (l accountLease) Binding() accountBinding {
	if !l.Current() {
		return accountBinding{}
	}
	return l.g.binding
}
func (l accountLease) checked(data []byte, ok bool) ([]byte, bool) {
	if !ok || !l.Current() {
		clear(data)
		return nil, false
	}
	return data, true
}
func (l accountLease) Sign(input []byte) ([]byte, bool) {
	if !l.Current() {
		return nil, false
	}
	return l.checked(l.g.source.Sign(input))
}
func (l accountLease) Derive(input []byte) ([]byte, bool) {
	if !l.Current() {
		return nil, false
	}
	return l.checked(l.g.source.Derive(input))
}
func (l accountLease) SyncKey() ([]byte, bool) {
	if !l.Current() || !l.g.binding.Allowed {
		return nil, false
	}
	return l.checked(l.g.source.SyncKey())
}
func (l accountLease) EncryptionPublic() ([]byte, bool) {
	if !l.Current() {
		return nil, false
	}
	source, ok := l.g.source.(accountRelaySource)
	if !ok {
		return nil, false
	}
	return l.checked(source.EncryptionPublic())
}
func (l accountLease) Request(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	return l.send(ctx, method, path, body, false)
}
func (l accountLease) Relay(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	return l.send(ctx, method, path, body, true)
}
func (l accountLease) send(ctx context.Context, method, path string, body []byte, relay bool) (int, []byte, error) {
	u, err := url.ParseRequestURI(path)
	if err != nil || u.IsAbs() || u.Host != "" ||
		strings.ContainsAny(u.Path, "\\\x00\r\n") || strings.Contains(u.Path, "//") ||
		strings.Contains(u.Path+"/", "/../") || strings.Contains(u.Path+"/", "/./") ||
		ctx.Err() != nil || !l.Current() {
		return 0, nil, accountUnavailable
	}
	send := l.g.source.Request
	if relay {
		source, ok := l.g.source.(accountRelaySource)
		if !ok || l.g.binding.Relay == "" || (u.Path != "/a" && !strings.HasPrefix(u.Path, "/a/")) {
			return 0, nil, accountUnavailable
		}
		send = source.Relay
	} else if !strings.HasPrefix(u.Path, "/v1/") {
		return 0, nil, accountUnavailable
	}
	request, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(l.ctx, cancel)
	defer stop()
	status, data, err := send(request, method, path, body)
	if err != nil || request.Err() != nil || !l.Current() {
		clear(data)
		return 0, nil, accountUnavailable
	}
	return status, data, nil
}

// One admission check asks about the lease, the grants and the paired
// connection many times over, because every layer guards its own entry. Each
// answer reads the login files and asks the supervisor. Within one composite
// check these are the same question, so the first answer serves them all.
// Nothing outlives the outermost check. Never enter a round around a read of
// account data or an effect: those need a new answer on both sides. A round
// belongs to one transaction, which runs on one goroutine. A nil round asks
// every time.
type checkRound struct {
	depth   int
	answers map[string]bool
}

func (r *checkRound) check(f func() bool) bool {
	if r == nil {
		return f()
	}
	if r.depth == 0 {
		r.answers = map[string]bool{}
	}
	r.depth++
	defer func() { r.depth-- }()
	return f()
}

func (r *checkRound) once(name string, f func() bool) bool {
	if r == nil || r.depth == 0 {
		return f()
	}
	ok, known := r.answers[name]
	if !known {
		ok = f()
		r.answers[name] = ok
	}
	return ok
}
