package main

// #include <stdint.h>
import "C"

import (
	"cmp"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/json"
	"math/big"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unsafe"
)

// The account's own list of machines and the grant to connect to one of them.
// Both ask the Account service, so loginMu is held only while the signed-in
// account is copied and never during a request.
type machineAsk struct {
	loginWire
	Account, Instance, Device, Grant string
	Proof                            struct {
		DeviceID, Nonce, Sig string
		At                   int64
	}
	Push accountPush
}

type machineAccount struct {
	files              loginFiles
	api, token         string
	account, device    string
	instance           string
	session            *loginSession
	keyspace, incarnat string
	members            map[string][]byte
	phonesVersion      *string
}

type machineJWK struct {
	Kty string `json:"kty"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
}

type machineRoute struct {
	Kind     string      `json:"kind"`
	URL      string      `json:"url,omitempty"`
	RelayURL string      `json:"relayUrl,omitempty"`
	ServerID string      `json:"serverId,omitempty"`
	Key      *machineJWK `json:"hostEncPubJwk,omitempty"`
}

type machineEntry struct {
	ID       string         `json:"id"`
	Instance *string        `json:"instanceId"`
	Server   *string        `json:"serverId"`
	Name     string         `json:"name"`
	Surface  string         `json:"surface"`
	Online   bool           `json:"online"`
	Current  bool           `json:"current"`
	Seen     int64          `json:"-"`
	Routes   []machineRoute `json:"routes"`
}

type machineInstance struct {
	ID, Name, DeviceID string
	Online             bool
	LastSeenAt         int64
	RelayServerID      *string
	Endpoints          json.RawMessage
}

type machineEndpoints struct {
	LanURL, LanSig string
	RelayRoute     *struct {
		RelayURL, Sig string
		HostEncPubJwk machineJWK
	}
}

type machineDevice struct {
	ID, Kind   string
	Name       *string
	Model      *string
	Platform   *string
	LastSeenAt *int64
}

// The lease main asks for: a heartbeat the service confirmed within seven days.
func machineLease(row loginRecord, now int64) bool {
	var m struct{ LastHeartbeatAt, AccessEpoch *int64 }
	return json.Unmarshal(row.Machine, &m) == nil && m.LastHeartbeatAt != nil && m.AccessEpoch != nil &&
		now-*m.LastHeartbeatAt <= loginWindowMS
}

func machineOwner(q machineAsk) (*machineAccount, bool) {
	loginMu.Lock()
	defer loginMu.Unlock()
	o := loginHost
	if o == nil {
		if o = loginLoad(q.loginWire); o == nil {
			return nil, false
		}
	} else if strings.HasPrefix(q.Op, "push") && !o.files.current() {
		// Another process changed the account. Notices follow the file.
		if o = loginLoad(q.loginWire); o == nil {
			return nil, false
		}
	}
	if q.API != o.api || q.Path != o.files.path || q.Dev != o.files.dev || q.Inode != o.files.ino || !o.files.current() {
		return nil, false
	}
	if o.index < 0 || !machineLease(o.row, parityNow().UnixMilli()) {
		return nil, true
	}
	a := &machineAccount{files: o.files, api: o.api, token: o.row.Token, account: o.row.Account, device: o.row.Device}
	var machine struct {
		InstanceID         string
		PushDevicesVersion *string
	}
	if json.Unmarshal(o.row.Machine, &machine) == nil {
		a.instance, a.phonesVersion = machine.InstanceID, machine.PushDevicesVersion
	}
	if s := o.live(); s != nil {
		a.session, a.keyspace, a.incarnat = s, s.b.Keyspace, s.b.Incarnation
		a.members = make(map[string][]byte)
		for _, member := range s.directory {
			if member.Revoked == nil {
				a.members[member.ID] = pageBytes(member.Sign)
			}
		}
	}
	return a, true
}

// Still signed in to the same account on this device. A heartbeat may have
// rewritten the file meanwhile, so compare the row and not the file's hash.
func (a *machineAccount) current() bool { return a.account != "" && a.holds() }

func (a *machineAccount) holds() bool {
	d := a.files.directory()
	if d == nil {
		return false
	}
	defer d.Close()
	raw, ok := loginRead(d, loginAccounts)
	defer clear(raw)
	var store loginStore
	if !ok || !loginUnique(raw) || json.Unmarshal(raw, &store) != nil {
		return false
	}
	for _, item := range store.Accounts {
		var row loginRecord
		if json.Unmarshal(item, &row) == nil && row.API == a.api && (a.account == "" || row.Account == a.account) && row.Token == a.token {
			return true
		}
	}
	return false
}

// WebCrypto hashes the message once more and writes a fixed-width r || s.
func machineVerify(point, sig, message []byte) bool {
	x, y := elliptic.Unmarshal(elliptic.P256(), point)
	return x != nil && ecdsa.Verify(&ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}, pageHash(message),
		new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:]))
}

func (a *machineAccount) signed(device, sig, purpose string, fields ...string) bool {
	key := a.members[device]
	raw := pageBytes(sig)
	if len(key) != 65 || len(raw) != 64 {
		return false
	}
	message := pageAAD(append([]string{loginLabel + purpose, a.keyspace, a.incarnat}, fields...)...)
	return machineVerify(key, raw, pageHash(message))
}

// Only an address signed by that machine's own account key is ever dialled.
// The service, which stores the list, could name an address of its choice.
func (a *machineAccount) routes(i machineInstance) []machineRoute {
	routes := []machineRoute{}
	var e machineEndpoints
	if a.session == nil || json.Unmarshal(i.Endpoints, &e) != nil {
		return routes
	}
	if e.LanURL != "" && a.signed(i.DeviceID, e.LanSig, "direct route", i.ID, i.DeviceID, e.LanURL) {
		routes = append(routes, machineRoute{Kind: "direct", URL: e.LanURL})
	}
	if r := e.RelayRoute; r != nil && i.RelayServerID != nil &&
		a.signed(i.DeviceID, r.Sig, "relay route", i.ID, i.DeviceID, *i.RelayServerID, r.RelayURL, string(pageJSON(r.HostEncPubJwk))) {
		key := r.HostEncPubJwk
		routes = append(routes, machineRoute{Kind: "relay", RelayURL: r.RelayURL, ServerID: *i.RelayServerID, Key: &key})
	}
	return routes
}

// Nil means that the service did not answer with a whole list. It never turns
// into an empty one.
func (a *machineAccount) list(ctx context.Context) ([]machineEntry, string) {
	var instances struct{ Instances []machineInstance }
	var devices struct{ Devices []machineDevice }
	for path, target := range map[string]any{"/v1/instances": &instances, "/v1/devices": &devices} {
		status, raw, err := loginHTTP(ctx, a.api, a.token, "GET", path, nil)
		if err == nil && status == 401 {
			return nil, "not_signed_in"
		}
		if err != nil || status != 200 || !loginUnique(raw) || json.Unmarshal(raw, target) != nil {
			return nil, "unreachable"
		}
	}
	if instances.Instances == nil || devices.Devices == nil {
		return nil, "unreachable"
	}
	byDevice := make(map[string]machineInstance)
	for _, i := range instances.Instances {
		if i.ID == "" || i.DeviceID == "" {
			return nil, "unreachable"
		}
		byDevice[i.DeviceID] = i
	}
	now := parityNow().Unix()
	entries := []machineEntry{}
	for _, d := range devices.Devices {
		if d.ID == "" {
			return nil, "unreachable"
		}
		e := machineEntry{ID: d.ID, Name: d.Kind, Surface: "server", Current: d.ID == a.device, Routes: []machineRoute{}}
		if slices.Contains([]string{"desktop", "mobile", "browser"}, d.Kind) {
			e.Surface = d.Kind
		}
		for _, name := range []*string{d.Platform, d.Model, d.Name} {
			if name != nil {
				e.Name = *name
			}
		}
		if d.LastSeenAt != nil {
			e.Seen, e.Online = *d.LastSeenAt, now-*d.LastSeenAt < 15*60
		}
		if i, ok := byDevice[d.ID]; ok {
			delete(byDevice, d.ID)
			e.Instance, e.Server, e.Name, e.Online, e.Seen = &i.ID, i.RelayServerID, i.Name, i.Online, i.LastSeenAt
			e.Routes = a.routes(i)
		}
		entries = append(entries, e)
	}
	order := func(v bool) int {
		if v {
			return 0
		}
		return 1
	}
	slices.SortStableFunc(entries, func(x, y machineEntry) int {
		return cmp.Or(cmp.Compare(order(x.Instance != nil), order(y.Instance != nil)),
			cmp.Compare(order(x.Online), order(y.Online)), cmp.Compare(y.Seen, x.Seen))
	})
	return entries, "ok"
}

// The proof is made after the grant and with the session that is live then, so
// a sign-out or a lost key in between leaves a grant nobody can redeem.
func (a *machineAccount) grant(ctx context.Context, instance, device string) map[string]any {
	if a.session == nil {
		return map[string]any{"status": "needs_enrolment"}
	}
	status, raw, err := loginHTTP(ctx, a.api, a.token, "POST", "/v1/connect-grants", pageJSON(map[string]string{"instanceId": instance}))
	defer clear(raw)
	if err != nil || status == 429 || status >= 500 {
		return map[string]any{"status": "unreachable"}
	}
	if status == 401 {
		return map[string]any{"status": "not_signed_in"}
	}
	var issued struct{ Grant string }
	if status != 200 || !loginUnique(raw) || json.Unmarshal(raw, &issued) != nil ||
		!strings.HasPrefix(issued.Grant, "oc_grant_") || len(issued.Grant) > 128 {
		return map[string]any{"status": "rejected"}
	}
	nonce, at := page64(pageRandom(16)), parityNow().UnixMilli()
	digest := pageHash(pageAAD(loginLabel+"connect", a.keyspace, a.incarnat, issued.Grant, instance, device, a.device, nonce, strconv.FormatInt(at, 10)))
	sig, ok := a.session.Sign(digest)
	if !ok {
		return map[string]any{"status": "needs_enrolment"}
	}
	return map[string]any{"status": "ok", "grant": issued.Grant,
		"proof": map[string]any{"deviceId": a.device, "nonce": nonce, "at": at, "sig": page64(sig)}}
}

// The members as the service lists them now, on top of the head pinned here. A
// device removed a minute ago is refused, and one that just joined is known.
func (a *machineAccount) refresh(ctx context.Context) bool {
	l := browserLeaseNow()
	if l != nil && l.token == a.token {
		if members, _ := l.read(ctx); members != nil {
			a.keyspace, a.incarnat, a.members = members.Keyspace, members.Incarnation, map[string][]byte{}
			for _, member := range members.Devices {
				if !member.Revoked {
					a.members[member.ID] = pageBytes(member.Sign)
				}
			}
			return true
		}
	}
	return a.session != nil
}

// The other side of grant: who asks to use this machine. The service names the
// account and the device, and the device's own key has to prove the rest.
func (a *machineAccount) verify(ctx context.Context, q machineAsk) map[string]any {
	status, raw, err := loginHTTP(ctx, a.api, a.token, "POST", "/v1/connect-grants/verify", pageJSON(map[string]string{"grant": q.Grant}))
	defer clear(raw)
	if err != nil || status == 429 || status >= 500 {
		return map[string]any{"status": "unreachable"}
	}
	var failure struct{ Error string }
	if status == 401 && json.Unmarshal(raw, &failure) == nil && failure.Error == "token_revoked" {
		return map[string]any{"status": "not_signed_in"}
	}
	var v struct {
		Account struct{ ID string }
		Device  struct {
			ID, Kind       string
			Name, Platform *string
		}
		Access string
	}
	if status != 200 || len(raw) > 65536 || !loginUnique(raw) || json.Unmarshal(raw, &v) != nil || v.Account.ID != a.account || v.Device.ID == "" {
		return map[string]any{"status": "rejected"}
	}
	refused := func(code string) map[string]any { return map[string]any{"status": "refused", "code": code} }
	if !a.refresh(ctx) {
		return refused("machine_not_enrolled")
	}
	if a.instance == "" || q.Proof.DeviceID != v.Device.ID {
		return refused("bad_proof")
	}
	key := a.members[v.Device.ID]
	if len(key) != 65 {
		return refused("device_not_member")
	}
	req := registryRequest{Grant: q.Grant, Proof: q.Proof}
	if !registryProof(accountBinding{Keyspace: a.keyspace, Incarnation: a.incarnat, Device: a.device}, req, key, a.instance) {
		return refused("bad_proof")
	}
	browserVouched(a.account, v.Device.ID)
	answer := map[string]any{"status": "ok", "account": v.Account.ID, "device": v.Device.ID, "kind": v.Device.Kind, "access": v.Access, "name": "", "platform": ""}
	if v.Device.Name != nil {
		answer["name"] = *v.Device.Name
	}
	if v.Device.Platform != nil {
		answer["platform"] = *v.Device.Platform
	}
	return answer
}

// Which instance of the account a server is, as the last lists said.
var machineCalls = struct {
	sync.Mutex
	ask       machineAsk
	instances map[string]string
}{instances: make(map[string]string)}

func init() { callMachine = machineWake }

func machineWake(server string) {
	machineCalls.Lock()
	q, instance := machineCalls.ask, machineCalls.instances[server]
	machineCalls.Unlock()
	if instance == "" {
		return
	}
	q.Op, q.Instance = "wake", instance
	machineExchange(q)
}

func machineExchange(q machineAsk) any {
	setLoginProxy(q.Proxy)
	setLoginVersion(q.Version)
	a, ok := machineOwner(q)
	if !ok {
		return nil
	}
	if a == nil {
		return map[string]any{"status": "not_signed_in"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var answer map[string]any
	switch q.Op {
	case "machines":
		entries, status := a.list(ctx)
		machineCalls.Lock()
		machineCalls.ask = machineAsk{loginWire: q.loginWire}
		for _, entry := range entries {
			if entry.Server != nil && entry.Instance != nil {
				machineCalls.instances[*entry.Server] = *entry.Instance
			}
		}
		machineCalls.Unlock()
		answer = map[string]any{"status": status, "account": a.account, "ready": a.session != nil, "machines": entries}
	case "connect":
		// The account a machine was listed for, not whichever is signed in now.
		if q.Account != a.account {
			return map[string]any{"status": "not_signed_in"}
		}
		if !pageAccountID.MatchString(q.Instance) || !pageDeviceID.MatchString(q.Device) {
			return nil
		}
		answer = a.grant(ctx, q.Instance, q.Device)
	case "verify":
		if !strings.HasPrefix(q.Grant, "oc_grant_") || len(q.Grant) <= 9 || len(q.Grant) > 128 {
			return nil
		}
		answer = a.verify(ctx, q)
	// A notice that went out stays delivered, whatever happens to the account.
	case "push":
		return map[string]any{"status": "ok", "delivered": a.notify(ctx, q.Push)}
	case "push-clear":
		a.unnotify(ctx, q.Push)
		return map[string]any{"status": "ok"}
	case "wake":
		if !pageAccountID.MatchString(q.Instance) {
			return nil
		}
		status, _, err := loginHTTP(ctx, a.api, a.token, "POST", "/v1/instances/"+url.PathEscape(q.Instance)+"/wake", nil)
		answer = map[string]any{"status": "unknown"}
		if err != nil {
			answer["status"] = "unreachable"
		} else if status == 202 {
			answer["status"] = "ok"
		}
	default:
		return nil
	}
	// Signed out or switched to another account while the service answered.
	if !a.current() {
		return map[string]any{"status": "not_signed_in"}
	}
	return answer
}

//export oc_account_machines
func oc_account_machines(input *C.char, n C.uint64_t, out *C.char, limit C.uint64_t) (result C.uint64_t) {
	defer func() {
		if recover() != nil {
			result = 0
		}
	}()
	if n > 65536 || limit > 1048576 {
		return 0
	}
	var q machineAsk
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), &q) != nil {
		return 0
	}
	answer := machineExchange(q)
	if answer == nil {
		return 0
	}
	raw := pageJSON(answer)
	defer clear(raw)
	if len(raw) == 0 || len(raw) > int(limit) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), raw))
}
