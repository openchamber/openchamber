package main

import (
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

// contracts.ts: one kind of data on this machine.
type acctLocal struct{ key, scope, fingerprint string }
type acctListing struct {
	scopes                  map[string]bool
	items                   []acctLocal
	incomplete, deletedKeys []string
	skipped                 []acctTitle
}
type acctOp struct {
	key, scope string
	item       *syncItem // nil deletes
	expected   *string
}
type acctResult struct {
	key, result, reason string
	revision            *string
}
type acctSide struct {
	item   *syncItem
	t      int64
	device string
}
type acctMerge struct {
	key           string
	base          *syncItem
	local, remote acctSide
}
type acctMerged struct {
	take    string // local, remote, merged, conflict
	item    *syncItem
	regions int
}
type acctAdapter struct {
	ns        string
	idle      bool
	delay     time.Duration
	hashOnly  bool // keepBase: 'hash'
	pad       bool
	scopeOf   func(string) string
	titleOf   func(string) string
	list      func() acctListing
	read      func(string) (*syncItem, string)
	apply     func([]acctOp) []acctResult
	merge     func(acctMerge) acctMerged
	print     func() string // changes when the data here does
	snapshot  func(string)
	isDefault func(*syncItem) bool
	bound     func() []string
	missing   func() []any
	resolve   func(key, text, expected string) bool
	replicaOf func(string) bool
	replica   func(string) (*syncItem, string)
	recorded  func(string) bool
	forget    func([]string)
	release   func()
}

var acctSecretSpaces = map[string]bool{"secrets": true, "ssh-keys": true}

type acctEngine struct {
	r        *acctRuntime
	keys     *acctAccess
	wire     *acctTransport
	codec    *acctCodec
	states   acctStates
	adapters acctMap[*acctAdapter]
	board    *acctBoard
	queue    <-chan struct{}
	rounds   int
	skips    map[string][]acctTitle
	retried  map[string]bool
	restored map[string]bool
	touched  map[string]map[string]bool
}

func (r *acctRuntime) newEngine(keys *acctAccess, wire *acctTransport, adapters []*acctAdapter) *acctEngine {
	e := &acctEngine{r: r, keys: keys, wire: wire, codec: keys.codec(), states: acctStatesOf(r.dir, keys.space), board: &acctBoard{r: r},
		skips: map[string][]acctTitle{}, retried: map[string]bool{}, restored: map[string]bool{}, touched: map[string]map[string]bool{}}
	for _, a := range adapters {
		e.adapters.set(a.ns, a)
		e.board.rows.set(a.ns, acctBlank())
	}
	return e
}

func (e *acctEngine) enqueue(task func()) {
	before, done := e.queue, make(chan struct{})
	e.queue = done
	defer close(done)
	e.r.wait(before)
	task()
}
func (e *acctEngine) drain() { e.enqueue(func() {}) }

const failInc = "incarnation"

func (e *acctEngine) load() *acctEngineState {
	if state := e.states.engine(); state != nil {
		if state.Inc != e.keys.inc {
			acctThrow(failInc, "incarnation-changed", "The account storage was reset; this device keeps its data and has to join again")
		}
		return state
	}
	state := &acctEngineState{Device: e.keys.device, Inc: e.keys.inc, HashKey: page64(pageRandom(32)), First: map[string]acctChoice{}}
	e.states.saveEngine(state)
	return state
}

func (e *acctEngine) gate(a *acctAdapter) string {
	policy := e.r.syncPolicy()
	if !policy.sync || acctSecretSpaces[a.ns] && !policy.secrets {
		return "blocked-by-policy"
	}
	if !e.r.kindEnabled(a.ns) {
		return "disabled"
	}
	return ""
}

func (a *acctAdapter) isReplica(key string) bool  { return a.replicaOf != nil && a.replicaOf(key) }
func (a *acctAdapter) isRecorded(key string) bool { return a.recorded != nil && a.recorded(key) }

func acctDeleting(item *acctItem) bool {
	return item != nil && item.Local == nil && item.Remote != nil && !item.Remote.Deleted
}
func acctSame(a, b *string) bool { return a == nil && b == nil || a != nil && b != nil && *a == *b }
func acctHashOf(key string, item *syncItem) *string {
	if item == nil {
		return nil
	}
	hash := acctItemHash(key, item)
	return &hash
}
func acctHighest(item *acctItem) *acctRemote {
	if item.Pending == nil {
		return item.Remote
	}
	if item.Remote == nil || item.Pending.Q > item.Remote.Q {
		return item.Pending
	}
	return item.Remote
}
func acctReserved(key string) bool { return strings.HasPrefix(key, "$") }

func (e *acctEngine) writeBase(a *acctAdapter, key, hashKey string, state *acctItem, item *syncItem) {
	if e.touched[a.ns] == nil {
		e.touched[a.ns] = map[string]bool{}
	}
	e.touched[a.ns][state.OID] = true
	if item != nil && !a.hashOnly && !a.isReplica(key) {
		acctDurable(e.states.basePath(a.ns, state.OID, acctItemHash(hashKey, item)), acctStore(item))
	}
}
func (e *acctEngine) save(a *acctAdapter, state *acctState) {
	e.states.saveSpace(a.ns, state)
	touched := e.touched[a.ns]
	delete(e.touched, a.ns)
	if len(touched) == 0 {
		return
	}
	keep := map[string]*string{}
	for key, item := range state.items.m {
		if !a.hashOnly && !a.isReplica(key) {
			keep[item.OID] = item.Base
		}
	}
	e.states.pruneBases(a.ns, touched, keep)
}

// remote.ts.
type acctObject struct {
	key, oid   string
	envelope   []byte
	item       *syncItem
	record     acctRemote
	schema     uint32
	retirement bool
}
type acctPulled struct {
	objects  acctMap[*acctObject]
	cursor   uint64
	rejected []acctRejection
	snapshot map[string]bool
	retired  *bool
}

func acctRetirement(h syncHeader) bool {
	var meta map[string]any
	return h.Delete && acctUnmarshal(h.Meta, &meta) && meta["retired"] == true
}

func (e *acctEngine) pages(ns string, since uint64, fallback bool) (items []acctWire, cursor uint64, snapshot map[string]bool) {
	f := acctTry(func() {
		cursor = since
		for {
			page := e.wire.pull(ns, cursor)
			items = append(items, page.items...)
			if page.through <= cursor && page.through < page.version {
				acctSyncFail("bad_response", "Pull page did not advance")
			}
			if cursor = page.through; cursor >= page.version {
				return
			}
		}
	})
	if f == nil {
		return items, cursor, nil
	}
	if !fallback || f.kind != failSync || f.code != "cursor_expired" {
		panic(f)
	}
	at := e.wire.version(ns)
	items = e.wire.snapshot(ns, at)
	snapshot = map[string]bool{}
	for _, item := range items {
		snapshot[item.OID] = true
	}
	rest, cursor, _ := e.pages(ns, at, false)
	return append(items, rest...), cursor, snapshot
}

func (e *acctEngine) pull(ns string, state *acctState, replay func(string) bool) (out acctPulled) {
	since := state.Cursor
	if replay != nil {
		since = 0
	}
	items, cursor, snapshot := e.pages(ns, since, true)
	out.cursor, out.snapshot = cursor, snapshot
	var byOID acctMap[acctWire]
	for _, item := range items {
		if old, found := byOID.m[item.OID]; !found || old.Version < item.Version {
			byOID.set(item.OID, item)
		}
	}
	type row struct {
		wire     acctWire
		envelope []byte
		acctOpened
	}
	rows := []row{}
	for _, oid := range byOID.keys {
		wire := byOID.m[oid]
		envelope := e.wire.envelope(wire)
		f := acctTry(func() { rows = append(rows, row{wire, envelope, e.codec.open(ns, oid, envelope)}) })
		if f != nil {
			if f.kind != failCore {
				panic(f)
			}
			out.rejected = append(out.rejected, acctRejection{OID: oid, Reason: "bad-ciphertext"})
		}
	}
	cutover := state.Cutover
	for _, o := range rows {
		if o.Key != "$cutover" {
			continue
		}
		if o.item != nil && o.generation == e.keys.generation() {
			if m := acctParseCutover(o.item.Body); m.Generation == e.keys.generation() {
				cutover = m
			}
		}
		break
	}
	for _, o := range rows {
		var known *acctRemote
		if item := state.items.m[o.Key]; item != nil {
			known = acctHighest(item)
		}
		reason, seen := acctAccept(o.wire.OID, o.acctOpened, e.keys.generation(), known, cutover)
		if reason != "" {
			out.rejected = append(out.rejected, acctRejection{OID: o.wire.OID, Reason: reason})
			continue
		}
		if seen && (replay == nil || !replay(o.Key)) {
			continue
		}
		if o.Key == "$state" && o.item != nil {
			var v any
			if !acctUnmarshal(o.item.Body, &v) {
				panic(fmt.Errorf("the state of %s is not JSON", ns))
			}
			if m, ok := v.(map[string]any); ok {
				if retired, ok := m["retired"].(bool); ok {
					out.retired = &retired
				}
			}
		}
		out.objects.set(o.Key, &acctObject{key: o.Key, oid: o.wire.OID, envelope: o.envelope, item: o.item, schema: o.Schema, retirement: acctRetirement(o.syncHeader),
			record: acctRemote{o.wire.Version, o.Sequence, o.digest, o.Delete, o.Time, o.Device, o.generation}})
	}
	state.Cutover = cutover
	return out
}

// push.ts.
func acctDeleteToken(keys []string) string {
	sorted := slices.Clone(keys)
	sort.Slice(sorted, func(i, j int) bool { return acctBefore(sorted[i], sorted[j]) })
	return acctRevision([]byte(strings.Join(sorted, "\x00")))
}
func acctGuarded(deletes, live int) bool {
	return deletes > 10 && float64(deletes) > float64(live)*0.3 || deletes > 100
}
func acctCommitID() string { return page64(pageRandom(18)) }

type acctPrepared struct {
	key        string
	hash       *string
	item       *syncItem
	q          uint64
	t          int64
	generation uint32
	commit     acctCommitItem
}

func acctBatches(all []acctPrepared) (out [][]acctPrepared) {
	inline := 0
	for _, item := range all {
		size := 0
		if item.commit.Body != nil {
			size = len(*item.commit.Body)
		}
		if len(out) == 0 || len(out[len(out)-1]) >= 500 || inline+size > 4<<20 {
			out, inline = append(out, []acctPrepared{item}), size
		} else {
			out[len(out)-1] = append(out[len(out)-1], item)
			inline += size
		}
	}
	return out
}

const acctItemLimit = 5_000_000

func (e *acctEngine) send(ns string, base uint64, batch []acctPrepared) uint64 {
	c := acctCommit{base, e.keys.inc, e.keys.generation(), acctCommitID(), nil}
	for _, item := range batch {
		c.Items = append(c.Items, item.commit)
	}
	return e.wire.commit(ns, c)
}

// reconcile.ts.
type acctView struct {
	key, scope string
	hash       *string
	t          int64
}
type acctDecision struct {
	kind, reason string // none, record, apply, upload, conflict, hold
	item         *syncItem
	dirty        bool
}

func (e *acctEngine) decide(a *acctAdapter, state *acctItem, local *acctView, remote *acctObject, remoteHash *string, first string, base, body func() *syncItem) acctDecision {
	var baseHash, localHash *string
	if state != nil {
		baseHash, localHash = state.Base, state.Local
	}
	if a.isReplica(keyOf(local, remote)) && state != nil {
		baseHash = nil
		if local != nil {
			baseHash = local.hash
		}
	}
	t := int64(0)
	if local != nil {
		localHash, t = local.hash, local.t
	}
	changed := !acctSame(localHash, baseHash)
	if remote != nil && remote.schema > 1 {
		return acctDecision{kind: "hold", reason: fmt.Sprintf("Written by a newer OpenChamber (schema %d)", remote.schema)}
	}
	if remote != nil && remote.retirement {
		if localHash != nil {
			return acctDecision{kind: "upload"}
		}
		return acctDecision{kind: "record"}
	}
	if remote == nil {
		if !changed || state != nil && (state.Status == "needs-update" || state.Status == "conflict") {
			return acctDecision{kind: "none"}
		}
		return acctDecision{kind: "upload"}
	}
	take := acctDecision{kind: "apply", item: remote.item}
	switch {
	case acctSame(localHash, remoteHash):
		return acctDecision{kind: "record"}
	case !changed:
		return take
	case remote.item == nil:
		return acctDecision{kind: "upload"}
	case baseHash == nil && first != "":
		if first == "account" {
			return take
		}
		return acctDecision{kind: "upload"}
	case localHash == nil:
		return take
	}
	item := body()
	if item == nil {
		return take
	}
	if a.merge != nil {
		m := a.merge(acctMerge{remote.key, base(), acctSide{item, t, e.keys.device}, acctSide{remote.item, remote.record.T, remote.record.Device}})
		switch m.take {
		case "local":
			return acctDecision{kind: "upload"}
		case "remote":
			return take
		case "merged":
			return acctDecision{kind: "apply", item: m.item, dirty: true}
		}
		return acctDecision{kind: "conflict", reason: fmt.Sprintf("%d conflicting region(s)", m.regions)}
	}
	if acctLater(t, e.keys.device, remote.record.T, remote.record.Device) {
		return acctDecision{kind: "upload"}
	}
	return take
}

func keyOf(local *acctView, remote *acctObject) string {
	if remote != nil {
		return remote.key
	}
	if local != nil {
		return local.key
	}
	return ""
}

// The local side wins: it is later, or equally late on a later device.
func acctLater(localT int64, localDevice string, remoteT int64, remoteDevice string) bool {
	return localT > remoteT || localT == remoteT && localDevice >= remoteDevice
}

type acctRead struct {
	item     *syncItem
	revision string
}

const acctHeld = "The store holding this item could not be read"

// One pass over one kind. True asks for another.
func (e *acctEngine) round(a *acctAdapter, full bool) (again bool) {
	ns := a.ns
	if gate := e.gate(a); gate != "" {
		e.board.set(ns, gate, nil)
		return false
	}
	engine := e.load()
	state := e.states.space(ns)
	stored := state != nil
	if !stored {
		state = acctNewState()
	}
	if state.Retired {
		revived := e.pull(ns, state, nil)
		if revived.retired != nil && !*revived.retired {
			e.save(a, acctNewState())
			return true
		}
		state.Cursor = revived.cursor
		e.save(a, state)
		e.board.set(ns, "retired", nil)
		return false
	}
	now := func() int64 { return int64(acctNow()) }
	journal := e.states.journal(ns)
	everything := journal != nil || e.rounds%10 == 0
	e.board.set(ns, "syncing", nil)
	liveObjects := func() (live int) {
		for _, item := range state.items.m {
			if item.Remote != nil && !item.Remote.Deleted {
				live++
			}
		}
		return live
	}

	if state.Paused == nil {
		unsent := []string{}
		for _, key := range state.items.keys {
			if item := state.items.m[key]; acctDeleting(item) && (item.Status == "dirty" || item.Status == "deferred") {
				unsent = append(unsent, key)
			}
		}
		paused := []string{}
		if acctGuarded(len(unsent), liveObjects()) && (state.Confirmed == nil || *state.Confirmed != acctDeleteToken(unsent)) {
			paused = unsent
		}
		state.Paused = &paused
		for _, key := range unsent {
			item := state.items.m[key]
			if item.Base == nil || !a.isRecorded(key) {
				continue
			}
			item.Local = item.Base
			if item.Status == "dirty" {
				item.Status = "synced"
			}
		}
		e.save(a, state)
	}
	listing := a.list()
	e.skips[ns] = listing.skipped
	listed := map[string]bool{}
	for _, item := range listing.items {
		listed[item.key] = true
	}
	complete := func(key, scope string) bool {
		if a.isRecorded(key) {
			return slices.Contains(listing.deletedKeys, key)
		}
		return !slices.Contains(listing.incomplete, key) && listing.scopes[scope]
	}
	held := func(key string) bool {
		item := state.items.m[key]
		return !a.isReplica(key) && !listed[key] && item != nil && (item.Local != nil || item.Base != nil || a.isRecorded(key) && acctDeleting(item)) &&
			!complete(key, item.Scope)
	}
	var locals acctMap[*acctView]
	type scan struct {
		fingerprint string
		revision    *string
	}
	reads, scanned := map[string]acctRead{}, acctMap[scan]{}
	readLocal := func(key string) *acctRead {
		if cached, found := reads[key]; found {
			return &cached
		}
		if local := locals.m[key]; local == nil || local.hash == nil {
			return nil
		}
		item, revision := a.read(key)
		got := acctRead{item, revision}
		reads[key] = got
		return &got
	}
	scanKey := func(key, scope, fingerprint string, force bool) {
		old := state.items.m[key]
		if !force && old != nil && old.Fingerprint != nil && *old.Fingerprint == fingerprint && old.Local != nil {
			locals.set(key, &acctView{key, scope, old.Local, old.LocalT})
			scanned.set(key, scan{fingerprint, old.Revision})
			return
		}
		delete(reads, key)
		item, revision := a.read(key)
		reads[key] = acctRead{item, revision}
		hash, t := acctHashOf(engine.HashKey, item), now()
		if old != nil && acctSame(old.Local, hash) {
			t = old.LocalT
		}
		locals.set(key, &acctView{key, scope, hash, t})
		scanned.set(key, scan{fingerprint, &revision})
	}
	scanReplica := func(key string) {
		item, revision := a.replica(key)
		delete(reads, key)
		if item != nil {
			reads[key] = acctRead{item, revision}
		}
		locals.set(key, &acctView{key, a.scopeOf(key), acctHashOf(engine.HashKey, item), now()})
	}
	for _, item := range listing.items {
		if !acctReserved(item.key) {
			scanKey(item.key, item.scope, item.fingerprint, everything)
		}
	}
	for _, key := range state.items.keys {
		item := state.items.m[key]
		if locals.has(key) || a.isReplica(key) || acctReserved(key) || item.Local == nil {
			continue
		}
		if complete(key, item.Scope) {
			locals.set(key, &acctView{key, item.Scope, nil, now()})
		}
	}

	cutoverBefore := uint32(0)
	if state.Cutover != nil {
		cutoverBefore = state.Cutover.Generation
	}
	generation := e.keys.generation()
	var replay func(string) bool
	if a.replicaOf != nil && stored && !e.restored[ns] {
		replay = a.replicaOf
	}
	pulled := e.pull(ns, state, replay)
	if e.keys.generation() != generation {
		return true
	}
	removals := acctSet{}
	if pulled.retired != nil && *pulled.retired {
		state.Retired, state.Cursor = true, pulled.cursor
		e.save(a, state)
		e.board.set(ns, "retired", nil)
		return false
	}
	for _, key := range state.items.keys {
		item := state.items.m[key]
		if pulled.objects.has(key) || item.Pending == nil || item.Status != "deferred" && item.Status != "needs-update" {
			continue
		}
		envelope := acctOptional(e.states.pendingPath(ns, item.OID))
		if len(envelope) == 0 {
			continue
		}
		o := e.codec.open(ns, item.OID, envelope)
		reason, _ := acctAccept(item.OID, o, e.keys.generation(), nil, state.Cutover)
		if reason == "not-in-cutover" && (state.Cutover == nil || state.Cutover.Generation < e.keys.generation()) {
			continue
		}
		if reason != "" || o.digest != item.Pending.Digest || o.Sequence != item.Pending.Q {
			if reason == "" {
				reason = "bad-ciphertext"
			}
			state.Rejected = append(state.Rejected, acctRejection{item.OID, reason, acctNow()})
			item.Status, item.Reason = "dirty", nil
			if acctSame(item.Local, item.Base) {
				item.Status = "synced"
			}
			removals.set(item.OID, struct{}{})
			continue
		}
		pulled.objects.set(key, &acctObject{key, item.OID, envelope, o.item, *item.Pending, o.Schema, acctRetirement(o.syncHeader)})
	}
	if pulled.snapshot != nil {
		for key, item := range state.items.m {
			if !a.isReplica(key) && (item.Status == "synced" || item.Status == "dirty") && item.Remote != nil && !item.Remote.Deleted && !pulled.snapshot[item.OID] {
				item.Status = "orphaned"
			}
		}
	}
	for _, key := range pulled.objects.keys {
		if a.isReplica(key) {
			scanReplica(key)
			continue
		}
		if local := locals.m[key]; local != nil && local.hash != nil {
			if _, found := reads[key]; !found {
				scanKey(key, local.scope, scanned.m[key].fingerprint, true)
			}
		}
	}

	choice := engine.First[ns].Choice
	if choice == "" {
		choice = engine.First["*"].Choice
	}
	overDefaults := false
	if !stored {
		hasLocal, hasRemote := false, false
		for _, local := range locals.m {
			hasLocal = hasLocal || local.hash != nil
		}
		for key, remote := range pulled.objects.m {
			hasRemote = hasRemote || remote.item != nil && !acctReserved(key)
		}
		if hasLocal && hasRemote {
			if choice == "" && !e.retried[ns] && a.isDefault != nil {
				overDefaults = true
				for _, got := range reads {
					overDefaults = overDefaults && a.isDefault(got.item)
				}
			}
			if choice == "" && (a.snapshot == nil || overDefaults) {
				choice = "account"
			}
			if choice == "" {
				e.board.set(ns, "needs-choice", nil)
				return false
			}
			if a.snapshot != nil {
				a.snapshot(filepath.Join(e.r.dir, "account-sync", "pre-sync-backup-"+itoa(int(now())), ns))
			}
		}
	}

	outgoing, applied := acctSet{}, map[string]bool{}
	imports := acctMap[string]{}
	if journal != nil {
		for _, pair := range journal.Imports {
			imports.set(pair[0], pair[1])
		}
	}
	first := ""
	if !stored {
		first = choice
	}
	decide := func(key string) acctDecision {
		remote, local, item := pulled.objects.m[key], locals.m[key], state.items.m[key]
		var remoteHash *string
		if remote != nil {
			remoteHash = acctHashOf(engine.HashKey, remote.item)
		}
		if remoteHash != nil && slices.Contains(listing.deletedKeys, key) && (local == nil || local.hash == nil) && imports.has(key) && imports.m[key] == *remoteHash {
			return acctDecision{kind: "upload"}
		}
		return e.decide(a, item, local, remote, remoteHash, first, func() *syncItem { return e.states.base(ns, state.items.m[key], engine.HashKey) }, func() *syncItem {
			if got := readLocal(key); got != nil {
				return got.item
			}
			return nil
		})
	}
	hold := func(item *acctItem, remote *acctObject, status, reason string) {
		record := remote.record
		item.Pending, item.Status, item.Reason = &record, status, &reason
		acctDurable(e.states.pendingPath(ns, item.OID), remote.envelope)
		removals.drop(item.OID)
	}

	pending := acctSet{}
	for _, key := range append(slices.Clone(locals.keys), pulled.objects.keys...) {
		if !acctReserved(key) {
			pending.set(key, struct{}{})
		}
	}
	for _, key := range state.items.keys {
		if item := state.items.m[key]; !a.isReplica(key) && (item.Status == "dirty" || item.Status == "orphaned") {
			pending.set(key, struct{}{})
		}
	}
	const passes = 3
	for pass := 0; pass < passes && len(pending.keys) > 0; pass++ {
		type plan struct {
			remote *acctObject
			item   *syncItem
			dirty  bool
		}
		ops, plans := []acctOp{}, map[string]plan{}
		for _, key := range pending.keys {
			d := decide(key)
			remote, local := pulled.objects.m[key], locals.m[key]
			item := state.items.m[key]
			if item == nil {
				scope := ""
				if local != nil {
					scope = local.scope
				} else {
					scope = a.scopeOf(key)
				}
				item = &acctItem{OID: e.codec.oid(ns, key), Scope: scope, Status: "synced"}
				state.items.set(key, item)
			}
			if local != nil {
				item.Local, item.LocalT = local.hash, local.t
			}
			if remote != nil && held(key) {
				hold(item, remote, "deferred", acctHeld)
				continue
			}
			var record *acctRemote
			if remote != nil {
				copied := remote.record
				record = &copied
			}
			switch d.kind {
			case "none":
				if item.Status == "dirty" || item.Status == "orphaned" {
					outgoing.set(key, struct{}{})
				}
			case "upload":
				if remote != nil {
					item.Remote = record
				}
				outgoing.set(key, struct{}{})
			case "record":
				item.Remote, item.Pending, item.Base, item.Status, item.Reason = record, nil, item.Local, "synced", nil
				e.writeBase(a, key, engine.HashKey, item, remote.item)
				removals.set(item.OID, struct{}{})
			case "conflict":
				item.Remote = record
				hold(item, remote, "conflict", d.reason)
				item.ConflictLocal = item.Local
			case "hold":
				item.Remote = record
				hold(item, remote, "needs-update", d.reason)
			case "apply":
				if d.item == nil && item.Local == nil {
					item.Remote, item.Pending, item.Base, item.Status = record, nil, nil, "synced"
					e.writeBase(a, key, engine.HashKey, item, nil)
					continue
				}
				var revision *string
				if got := readLocal(key); got != nil {
					revision = &got.revision
				}
				if d.item != nil || revision != nil {
					ops = append(ops, acctOp{key, item.Scope, d.item, revision})
				}
				plans[key] = plan{remote, d.item, d.dirty}
			}
		}
		if len(ops) == 0 {
			break
		}
		keys := []string{}
		for _, op := range ops {
			keys = append(keys, op.key)
			if body := plans[op.key].remote.item; body != nil && op.expected == nil && !slices.Contains(listing.deletedKeys, op.key) {
				imports.set(op.key, acctItemHash(engine.HashKey, body))
			}
		}
		note := func() {
			j := acctJournal{acctCommitID(), "apply", keys, acctNow(), [][2]string{}}
			for _, key := range imports.keys {
				j.Imports = append(j.Imports, [2]string{key, imports.m[key]})
			}
			e.states.saveJournal(ns, j)
		}
		note()
		var results []acctResult
		if acctSharedFiles[ns] {
			e.r.withWrites(func() { results = a.apply(ops) })
		} else {
			results = a.apply(ops)
		}
		again := false
		for _, res := range results {
			if p := plans[res.key]; p.item != nil && res.result == "applied" && imports.has(res.key) {
				if hash := acctItemHash(engine.HashKey, p.item); imports.m[res.key] != hash {
					imports.set(res.key, hash)
					again = true
				}
			}
		}
		if again {
			note()
		}
		if overDefaults && slices.ContainsFunc(results, func(res acctResult) bool { return res.result == "changed" }) {
			e.retried[ns] = true
			return true
		}
		delete(e.retried, ns)
		changed := acctSet{}
		for _, res := range results {
			p, planned := plans[res.key]
			item := state.items.m[res.key]
			if !planned || item == nil {
				continue
			}
			switch res.result {
			case "applied":
				applied[res.key] = true
				hash := acctHashOf(engine.HashKey, p.item)
				record := p.remote.record
				item.Remote, item.Pending, item.Base, item.Local, item.LocalT = &record, nil, hash, hash, now()
				item.Fingerprint, item.Revision, item.Status, item.Reason, item.ConflictLocal = nil, res.revision, "synced", nil, nil
				base := p.item
				if p.dirty {
					base = p.remote.item
					item.Base, item.Status = acctHashOf(engine.HashKey, base), "dirty"
				}
				delete(reads, res.key)
				if p.item != nil {
					revision := ""
					if res.revision != nil {
						revision = *res.revision
					}
					reads[res.key] = acctRead{p.item, revision}
				}
				e.writeBase(a, res.key, engine.HashKey, item, base)
				removals.set(item.OID, struct{}{})
				if p.dirty {
					outgoing.set(res.key, struct{}{})
				}
			case "changed":
				changed.set(res.key, struct{}{})
			default:
				hold(item, p.remote, "deferred", res.reason)
			}
		}
		for _, key := range changed.keys {
			if a.isReplica(key) {
				scanReplica(key)
				continue
			}
			scope := ""
			if local := locals.m[key]; local != nil {
				scope = local.scope
			} else {
				scope = state.items.m[key].Scope
			}
			scanKey(key, scope, "", true)
		}
		pending = changed
		if pass == passes-1 {
			for _, key := range changed.keys {
				if item, remote := state.items.m[key], pulled.objects.m[key]; item != nil && remote != nil {
					hold(item, remote, "deferred", "The local copy kept changing")
				}
			}
		}
	}

	for _, key := range scanned.keys {
		item, seen := state.items.m[key], scanned.m[key]
		if item == nil || applied[key] {
			continue
		}
		item.Fingerprint, item.Revision = nil, seen.revision
		if seen.fingerprint != "" {
			item.Fingerprint = &seen.fingerprint
		}
	}
	if full {
		for _, key := range acctReencrypt(state, cutoverBefore, e.keys.generation()) {
			if !a.isReplica(key) {
				outgoing.set(key, struct{}{})
			}
		}
	}
	for _, key := range outgoing.keys {
		if item := state.items.m[key]; item != nil && item.Status != "needs-update" && item.Status != "conflict" {
			item.Status = "dirty"
		}
	}
	state.Cursor = pulled.cursor
	for _, entry := range pulled.rejected {
		entry.At = acctNow()
		state.Rejected = append(state.Rejected, entry)
	}
	state.Rejected = state.Rejected[max(0, len(state.Rejected)-100):]
	e.save(a, state)
	for _, oid := range removals.keys {
		os.Remove(e.states.pendingPath(ns, oid))
	}
	e.states.clearJournal(ns)
	if a.forget != nil {
		gone := []string{}
		for _, key := range listing.deletedKeys {
			item := state.items.m[key]
			if item == nil || item.Remote == nil || item.Remote.Deleted || item.Local == nil && item.Base == nil && item.Status != "dirty" {
				gone = append(gone, key)
			}
		}
		a.forget(gone)
	}
	e.restored[ns] = true
	if !full {
		e.settle(ns, state)
		return false
	}
	keys := []string{}
	for _, key := range outgoing.keys {
		if !held(key) {
			keys = append(keys, key)
		}
	}
	return e.push(a, engine, state, keys, readLocal, liveObjects)
}

func (e *acctEngine) push(a *acctAdapter, engine *acctEngineState, state *acctState, keys []string, readLocal func(string) *acctRead, live func() int) bool {
	ns := a.ns
	all, deletes := []acctPrepared{}, []string{}
	for _, key := range keys {
		item := state.items.m[key]
		if item == nil || item.Status != "dirty" || a.isReplica(key) {
			continue
		}
		var body *syncItem
		if item.Local != nil {
			if got := readLocal(key); got != nil {
				body = got.item
			}
		}
		if body == nil {
			if item.Remote == nil || item.Remote.Deleted {
				item.Status = "synced"
				continue
			}
			deletes = append(deletes, key)
		}
		t := item.LocalT
		if t == 0 {
			t = int64(acctNow())
		}
		all = append(all, acctPrepared{key: key, item: body, hash: acctHashOf(engine.HashKey, body), t: t})
	}
	token := acctDeleteToken(deletes)
	before := []string{}
	if state.Paused != nil {
		for _, key := range *state.Paused {
			if acctDeleting(state.items.m[key]) {
				before = append(before, key)
			}
		}
	}
	paused := slices.ContainsFunc(deletes, func(key string) bool { return slices.Contains(before, key) })
	if (paused || acctGuarded(len(deletes), live())) && (state.Confirmed == nil || *state.Confirmed != token) {
		both := acctSetOf(append(before, deletes...)...).keys
		state.Paused = &both
		e.save(a, state)
		e.board.set(ns, "needs-confirmation", func(row *acctSpaceStatus) { row.Deletes = &acctDeletes{token, deletes} })
		return false
	}
	state.Paused = &before
	if len(all) == 0 {
		e.save(a, state)
		e.settle(ns, state)
		return false
	}
	prepared := []acctPrepared{}
	for _, entry := range all {
		item := state.items.m[entry.key]
		skip := func() {
			reason := "too-large"
			item.Status, item.Reason = "skipped", &reason
		}
		h := syncHeader{Key: entry.key, Schema: 1, Time: entry.t, Device: e.keys.device, Delete: entry.item == nil, Type: syncFileType, Meta: []byte("{}")}
		var body []byte
		if entry.item != nil {
			if body = entry.item.Body; len(body) > acctItemLimit {
				skip()
				continue
			}
			h.Type = entry.item.ContentType
			if len(entry.item.Meta) > 0 {
				h.Meta = acctJSON(entry.item.Meta)
			}
		}
		if known := acctHighest(item); known != nil {
			entry.q = known.Q
		}
		entry.q++
		h.Sequence = entry.q
		oid, envelope, generation := e.codec.seal(ns, h, body, !a.pad, a.pad)
		if len(envelope) > 6<<20 {
			skip()
			continue
		}
		entry.generation = generation
		entry.commit = e.wire.item(ns, oid, entry.item == nil, envelope)
		prepared = append(prepared, entry)
	}
	for _, batch := range acctBatches(prepared) {
		names := []string{}
		for _, entry := range batch {
			names = append(names, entry.key)
		}
		e.states.saveJournal(ns, acctJournal{Round: acctCommitID(), Phase: "commit", Keys: names, Started: acctNow()})
		version := uint64(0)
		if f := acctTry(func() { version = e.send(ns, state.Cursor, batch) }); f != nil {
			e.save(a, state)
			if f.kind == failSync && f.code == "version_conflict" {
				return true
			}
			if f.kind == failSync && (f.code == "generation_stale" || f.code == "rotation_required") {
				e.keys.refresh()
				return true
			}
			panic(f)
		}
		for _, entry := range batch {
			item := state.items.m[entry.key]
			item.Remote = &acctRemote{version, entry.q, entry.commit.Digest, entry.commit.Deleted, entry.t, e.keys.device, entry.generation}
			item.Pending, item.Base, item.Status, item.Reason, item.ConflictLocal = nil, entry.hash, "synced", nil, nil
			e.writeBase(a, entry.key, engine.HashKey, item, entry.item)
		}
		state.Cursor, state.Confirmed = version, nil
		e.save(a, state)
		e.states.clearJournal(ns)
	}
	e.settle(ns, state)
	return false
}

func (e *acctEngine) title(ns, key string) string {
	if a := e.adapters.m[ns]; a != nil && a.titleOf != nil {
		return a.titleOf(key)
	}
	return key
}

func (e *acctEngine) settle(ns string, state *acctState) {
	out, at := acctBlank(), acctNow()
	out.Synced = &at
	update := false
	for _, key := range state.items.keys {
		item, title := state.items.m[key], ""
		if item.Status == "conflict" || item.Status == "deferred" || item.Status == "skipped" {
			title = e.title(ns, key)
		}
		switch item.Status {
		case "conflict":
			out.Conflicts = append(out.Conflicts, acctTitle{Key: key, Title: title})
		case "needs-update":
			update = true
		case "dirty", "orphaned":
			out.Pending++
		case "deferred":
			reason := ""
			if item.Reason != nil {
				reason = *item.Reason
			}
			out.Deferred = append(out.Deferred, acctDeferred{key, title, reason})
		case "skipped":
			out.Skipped = append(out.Skipped, acctTitle{key, title, "too-large"})
		}
	}
	out.Skipped = append(out.Skipped, e.skips[ns]...)
	for _, entry := range state.Rejected {
		out.Rejected = append(out.Rejected, acctDropped{entry.OID, entry.Reason})
	}
	kind := "idle"
	switch {
	case len(out.Conflicts) > 0:
		kind = "conflict"
	case update:
		kind = "needs-update"
	case out.Pending > 0:
		kind = "dirty"
	}
	e.board.set(ns, kind, func(row *acctSpaceStatus) {
		out.State = kind
		*row = out
	})
}

func acctReencrypt(state *acctState, before, generation uint32) (picked []string) {
	manifest := state.Cutover
	if manifest != nil && manifest.Generation <= before {
		manifest = nil
	}
	for _, key := range state.items.keys {
		item := state.items.m[key]
		remote := item.Remote
		if acctReserved(key) || item.Status != "synced" || remote == nil || remote.Deleted || item.Local == nil || !acctSame(item.Local, item.Base) ||
			remote.Generation == 0 || remote.Generation >= generation {
			continue
		}
		if manifest != nil && !manifest.lists(item.OID, remote.Q, remote.Digest) || len(picked) < 200 {
			picked = append(picked, key)
		}
	}
	return picked
}

func (e *acctEngine) run(a *acctAdapter, full bool) {
	e.rounds++
	f := acctTry(func() {
		for attempt := 0; attempt < 5; attempt++ {
			if !e.round(a, full) {
				return
			}
			pause := time.Duration(100*float64(int(1)<<attempt)*(0.5+rand.Float64())) * time.Millisecond
			e.r.await(func() { time.Sleep(pause) })
		}
		e.board.set(a.ns, "error", func(row *acctSpaceStatus) {
			row.Error = &acctTrouble{"version_conflict", "Another device kept committing", acctNow()}
		})
	})
	if f == nil {
		return
	}
	code := "failed"
	switch f.kind {
	case failSync:
		if code = f.code; code == "incarnation_changed" {
			code = "incarnation-changed"
		}
	case failKeys, failInc:
		code = f.code
	}
	e.board.set(a.ns, "error", func(row *acctSpaceStatus) { row.Error = &acctTrouble{code, f.msg, acctNow()} })
}

func (e *acctEngine) syncSpace(ns string, full bool) {
	e.enqueue(func() {
		if a := e.adapters.m[ns]; a != nil {
			e.run(a, full)
		}
	})
}
func (e *acctEngine) syncAll() {
	e.enqueue(func() {
		for _, ns := range e.adapters.keys {
			e.run(e.adapters.m[ns], true)
		}
	})
}

func (e *acctEngine) chooseFirst(choice string) {
	e.enqueue(func() {
		engine := e.load()
		pick := acctChoice{choice, acctNow()}
		engine.First["*"] = pick
		for _, ns := range e.board.rows.keys {
			if e.board.rows.m[ns].State == "needs-choice" {
				engine.First[ns] = pick
			}
		}
		e.states.saveEngine(engine)
	})
}

type acctConflict struct {
	base, local, remote *syncItem
	token               string
}

func (e *acctEngine) conflict(ns, key string) *acctConflict {
	a := e.adapters.m[ns]
	if a == nil {
		return nil
	}
	state := e.states.space(ns)
	if state == nil || state.items.m[key] == nil || state.items.m[key].Status != "conflict" {
		return nil
	}
	item := state.items.m[key]
	out := &acctConflict{base: e.states.base(ns, item, e.load().HashKey)}
	if raw := acctOptional(e.states.pendingPath(ns, item.OID)); raw != nil {
		out.remote = e.codec.open(ns, item.OID, raw).item
	}
	if item.Local != nil {
		out.local, _ = a.read(key)
	}
	if item.Pending != nil {
		out.token = item.Pending.Digest
	}
	return out
}

// gone, changed or resolved.
func (e *acctEngine) resolve(ns, key, token string, write func(a *acctAdapter, local *syncItem) bool) (out string) {
	e.enqueue(func() {
		out = "gone"
		state := (*acctState)(nil)
		if syncNamespace.MatchString(ns) {
			state = e.states.space(ns)
		}
		if state == nil || state.items.m[key] == nil || write != nil && e.adapters.m[ns] == nil {
			return
		}
		item := state.items.m[key]
		shown := ""
		if item.Pending != nil {
			shown = item.Pending.Digest
		}
		if item.Status != "conflict" || shown != token {
			return
		}
		if write != nil {
			a := e.adapters.m[ns]
			var local *syncItem
			if item.Local != nil {
				local, _ = a.read(key)
			}
			if !write(a, local) {
				out = "changed"
				return
			}
		}
		item.Status, item.Reason, item.ConflictLocal = "dirty", nil, nil
		e.states.saveSpace(ns, state)
		out = "resolved"
	})
	return out
}

func (e *acctEngine) confirm(ns, token string) {
	e.enqueue(func() {
		if !syncNamespace.MatchString(ns) {
			return
		}
		if state := e.states.space(ns); state != nil {
			state.Confirmed = &token
			e.states.saveSpace(ns, state)
		}
	})
}

func (e *acctEngine) setRetired(ns string, retired bool) {
	e.enqueue(func() {
		a := e.adapters.m[ns]
		if a == nil {
			return
		}
		e.writeRetired(a, retired)
		state := acctNewState()
		if retired {
			if old := e.states.space(ns); old != nil {
				state = old
			}
			state.Retired = true
		}
		e.save(a, state)
		if retired {
			e.board.set(ns, "retired", nil)
			return
		}
		e.board.set(ns, "idle", nil)
		e.run(a, true)
	})
}

// retire.ts.
func (e *acctEngine) writeRetired(a *acctAdapter, retired bool) {
	ns := a.ns
	version, last := e.wire.version(ns), uint64(0)
	type object struct {
		key string
		q   uint64
	}
	live := []object{}
	for _, w := range e.wire.snapshot(ns, version) {
		envelope := e.wire.envelope(w)
		var o acctOpened
		if f := acctTry(func() { o = e.codec.open(ns, w.OID, envelope) }); f != nil {
			if f.kind != failCore {
				panic(f)
			}
			continue
		}
		if o.derived != w.OID {
			continue
		}
		if o.Key == "$state" {
			last = max(last, o.Sequence)
		} else if !acctReserved(o.Key) && !a.isReplica(o.Key) && retired && !o.Delete {
			live = append(live, object{o.Key, o.Sequence})
		}
	}
	seal := func(key string, q uint64, body []byte) acctPrepared {
		h := syncHeader{Key: key, Schema: 1, Sequence: q, Time: int64(acctNow()), Device: e.keys.device, Delete: body == nil, Type: "application/json", Meta: []byte("{}")}
		if body == nil {
			h.Type, h.Meta = syncFileType, []byte(`{"retired":true}`)
		}
		oid, envelope, generation := e.codec.seal(ns, h, body, false, false)
		return acctPrepared{key: key, q: q, t: h.Time, generation: generation, commit: e.wire.item(ns, oid, body == nil, envelope)}
	}
	marker := seal("$state", last+1, acctJSON(map[string]bool{"retired": retired}))
	prepared := []acctPrepared{}
	for _, o := range live {
		prepared = append(prepared, seal(o.key, o.q+1, nil))
	}
	batches := acctBatches(append(slices.Clone(prepared), marker))
	if len(batches) != 1 {
		batches = append([][]acctPrepared{{marker}}, acctBatches(prepared)...)
	}
	for _, batch := range batches {
		version = e.send(ns, version, batch)
	}
}
