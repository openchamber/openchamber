package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// account-sync/server.ts and scheduler.ts: which account syncs, and when.
type acctPolicy struct{ sync, secrets bool }

type acctRunning struct {
	account string
	keys    *acctAccess
	stop    func()
}
type acctSync struct {
	policy   acctPolicy
	kinds    acctMap[bool]
	engine   *acctEngine
	adapters []*acctAdapter
	sched    *acctScheduler
	running  *acctRunning
	starting string
	revision int
	stopping <-chan struct{}
}

const acctSyncName = "account-sync"

func (r *acctRuntime) syncPolicy() acctPolicy { return r.sync.policy }
func (r *acctRuntime) kindEnabled(ns string) bool {
	if on, found := r.sync.kinds.m[ns]; found {
		return on
	}
	return ns != "ssh-keys"
}

func (s *acctSync) adapter(ns string) *acctAdapter {
	for _, a := range s.adapters {
		if a.ns == ns {
			return a
		}
	}
	return nil
}

func (r *acctRuntime) queueIdle(ns string) {
	for _, a := range r.sync.adapters {
		if a.idle && r.kindEnabled(a.ns) && (ns == "" || ns == a.ns) && r.sync.sched != nil {
			r.sync.sched.dirty(a.ns, false)
		}
	}
}

func (r *acctRuntime) syncFile(name string) string {
	return filepath.Join(r.dir, "account-sync", name)
}

func acctReadKinds(raw []byte) (out acctMap[bool], ok bool) {
	d := json.NewDecoder(bytes.NewReader(raw))
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return out, false
	}
	for d.More() {
		key, err := d.Token()
		if err != nil {
			return out, false
		}
		var on *bool
		if d.Decode(&on) != nil || on == nil {
			return out, false
		}
		out.set(key.(string), *on)
	}
	_, err := d.Token()
	return out, err == nil
}

func (r *acctRuntime) loadKinds() {
	r.sync.kinds = acctMap[bool]{}
	raw, err := os.ReadFile(r.syncFile("kinds.json"))
	if errors.Is(err, os.ErrNotExist) {
		return
	}
	kinds, ok := acctReadKinds(raw)
	if err != nil || !ok {
		acctWarn(acctSyncName, "kinds.json is not readable, using defaults")
		return
	}
	r.sync.kinds = kinds
}

func (r *acctRuntime) rememberDevice(device string) []string {
	known := []string{}
	raw, err := os.ReadFile(r.syncFile("devices.json"))
	if err == nil && json.Unmarshal(raw, &known) != nil {
		acctWarn(acctSyncName, "devices.json is not readable, earlier device ids are unknown")
		known = []string{}
	}
	if !slices.Contains(known, device) {
		acctDurable(r.syncFile("devices.json"), acctJSON(append(slices.Clone(known), device)))
	}
	return known
}

func (r *acctRuntime) stopSync() <-chan struct{} {
	s := r.sync
	s.revision++
	s.starting = ""
	if s.running != nil {
		s.running.stop()
		s.running = nil
	}
	engine, released, before := s.engine, s.adapters, s.stopping
	s.engine, s.sched = nil, nil
	done := make(chan struct{})
	s.stopping = done
	r.spawn(acctSyncName, func() {
		defer close(done)
		r.wait(before)
		if engine != nil {
			engine.drain()
		}
		for _, a := range released {
			if a.release != nil {
				a.release()
			}
		}
	})
	return done
}

func (r *acctRuntime) startSync(account string, keys *acctAccess) {
	s := r.sync
	stopped := r.stopSync()
	revision := s.revision
	s.starting = account
	r.wait(stopped)
	r.loadKinds()
	states := acctStatesOf(r.dir, keys.space)
	var existing *acctEngineState
	acctTry(func() { existing = states.engine() })
	if existing != nil && existing.Inc != keys.inc {
		if err := os.Rename(states.root, fmt.Sprintf("%s.reset-%d", states.root, int64(acctNow()))); err != nil {
			acctWarn(acctSyncName, "could not move old sync state aside: "+err.Error())
		}
	}
	if s.revision != revision {
		return
	}
	earlier := r.rememberDevice(keys.device)
	staging, err := hkdf.Key(sha256.New, keys.ring().keys[0], []byte(keys.space+"\x00"+keys.inc+"\x00"+keys.device), loginLabel+"config staging", 32)
	if err != nil {
		panic(err)
	}
	s.adapters = r.syncAdapters(acctPlace{keys.device, earlier, keys.space, keys.inc, staging})
	engine := r.newEngine(keys, &acctTransport{r, keys.e.token, keys.space}, s.adapters)
	sched := &acctScheduler{r: r, engine: engine, uploads: acctMap[acctUpload]{}, pulls: acctMap[float64]{}}
	s.engine, s.sched = engine, sched
	halt := make(chan struct{})
	for _, a := range s.adapters {
		if a.print != nil {
			go r.watch(a, sched, halt)
		}
	}
	sched.stopped = false
	sched.arm()
	r.queueIdle("")
	s.running = &acctRunning{account, keys, func() { close(halt); sched.stop() }}
	s.starting = ""
	names := []string{}
	for _, a := range s.adapters {
		names = append(names, a.ns)
	}
	fmt.Fprintf(os.Stderr, "[account-sync] syncing %s\n", strings.Join(names, ", "))
}

// A change counts once two looks in a row agree, as in folder-change-watch.ts.
func (r *acctRuntime) watch(a *acctAdapter, sched *acctScheduler, halt <-chan struct{}) {
	look := func() (out string, ok bool) {
		f := acctTry(func() { out = a.print() })
		return out, f == nil
	}
	reported, known := look()
	seen, pause := reported, time.Second
	for {
		select {
		case <-halt:
			return
		case <-time.After(pause):
		}
		began := time.Now()
		now, ok := look()
		pause = max(time.Second, 20*time.Since(began))
		if !ok {
			continue
		}
		settled := now == seen
		seen = now
		if !known {
			reported, known = now, true
		} else if settled && now != reported {
			reported = now
			r.mu.Lock()
			sched.changed(a.ns, false)
			r.mu.Unlock()
		}
	}
}

func (r *acctRuntime) forgetSync(space string) {
	s := r.sync
	if s.running != nil && s.running.keys.space == space || s.starting != "" && "acct:"+s.starting == space {
		r.wait(r.stopSync())
	} else {
		r.wait(s.stopping)
	}
	os.RemoveAll(acctStatesOf(r.dir, space).root)
}

// The syncing account follows its keys.
func (r *acctRuntime) syncKeys(account, inc string) {
	s := r.sync
	e := r.entry(account)
	if account != r.syncAccount() || inc == "" || e == nil {
		if s.running != nil && s.running.account == account || s.starting == account {
			r.stopSync()
		}
		return
	}
	keys := r.accessOf(e)
	if keys == nil || s.running != nil && s.running.account == account && s.running.keys.inc == keys.inc && s.running.keys.device == keys.device {
		return
	}
	r.spawn(acctSyncName, func() {
		if f := acctTry(func() { r.startSync(account, keys) }); f != nil {
			acctWarn(acctSyncName, "not started: "+f.msg)
		}
	})
}

// What the account channel says about stored data. An empty name is a
// channel that has just opened, which may have missed anything.
func (r *acctRuntime) syncNotice(ns string) {
	if r.sync.running == nil || r.sync.running.account != r.syncing {
		return
	}
	r.sync.sched.pull(ns)
	if ns == "" {
		r.queueIdle("")
	}
}

// scheduler.ts.
type acctUpload struct {
	at, first float64
	now       bool
}
type acctScheduler struct {
	r         *acctRuntime
	engine    *acctEngine
	uploads   acctMap[acctUpload]
	pulls     acctMap[float64]
	idleSince float64
	backoff   float64
	timer     *time.Timer
	running   bool
	stopped   bool
	lastFull  float64
}

const (
	acctIdleHold   = float64(60_000)
	acctIdlePoll   = float64(15_000)
	acctRescan     = float64(10 * 60_000)
	acctBackoffMin = float64(5_000)
	acctBackoffMax = float64(15 * 60_000)
)

func (s *acctScheduler) due(ns string, u acctUpload) float64 {
	a := s.engine.adapters.m[ns]
	if u.now || a == nil || !a.idle {
		return u.at
	}
	ready := math.Inf(1)
	if s.idleSince > 0 {
		ready = s.idleSince + acctIdleHold
	}
	return min(u.first+float64(a.delay.Milliseconds()), max(ready, u.at))
}

func (s *acctScheduler) arm() {
	if s.stopped {
		return
	}
	if s.timer != nil {
		s.timer.Stop()
	}
	now := acctNow()
	next := s.lastFull + acctRescan
	for ns, u := range s.uploads.m {
		next = min(next, s.due(ns, u))
		if s.engine.adapters.m[ns].idle {
			next = min(next, now+acctIdlePoll)
		}
	}
	for _, at := range s.pulls.m {
		next = min(next, at)
	}
	s.timer = s.r.after(time.Duration(max(0, next-now))*time.Millisecond, acctSyncName, s.tick)
}

func (s *acctScheduler) retry() float64 {
	for _, row := range s.engine.board.rows.m {
		if row.Error != nil && (row.Error.Code == "offline" || row.Error.Code == "server_error" || row.Error.Code == "rate_limited") {
			s.backoff = min(acctBackoffMax, max(acctBackoffMin, s.backoff*2))
			return s.backoff
		}
	}
	return 0
}

func (s *acctScheduler) tick() {
	if s.running || s.stopped {
		return
	}
	s.running = true
	defer func() { s.running = false; s.arm() }()
	if s.r.host.Active > 0 {
		s.idleSince = 0
	} else if s.idleSince == 0 {
		s.idleSince = acctNow()
	}
	rounds := acctMap[bool]{}
	for _, ns := range s.uploads.keys {
		if s.due(ns, s.uploads.m[ns]) <= acctNow() {
			rounds.set(ns, true)
		}
	}
	whole := func(ns string) bool { return !s.engine.adapters.m[ns].idle }
	for _, ns := range s.pulls.keys {
		if s.pulls.m[ns] <= acctNow() && !rounds.has(ns) {
			rounds.set(ns, whole(ns))
		}
	}
	if acctNow() >= s.lastFull+acctRescan {
		s.lastFull = acctNow()
		for _, ns := range s.engine.adapters.keys {
			if !rounds.has(ns) {
				rounds.set(ns, whole(ns))
			}
		}
	}
	for _, ns := range rounds.keys {
		if s.stopped {
			break
		}
		s.pulls.drop(ns)
		if rounds.m[ns] {
			s.uploads.drop(ns)
		}
		s.engine.syncSpace(ns, rounds.m[ns])
	}
	if len(rounds.keys) == 0 {
		return
	}
	wait := s.retry()
	if wait == 0 {
		s.backoff = 0
		return
	}
	now := acctNow()
	for _, ns := range rounds.keys {
		if rounds.m[ns] {
			s.uploads.set(ns, acctUpload{now + wait, now, true})
		} else {
			s.pulls.set(ns, now+wait)
		}
	}
}

func (s *acctScheduler) stop() {
	s.stopped = true
	if s.timer != nil {
		s.timer.Stop()
	}
}

func (s *acctScheduler) dirty(ns string, person bool) {
	a := s.engine.adapters.m[ns]
	if a == nil {
		return
	}
	u := acctUpload{acctNow(), acctNow(), person}
	if old, found := s.uploads.m[ns]; found {
		u.first = old.first
	}
	if !person && !a.idle {
		u.at += float64(a.delay.Milliseconds())
	}
	s.uploads.set(ns, u)
	s.arm()
}

func (s *acctScheduler) pull(ns string) {
	for _, name := range s.engine.adapters.keys {
		if ns == "" || name == ns {
			s.pulls.set(name, acctNow())
		}
	}
	s.arm()
}

func (s *acctScheduler) changed(ns string, person bool) {
	if s.stopped {
		return
	}
	if len(s.engine.board.rows.m[ns].Deferred) > 0 {
		s.pull(ns)
	}
	s.dirty(ns, person && s.engine.adapters.m[ns].idle)
}

// Something on this machine changed a kind that no file watch sees.
func (r *acctRuntime) syncChanged(ns string, person bool) {
	if r.sync.sched != nil && r.sync.adapter(ns) != nil {
		r.sync.sched.changed(ns, person)
	}
}

// export.ts.
type acctExportRow struct {
	Name     string  `json:"namespace"`
	Items    int     `json:"items"`
	Left     *string `json:"left"`
	Rejected int     `json:"rejected"`
}
type acctExportReport struct {
	At         float64         `json:"exportedAt"`
	Keyspace   string          `json:"keyspace"`
	Generation uint32          `json:"generation"`
	Complete   bool            `json:"complete"`
	Spaces     []acctExportRow `json:"namespaces"`
}
type acctExportFile struct {
	path string
	body []byte
}

var acctPlanExt = regexp.MustCompile(`\.[A-Za-z0-9]+$`)

// JSON as main prints it back: same key order, two spaces.
func acctReprint(raw []byte) []byte {
	var out bytes.Buffer
	if json.Indent(&out, raw, "", "  ") != nil {
		return nil
	}
	out.WriteByte('\n')
	return out.Bytes()
}

func acctExportPath(ns, key string) string {
	out := ns
	for _, part := range acctParts(key) {
		part = strings.NewReplacer("/", "_", "\\", "_", "\x00", "_").Replace(part)
		if strings.Trim(part, ".") == "" {
			part = strings.Repeat("_", len(part))
		}
		if part == "" {
			part = "_"
		}
		out += "/" + part
	}
	return out
}

func acctExportFiles(ns, key string, item *syncItem) []acctExportFile {
	base := acctExportPath(ns, key)
	if item.ContentType == "application/json" {
		var value any
		if json.Unmarshal(item.Body, &value) != nil {
			return []acctExportFile{{base + ".bin", item.Body}}
		}
		out := []acctExportFile{}
		if m, ok := value.(map[string]any); ok && ns == "memory" {
			title, named := m["title"].(string)
			body, told := m["body"].(string)
			_, typed := m["type"].(string)
			_, has := m["type"]
			if named && told && (typed || !has) {
				out = append(out, acctExportFile{base + ".md", []byte("# " + title + "\n\n" + body + "\n")})
			}
		}
		return append(out, acctExportFile{base + ".json", acctReprint(item.Body)})
	}
	name := base
	if ns == "plans" && !acctPlanExt.MatchString(base) {
		name += ".md"
	}
	out := []acctExportFile{{name, item.Body}}
	if len(item.Meta) > 0 {
		out = append(out, acctExportFile{name + ".meta.json", acctPretty(item.Meta)})
	}
	return out
}

func (r *acctRuntime) exportAccount(run *acctRunning, wire *acctTransport, secrets bool) (archive []byte, stamp string) {
	run.keys.refresh()
	codec := run.keys.codec()
	current := run.keys.generation()
	files := []acctExportFile{}
	report := acctExportReport{acctNow(), run.keys.space, current, true, []acctExportRow{}}
	for _, space := range wire.overview() {
		if space.items == 0 {
			continue
		}
		row := acctExportRow{Name: space.name}
		if acctSecretSpaces[space.name] && !secrets {
			left := "secrets"
			row.Left = &left
			report.Spaces = append(report.Spaces, row)
			continue
		}
		type opened struct {
			oid string
			acctOpened
		}
		all := []opened{}
		var cutover *acctCutover
		for _, w := range wire.snapshot(space.name, space.version) {
			envelope := wire.envelope(w)
			f := acctTry(func() { all = append(all, opened{w.OID, codec.open(space.name, w.OID, envelope)}) })
			if f != nil {
				if f.kind != failCore {
					panic(f)
				}
				row.Rejected++
			}
		}
		for _, o := range all {
			if o.Key == "$cutover" && o.generation == current {
				if o.item != nil {
					cutover = acctParseCutover(o.item.Body)
				}
				break
			}
		}
		for _, o := range all {
			if acctReserved(o.Key) {
				continue
			}
			if reason, _ := acctAccept(o.oid, o.acctOpened, current, nil, cutover); reason != "" {
				row.Rejected++
				continue
			}
			if o.item != nil {
				files = append(files, acctExportFiles(space.name, o.Key, o.item)...)
				row.Items++
			}
		}
		report.Spaces = append(report.Spaces, row)
	}
	stamp = time.UnixMilli(int64(report.At)).UTC().Format("2006-01-02")
	return acctArchive(files, report, "openchamber-export-"+stamp), stamp
}

func acctArchive(files []acctExportFile, report acctExportReport, folder string) []byte {
	seen, renamed := map[string]bool{}, acctMap[string]{}
	place := func(file acctExportFile) acctExportFile {
		name := folder + "/" + file.path
		for i := 2; seen[name]; i++ {
			name = folder + "/" + file.path + "." + itoa(i)
		}
		if !syncTarName(name) {
			short := "long-names/" + fmt.Sprintf("%x", sha256.Sum256([]byte(name)))[:24]
			renamed.set(short, file.path)
			name = folder + "/" + short
		}
		seen[name] = true
		return acctExportFile{name, file.body}
	}
	placed := []acctExportFile{}
	for _, file := range files {
		placed = append(placed, place(file))
	}
	head := []acctExportFile{place(acctExportFile{"export.json", acctPretty(report)})}
	if len(renamed.keys) > 0 {
		head = append(head, place(acctExportFile{"long-names.json", acctPretty(renamed)}))
	}
	var out bytes.Buffer
	zip := gzip.NewWriter(&out)
	w := tar.NewWriter(zip)
	for _, file := range append(head, placed...) {
		h := tar.Header{Name: path.Clean(file.path), Typeflag: tar.TypeReg, Mode: 0600, Size: int64(len(file.body)), ModTime: time.Unix(int64(report.At)/1000, 0), Format: tar.FormatUSTAR}
		if err := w.WriteHeader(&h); err != nil {
			// A name outside ASCII, which USTAR written by main carries raw.
			h.Format = tar.FormatPAX
			if err = w.WriteHeader(&h); err != nil {
				panic(err)
			}
		}
		w.Write(file.body)
	}
	w.Close()
	zip.Close()
	return out.Bytes()
}
