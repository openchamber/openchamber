package main

/*
#include <stdint.h>
extern uint64_t ocrb_read(char *, uint64_t);
extern int och_has(int);
extern int och_stores_ready(uint64_t, uint64_t);
*/
import "C"

import (
	"context"
	"encoding/hex"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"ocplace/plat"
)

type activation struct {
	*loginSession
	consent              syncConsent
	binding              accountBinding
	registration, config string
	info                 os.FileInfo
	observation          []byte
}

// One transaction borrows one independently authorized paired connection.
// Catalogs are supplied by the profile writer before snapshot.
type activationSignins struct {
	client    managedCredentialOwner
	port      *signinStatusPort
	sdk       nativeOAuthSDK
	providers nativeProviderCatalogs
	local     nativeLocalCatalogs
	round     *checkRound
}

func (a *activation) SyncCredentialOwners(b accountBinding) (credentialBindings, bool) {
	if a == nil || a.loginSession == nil || b != a.Binding() || !b.Allowed {
		return credentialBindings{}, false
	}
	owners, ok := managedCatalogBindings(a.ctx, b, a.SyncGrant, a.pairedStatus)
	current := a.managedPermissions(b)
	g := current(b, "ssh-keys")
	if g == "" || a.SyncProfile(b) == "" {
		return owners, ok
	}
	c := a.pairedConnection(b, "ssh-keys", g)
	if c == nil {
		return owners, ok
	}
	return managedSSHBindings(owners, ok, b, current, g, c.Generation)
}

// A file grant never authorizes a credential request. An indexed phrase
// or an import requiring one must fail until its own owner is available.
func managedSSHBindings(owners credentialBindings, catalogs bool, b accountBinding,
	current func(accountBinding, string) string, grant string, connection func(accountBinding) string) (credentialBindings, bool) {
	if !b.Allowed || !b.Secrets || current == nil || grant == "" || connection == nil || current(b, "ssh-keys") != grant {
		return owners, catalogs
	}
	id := connection(b)
	if id == "" || catalogs && owners.Client.CredentialConnectionID() != id {
		return owners, catalogs
	}
	statusGrant, statusID := owners.Grant, owners.Client.CredentialConnectionID
	owners.SSHFilesOnly = true
	if owners.Round == nil {
		owners.Round = &checkRound{}
	}
	round := owners.Round
	live := func() bool {
		return round.once("ssh-keys", func() bool { return current(b, "ssh-keys") == grant && connection(b) == id })
	}
	owners.Grant = func(pin accountBinding, ns string) string {
		if pin == b {
			if ns == "ssh-keys" && live() {
				return grant
			}
			if catalogs && ns == "sign-ins" {
				return statusGrant(pin, ns)
			}
		}
		return ""
	}
	owners.Client = managedCredentialOwner{
		Generation: id,
		ConnectionID: func() string {
			if live() || catalogs && statusID() == id {
				return id
			}
			return ""
		},
		Request: func(context.Context, string, string, string, []byte) (int, []byte, error) {
			return 0, nil, accountUnavailable
		},
	}
	return owners, true
}

func managedSigninBindings(ctx context.Context, b accountBinding, current func(accountBinding, string) string,
	acquire func(accountBinding, string) pairedStatusOwner, providers nativeProviderCatalogs, local nativeLocalCatalogs) (credentialBindings, bool) {
	if ctx == nil || ctx.Done() == nil || ctx.Err() != nil || !b.Allowed || current == nil || acquire == nil {
		return credentialBindings{}, false
	}
	generation := current(b, "sign-ins")
	if generation == "" {
		return credentialBindings{}, false
	}
	owner := acquire(b, generation)
	s := newPairedSignins(ctx, b, owner, current)
	// Consent may have changed while the channel was being acquired.
	if s == nil || s.port.grant != generation {
		return credentialBindings{}, false
	}
	s.providers, s.local, s.round = providers, local, &checkRound{}
	grant := func(pin accountBinding, ns string) string {
		// pairedStatusSDK.Current checks the pinned grant and owner together.
		if ns != "sign-ins" || pin != b || !s.current() {
			return ""
		}
		return generation
	}
	if grant(b, "sign-ins") == "" {
		return credentialBindings{}, false
	}
	oauth := func(ctx context.Context, pin accountBinding, g, connection string) ([]signinRecord, error) {
		if g == "" || grant(pin, "sign-ins") != g {
			return nil, accountUnavailable
		}
		rows, err := s.oauthStatus(ctx, pin, g, connection)
		if err != nil || grant(pin, "sign-ins") != g {
			return nil, accountUnavailable
		}
		return rows, nil
	}
	return credentialBindings{Client: s.client, Grant: grant, Status: s.catalogPort(grant), OAuthStatus: oauth, Round: s.round}, true
}

var activationSerial atomic.Uint64

func init() { loginActivated, syncRenewing = activateManaged, loginRenewing }

// The parent supplies the registration, independently of the Account service.
func activationRegistration() string {
	var buf [1024]C.char
	if C.och_has(13) != 1 {
		return ""
	}
	n := C.ocrb_read(&buf[0], 1024)
	if n == 0 || n >= 1024 {
		return ""
	}
	return C.GoStringN(&buf[0], C.int(n))
}

func (a *activation) Binding() accountBinding { return a.binding }

// The sender ends with the confirmed Account lease, like everything else here.
func (a *activation) SenderExpiry() int64 { return a.confirmed + loginWindowMS }
func (a *activation) Current() bool {
	if !a.loginSession.Current() {
		return false
	}
	// Blood admits only the unmanaged-policy default. A newly installed
	// policy, including one we cannot read, invalidates the grant immediately.
	_, policy := os.Lstat(plat.Policy)
	dir, err := os.Lstat(a.config)
	if !os.IsNotExist(policy) || err != nil || !os.SameFile(dir, a.info) || dir.Mode() != os.ModeDir|0700 ||
		a.registration != activationRegistration() {
		a.Lock()
		return false
	}
	return a.ctx.Err() == nil
}
func (a *activation) SyncProfile(b accountBinding) string {
	if b != a.Binding() || !b.Allowed || !b.Secrets || !a.Current() ||
		C.och_stores_ready(C.uint64_t(b.Dev), C.uint64_t(b.Inode)) != 1 {
		return ""
	}
	return a.profile
}

func (a *activation) SyncDirectory() string {
	if !a.Current() {
		return ""
	}
	return a.config
}
func (a *activation) PageGrant(client string) (pageGrant, bool) {
	return clientPageGrant(a, a.profile, client)
}

// The person who starts the server selects the pair, and server/image.blood
// reduces both to origins. A link relay or a profile setting is never an
// audience for the device credential. The public service has one relay unless
// the launch names another.
func accountPagesPair(api, relay string) bool {
	u, err := url.Parse(relay)
	return api != "" && err == nil && u.Scheme == "https" && u.Host != "" && relay == "https://"+u.Host
}

func accountPagesRoute(method, path string) bool {
	if method == "POST" && (path == "/a" || path == "/a/states") || method == "GET" && path == "/a/inbox" {
		return true
	}
	tail, ok := strings.CutPrefix(path, "/a/")
	id, action, nested := strings.Cut(tail, "/")
	if !ok || len(id) != 22 || len(pageBytes(id)) != 16 {
		return false
	}
	return method == "GET" && !nested || method == "POST" && (action == "answer" || action == "close")
}

func (a *activation) Relay(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	b := a.Binding()
	if !accountPagesPair(b.API, b.Relay) || b.API != a.b.API || b.Relay != a.b.Relay ||
		b.Device == "" || b.Device != a.b.Device || b.Account != a.b.Account || !loginToken.MatchString(a.token) ||
		!accountPagesRoute(method, path) || !a.Current() {
		return 0, nil, accountUnavailable
	}
	return loginSend(ctx, b.Relay, a.token, method, path, body, "application/json")
}

func activateManaged(s *loginSession) (func(), bool) {
	reg := activationRegistration()
	if s.localConfig != "" {
		if reg != "" || C.och_has(13) == 1 || s.b.Secrets || !s.Current() || !filepath.IsAbs(s.localConfig) {
			return nil, false
		}
		config := s.localConfig
		canonical, err := filepath.EvalSymlinks(config)
		if err != nil || canonical != config {
			return nil, false
		}
		info, err := os.Lstat(config)
		if err != nil {
			return nil, false
		}
		a := &activation{loginSession: s, binding: s.b, config: config, info: info}
		return a.subscribe()
	}
	r := strings.Split(reg, "\t")
	if len(r) != 6 || len(r[0]) != 32 || r[1] == "" || r[2] == "" || r[3] != "opencode" || r[4] != "" || r[5] == "0" ||
		!s.Current() || !loginToken.MatchString(s.token) || s.b.Epoch == 0 || s.space.Pin.Seq == 0 ||
		s.space.Pin.Digest != s.b.Digest || s.members[s.b.Device].Sign == nil {
		return nil, false
	}
	config := filepath.Join(filepath.Dir(s.profile), "opencode")
	info, err := os.Lstat(config)
	if err != nil {
		return nil, false
	}
	a := &activation{loginSession: s, binding: s.b, registration: reg, config: config, info: info}
	a.binding.Generation = r[0]
	if !a.Current() {
		return nil, false
	}
	var members []map[string]any
	for id := range s.members {
		if slices.Contains(s.devices, id) {
			members = append(members, map[string]any{"id": id, "revoked": false})
		}
	}
	b := a.binding
	serial := activationSerial.Add(1)
	a.observation = pageJSON(map[string]any{"instance": r[1], "revision": serial, "unlocked": map[string]any{
		"generation": r[0], "launch_instance": r[1], "account_instance": b.Machine, "access_epoch": b.Epoch,
		"api": b.API, "account": b.Account, "incarnation": b.Incarnation, "seq": s.space.Pin.Seq,
		"accounts_sha256": hex.EncodeToString(pageBytes(s.snapshot.accounts)),
		"keys_sha256":     hex.EncodeToString(pageBytes(s.snapshot.keys)),
		"keys":            map[string]any{"device": b.Device, "head": b.Digest, "devices": members},
	}})
	if serial == 0 || len(a.observation) == 0 || len(a.observation) >= 65536 {
		return nil, false
	}
	closeLease, ok := a.subscribe()
	if ok {
		context.AfterFunc(a.ctx, a.consent.close)
	}
	return closeLease, ok
}

// Expose the session material and checked directory, without the supervisor's
// credential, task, page or extension interfaces.
type localSyncSource struct {
	*loginSession
	owner *activation
}

func (s localSyncSource) Current() bool         { return s.owner.Current() }
func (s localSyncSource) SyncDirectory() string { return s.owner.SyncDirectory() }

// Project only the interfaces used by addressed Pages. In particular a
// local login cannot attest a remote client or mint a client PageGrant.
type localPagesSource struct {
	accountSource
	accountRelaySource
	pageContactSource
}

func (localPagesSource) SyncKey() ([]byte, bool) { return nil, false }

func (s localPagesSource) Request(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	u, err := url.ParseRequestURI(path)
	if err != nil || method != "GET" || len(body) != 0 {
		return 0, nil, accountUnavailable
	}
	id := strings.TrimSuffix(strings.TrimPrefix(u.Path, "/v1/people/"), "/heads")
	if path != "/v1/account" &&
		!(u.Path == "/v1/people" && pageEmail.MatchString(u.Query().Get("email"))) &&
		!(pageAccountID.MatchString(id) && path == "/v1/people/"+id+"/heads?after=0") {
		return 0, nil, accountUnavailable
	}
	return s.accountSource.Request(ctx, method, path, body)
}

func (a *activation) publishLocal() (func(), bool) {
	s := a.loginSession
	if s.localConfig == "" || s.b.Secrets || !loginToken.MatchString(s.token) ||
		s.b.Epoch == 0 || s.space.Pin.Seq == 0 || s.space.Pin.Digest != s.b.Digest ||
		s.members[s.b.Device].Sign == nil || !slices.Contains(s.devices, s.b.Device) {
		return nil, false
	}
	syncClose, ok := activateLease(&localSyncActive, localSyncSource{s, a})
	if !ok {
		return nil, false
	}
	pagesClose, ok := activateLease(&localPagesActive, localPagesSource{a, a, a})
	if !ok {
		syncClose()
		return nil, false
	}
	return func() { pagesClose(); syncClose() }, true
}

func (a *activation) subscribe() (func(), bool) {
	channel := a.channel
	a.channel = nil
	if channel == nil {
		var status int
		channel, status = loginDial(a.ctx, a.b.API, a.token)
		a.outage = channel == nil && (status == 0 || loginUnavailable(status))
	}
	if channel == nil {
		return nil, false
	}
	stop := channel.stop
	if !a.Current() {
		stop()
		return nil, false
	}
	withdraw := func() {}
	var revoke func()
	var ok bool
	if a.localConfig == "" {
		withdraw, ok = a.offer()
		if !ok {
			stop()
			return nil, false
		}
		revoke, ok = accountActivate(a)
	} else {
		revoke, ok = a.publishLocal()
	}
	if !ok {
		withdraw()
		stop()
		return nil, false
	}
	closeLease := sync.OnceFunc(func() { revoke(); a.Lock(); withdraw(); stop() })
	context.AfterFunc(a.ctx, closeLease)
	// Never treat a stream as live indefinitely. Nothing moves this limit.
	// Ask for the next lease early, so that this one still holds meanwhile.
	limit := time.AfterFunc(120*time.Second, closeLease)
	renew := func() { a.renew.Store(true) }
	early := time.AfterFunc(90*time.Second, renew)
	// No notifications may be silently dropped. Reacquire heartbeat and
	// signed membership after any message or channel loss.
	go func() {
		defer limit.Stop()
		defer early.Stop()
		channel.listen(renew)
		closeLease()
	}()
	return closeLease, true
}

// The parent accepts a fresh lifetime only from this generation's private
// event socket. Closing the writer retires the policy observation as well.
func (a *activation) offer() (func(), bool) {
	lifetime := offerLifetime(a.binding.Generation)
	if lifetime == nil {
		return nil, false
	}
	if !a.Current() {
		lifetime.Close()
		return nil, false
	}
	return func() { lifetime.Close() }, true
}

//export oc_login_observation
func oc_login_observation(out *C.char, size C.uint64_t) C.uint64_t {
	l, ok := accountAcquire()
	if !ok {
		return 0
	}
	defer l.Close()
	a, ok := l.g.source.(*activation)
	if !ok || !l.Current() {
		return 0
	}
	if out == nil {
		return 1
	}
	row := a.observation
	if client := senderClient(a.binding); client != "" {
		row = append([]byte(`{"scheduleClient":"`+client+`",`), row[1:]...)
	}
	n := len(row)
	if uint64(size) <= uint64(n) {
		return 0
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), n), row)
	if !l.Current() {
		return 0
	}
	return C.uint64_t(n)
}
