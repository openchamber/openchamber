package main

import (
	"bytes"
	"encoding/json"
	"os"
	"sort"
	"strings"
	"syscall"
)

// One private exchange per explicit tasks round. Only the linked Blood
// writer can return its listing, confirm the operation and report its CAS.
type taskExchange struct {
	base          taskSyncBaseline
	active        bool
	phase         int
	next, request []byte
	remote        syncListing
}

type taskSyncBaseline struct {
	pin               knowledgePin
	consent, revision string
}

func taskValid(pin knowledgePin, key string, item *syncItem) bool {
	id, found := strings.CutPrefix(key, pin.Scope+"/")
	if !found || !knowledgeID.MatchString(id) || strings.HasPrefix(id, "loop:") {
		return false
	}
	if item == nil {
		return true
	}
	if item.ContentType != "application/json" || item.Meta == nil || len(item.Meta) != 0 || len(item.Body) > 131072 {
		return false
	}
	body, err := knowledgeObject(item.Body)
	if err != nil || len(body) != 6 || !knowledgeFields(body, "id enabled name execution schedule runsOn") ||
		body["id"] != id {
		return false
	}
	enabled, ok := body["enabled"].(bool)
	if !ok || body["runsOn"] == nil {
		return ok && !enabled
	}
	device, valid := body["runsOn"].(string)
	return valid && syncDevice.MatchString(device)
}

func taskProposal(pin knowledgePin, before, after, remote syncListing) ([]syncMap, bool) {
	if before == nil || after == nil || len(before) > 200 || len(after) > 200 {
		return nil, false
	}
	keys := map[string]bool{}
	for key := range before {
		keys[key] = true
	}
	for key := range after {
		keys[key] = true
	}
	var changes []string
	for key := range keys {
		if !taskValid(pin, key, before[key]) || !taskValid(pin, key, after[key]) {
			return nil, false
		}
		item := syncJSON(after[key])
		if bytes.Equal(syncJSON(before[key]), item) {
			continue
		}
		if value, explicit := remote[key]; !explicit || !bytes.Equal(item, syncJSON(value)) {
			return nil, false
		}
		changes = append(changes, key)
	}
	// Release slots before creates and keep the order independent of Go maps.
	sort.Slice(changes, func(i, j int) bool {
		a, b := changes[i], changes[j]
		if (after[a] == nil) != (after[b] == nil) {
			return after[a] == nil
		}
		return a < b
	})
	ops := make([]syncMap, 0, len(changes))
	for _, key := range changes {
		action := "schedule.update"
		if before[key] == nil {
			action = "schedule.create"
		} else if after[key] == nil {
			action = "schedule.delete"
		}
		ops = append(ops, syncMap{"action": action, "key": key, "expected": before[key], "item": after[key]})
	}
	return ops, len(ops) != 0
}

func (p *syncAccount) taskRevision(project string) string {
	dir, err := syncOpenAt(p.t.profile, "projects", syscall.O_DIRECTORY)
	if err != nil {
		return ""
	}
	defer dir.Close()
	if !syncPrivate(dir, os.ModeDir|0700) {
		return ""
	}
	raw, err := syncRead(dir, project+".json")
	if err != nil || len(raw) == 0 || len(raw) > 8<<20 {
		return ""
	}
	doc, err := knowledgeObject(raw)
	if err != nil {
		return ""
	}
	if _, exists := doc["scheduledTasks"]; !exists {
		return string(raw)
	}
	rows, ok := doc["scheduledTasks"].([]any)
	if !ok || len(rows) > 200 {
		return ""
	}
	for _, row := range rows {
		task, ok := row.(syncMap)
		active, flag := task["enabled"].(bool)
		if !ok || !flag {
			return ""
		}
		if raw, found := task["runsOn"]; found {
			device, valid := raw.(string)
			if !valid || !syncDevice.MatchString(device) || active && device != p.binding.Device {
				return ""
			}
		}
		if raw, found := task["syncEnabled"]; found {
			shared, valid := raw.(bool)
			if !valid || active && !shared || shared && !active && task["runsOn"] == nil {
				return ""
			}
		}
		if value, found := task["targetSessionId"]; found {
			session, valid := value.(string)
			if !valid || !strings.HasPrefix(session, "ses_") || len(session) <= 4 || len(session) > 128 {
				return ""
			}
		}
		for _, field := range []string{"takenOver", "loopFile", "runInWorktree", "baseBranch", "cleanupWorktree"} {
			if _, found := task[field]; found {
				return ""
			}
		}
	}
	return string(raw)
}

// A change from the account waits in two cases. Sync cannot answer for a run
// that has begun, and it cannot allow new words, a new time or another model
// to run here: the task keeps what its owner turned on, with its next time.
// Pausing, moving or deleting the task takes that away and never waits.
const (
	taskHeldRun    = "This task is running on this computer"
	taskHeldActive = "This task is on at this computer, so the change waits"
)

func taskHeld(base taskSyncBaseline, device string, remote syncListing) (syncMap, bool) {
	held := syncMap{}
	doc, err := knowledgeObject([]byte(base.revision))
	if err != nil {
		return nil, false
	}
	if value, exists := doc["nativeScheduleClaims"]; exists {
		claims, ok := value.(syncMap)
		if !ok {
			return nil, false
		}
		for id := range claims {
			held[base.pin.Scope+"/"+id] = taskHeldRun
		}
	}
	rows, _ := doc["scheduledTasks"].([]any)
	for _, row := range rows {
		task, _ := row.(syncMap)
		id, _ := task["id"].(string)
		key := base.pin.Scope + "/" + id
		item := remote[key]
		if task["enabled"] != true || item == nil || held[key] != nil {
			continue
		}
		body, err := knowledgeObject(item.Body)
		if err != nil {
			return nil, false
		}
		if body["enabled"] == true && body["runsOn"] == device {
			held[key] = taskHeldActive
		}
	}
	return held, true
}

func (p *syncAccount) taskSnapshot() taskSyncBaseline {
	var pin knowledgePin
	if p.t.blocked || !p.t.current() || !p.binding.Allowed || p.lease.Binding() != p.binding ||
		!knowledgeAvailable(p, "tasks") || json.Unmarshal([]byte(p.t.knowledge), &pin) != nil {
		return taskSyncBaseline{}
	}
	source, ok := p.lease.g.source.(interface{ taskConsent(accountBinding) string })
	if !ok {
		return taskSyncBaseline{}
	}
	consent := source.taskConsent(p.binding)
	if consent == "" {
		return taskSyncBaseline{}
	}
	return taskSyncBaseline{pin, consent, p.taskRevision(pin.Project)}
}

func (p *syncAccount) taskCurrent() bool {
	return p.permitted("tasks") && p.task.base == p.taskSnapshot()
}

func (p *syncAccount) taskRead(selector int) []byte {
	x := &p.task
	if selector == -2 && x.phase == 0 && x.base.revision == "" {
		return []byte("{}")
	}
	if !p.taskCurrent() {
		return nil
	}
	switch selector {
	case -2:
		if x.phase == 0 {
			return syncJSON(syncMap{"project": x.base.pin.Project, "scope": x.base.pin.Scope, "revision": x.base.revision})
		}
	case -3:
		if x.phase == 2 || x.phase == 4 {
			return x.request
		}
	case -4:
		if x.phase == 2 || x.phase == 4 {
			return x.next
		}
	}
	return nil
}

// Missing entries and tombstones are equivalent only when comparing
// materialized listings. Keep the actual remote tombstones in the cursor.
func taskEqual(a, b syncListing) bool {
	for key, item := range a {
		if !bytes.Equal(syncJSON(item), syncJSON(b[key])) {
			return false
		}
	}
	for key, item := range b {
		if item != nil && a[key] == nil {
			return false
		}
	}
	return true
}

func (p *syncAccount) taskStep(step int, data []byte) bool {
	x := &p.task
	previous := x.phase
	x.phase = -1 // A failed or duplicate reply invalidates this exchange.
	if step != previous+1 || !p.permitted("tasks") || step != 4 && !p.taskCurrent() {
		return false
	}
	switch step {
	case 1:
		var rows syncListing
		if json.Unmarshal(data, &rows) != nil || rows == nil || len(rows) > 200 || len(p.batches) != 0 {
			return false
		}
		for key, item := range rows {
			if item == nil || !taskValid(x.base.pin, key, item) {
				return false
			}
		}
		x.active = true
		cursor := p.state.Spaces["tasks"]
		if cursor == nil {
			cursor = &syncCursor{}
			p.state.Spaces["tasks"] = cursor
		}
		batch := &syncBatch{syncAccount: p, name: "tasks", cursor: cursor, local: rows}
		doc := p.state.Document
		p.adapters["tasks"] = true
		doc["local"].(syncMap)["tasks"] = rows
		if batch.pull(doc) != nil || !p.taskCurrent() {
			return false
		}
		held, ok := taskHeld(x.base, p.binding.Device, batch.remote)
		if !ok {
			return false
		}
		doc["held"].(syncMap)["tasks"] = held
		p.batches = append(p.batches, batch)
		p.t.document = syncJSON(doc)
	case 2:
		if len(p.batches) != 1 || !x.prepare(p.batches[0], data) {
			return false
		}
		if bytes.Equal(x.request, []byte("{}")) {
			x.phase = 4
			return true
		}
	case 3:
		if !bytes.Equal(data, x.request) {
			return false
		}
	case 4:
		if string(data) == x.base.revision {
			return false
		}
		x.base.revision = string(data)
		if !p.taskCurrent() {
			return false
		}
	default:
		return false
	}
	x.phase = step
	return true
}

func (x *taskExchange) prepare(batch *syncBatch, data []byte) bool {
	var change struct {
		Local, Remote  map[string]syncListing
		Retired, Kinds map[string]bool
	}
	if json.Unmarshal(data, &change) != nil || !change.Kinds["tasks"] || change.Retired["tasks"] != batch.retired {
		return false
	}
	local, remote := change.Local["tasks"], change.Remote["tasks"]
	if local == nil || remote == nil {
		return false
	}
	for key, item := range remote {
		if !taskValid(x.base.pin, key, item) {
			return false
		}
		if !bytes.Equal(syncJSON(item), syncJSON(batch.remote[key])) && !bytes.Equal(syncJSON(item), syncJSON(batch.local[key])) {
			return false
		}
	}
	for key, item := range batch.remote {
		if _, ok := remote[key]; !ok && item != nil {
			return false
		}
	}
	x.next, x.remote = data, remote
	x.request = []byte("{}")
	if taskEqual(batch.local, local) {
		return true
	}
	// Changes from here may go out in the same round. A task that ran by itself
	// would otherwise block every later change from the account. If the upload
	// fails after the project was saved, the next round finds both sides equal
	// for what came in and only repeats the upload.
	ops, ok := taskProposal(x.base.pin, batch.local, local, batch.remote)
	if !ok {
		return false
	}
	x.request = syncJSON(syncMap{"project": x.base.pin.Project, "scope": x.base.pin.Scope,
		"revision": x.base.revision, "operations": ops})
	return true
}

// A task approval cannot be journaled or replayed. Only checkpoint a
// completed exchange; a lost reply leaves the prior baseline for the next
// authenticated pull, which can reconcile the actual two listings.
func (p *syncAccount) saveTasks(data []byte) error {
	x := &p.task
	if x.phase != 4 || !bytes.Equal(data, x.next) || !p.taskCurrent() || len(p.batches) != 1 {
		return accountUnavailable
	}
	x.phase = -1
	batch := p.batches[0]
	request, err := batch.push(x.remote, batch.retired)
	if err != nil {
		return err
	}
	sealed, err := p.protect(p.slot, syncJSON(p.state), true)
	if err != nil || !p.taskCurrent() {
		return accountUnavailable
	}
	if request != nil {
		var reply struct{ Version uint64 }
		if err = p.send("PUT", "/tasks", request, &reply); err != nil {
			return err
		}
		if reply.Version != batch.cursor.Version {
			return accountUnavailable
		}
	}
	return syncWriteChecked(p.t.dir, p.slot, p.before, sealed, p.taskCurrent)
}
