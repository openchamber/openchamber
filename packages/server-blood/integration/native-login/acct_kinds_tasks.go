package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"syscall"

	"golang.org/x/text/unicode/norm"
)

// tasks.ts with scheduled-task-sync.ts, deleted-task-records.ts,
// personal-loop-files.ts and loop-merge.ts. Tasks live in the project files
// the schedule of this server reads, under the same lock files.

type acctTaskKey struct{ scope, id string }

// The devices this installation has been for its accounts, the active one apart.
type acctTaskDevices struct {
	active string
	known  []string
}

// The schedule of this server reads this file. Nothing else does.
func (r *acctRuntime) tellDevices() {
	file := filepath.Join(r.dir, "projects", ".account-sync", "this-device.json")
	acctStep(os.MkdirAll(filepath.Dir(file), 0700))
	acctStep(pcReplace(file, pcPretty(map[string]any{"process": strconv.Itoa(os.Getpid()), "device": r.tasks.active,
		"devices": append([]string{}, r.tasks.known...)}), false))
}

func (r *acctRuntime) projectFile(project string) string {
	return filepath.Join(r.dir, "projects", pcStem(project)+".json")
}

func acctLocked(file string, run func()) {
	release, err := pcHold(file)
	acctStep(err)
	defer release()
	run()
}

type acctProject struct {
	doc  *pcDoc
	rows []json.RawMessage
}

func (r *acctRuntime) taskFile(project string) acctProject {
	raw := acctOptional(r.projectFile(project))
	if raw == nil {
		raw = []byte("{}")
	}
	doc, err := pcDocument(raw)
	acctStep(err)
	out := acctProject{doc: doc}
	if doc.has("scheduledTasks") && json.Unmarshal(doc.values["scheduledTasks"], &out.rows) != nil {
		acctMissing("Stored scheduled tasks are malformed")
	}
	return out
}

func (r *acctRuntime) saveProject(project string, p acctProject) {
	p.doc.set("version", 1)
	rows := make([]any, len(p.rows))
	for i, row := range p.rows {
		rows[i] = row
	}
	p.doc.set("scheduledTasks", rows)
	acctStep(pcReplace(r.projectFile(project), p.doc.pretty(), false))
}

func acctTaskRow(raw json.RawMessage) map[string]any {
	v, _ := acctParse(raw)
	row, _ := v.(map[string]any)
	return row
}

// Whatever the row says besides the given fields stays as it is.
func acctTaskWith(raw json.RawMessage, fields ...any) json.RawMessage {
	doc, err := pcDocument(raw)
	acctStep(err)
	for i := 0; i < len(fields); i += 2 {
		if key := fields[i].(string); fields[i+1] == nil {
			doc.remove(key)
		} else {
			doc.set(key, fields[i+1])
		}
	}
	return json.RawMessage(pcCompact(json.RawMessage(doc.pretty())))
}

func acctOn(v any) bool { return v == true }

func (d acctTaskDevices) local(device any) bool { return slices.Contains(d.known, pcString(device)) }

func (d acctTaskDevices) belongs(t map[string]any) bool {
	if pcString(t["loopFile"]) != "" {
		return false
	}
	if acctOn(t["enabled"]) || acctOn(t["takenOver"]) {
		return true
	}
	if pcString(t["runsOn"]) != "" {
		return d.local(t["runsOn"])
	}
	return t["syncEnabled"] != false
}

func (d acctTaskDevices) owns(t map[string]any) bool {
	return pcString(t["runsOn"]) == "" || d.local(t["runsOn"]) || pcString(t["loopFile"]) == "" && (acctOn(t["enabled"]) || acctOn(t["takenOver"]))
}

func (d acctTaskDevices) mayBeSynced(t map[string]any) bool {
	_, shared := t["syncEnabled"]
	return len(d.known) > 0 || pcString(t["runsOn"]) != "" || shared || acctOn(t["takenOver"])
}

// listSyncTasks: this device takes the tasks that were made or turned on here.
func (r *acctRuntime) syncTasks(project string) []map[string]any {
	rowsOf := func(p acctProject) (out []map[string]any, unclaimed bool) {
		for _, raw := range p.rows {
			if row := acctTaskRow(raw); pcString(row["id"]) != "" {
				out = append(out, row)
				unclaimed = unclaimed || row["runsOn"] != r.tasks.active && r.tasks.belongs(row)
			}
		}
		return out, unclaimed
	}
	rows, unclaimed := rowsOf(r.taskFile(project))
	if r.tasks.active == "" || !unclaimed {
		return rows
	}
	acctLocked(r.projectFile(project), func() {
		p := r.taskFile(project)
		for i, raw := range p.rows {
			if row := acctTaskRow(raw); pcString(row["id"]) != "" && row["runsOn"] != r.tasks.active && r.tasks.belongs(row) {
				p.rows[i] = acctTaskWith(raw, "runsOn", r.tasks.active, "syncEnabled", acctOn(row["enabled"]) || acctOn(row["syncEnabled"]))
			}
		}
		r.saveProject(project, p)
		rows, _ = rowsOf(p)
	})
	return rows
}

func acctTaskItem(t map[string]any, device string) *syncItem {
	out := map[string]any{"id": t["id"], "name": t["name"], "schedule": t["schedule"], "execution": t["execution"], "enabled": acctOn(t["enabled"])}
	if shared, found := t["syncEnabled"].(bool); found {
		out["enabled"] = shared
	}
	if out["runsOn"] = t["runsOn"]; pcString(t["runsOn"]) == "" {
		if out["runsOn"] = nil; acctOn(t["enabled"]) {
			out["runsOn"] = device
		}
	}
	if acctOn(t["runInWorktree"]) {
		out["runInWorktree"] = true
	}
	if branch := pcString(t["baseBranch"]); branch != "" {
		out["baseBranch"] = branch
	}
	return acctJSONItem(out)
}

func acctTaskPortable(t map[string]any) bool {
	execution, _ := t["execution"].(map[string]any)
	return pcString(t["targetSessionId"]) == "" || acctOn(execution["useDefaults"]) || pcString(execution["providerID"]) != "" && pcString(execution["modelID"]) != ""
}

func acctTaskGood(m map[string]any) bool {
	f := acctStrict(m)
	for _, key := range []string{"id", "name"} {
		v, _ := f.take(key, true)
		f.bad = f.bad || pcTrim(v) == ""
	}
	v, _ := f.take("enabled", true)
	_, flag := v.(bool)
	v, _ = f.take("runsOn", true)
	f.bad = f.bad || !flag || v != nil && pcTrim(v) == ""
	for _, key := range []string{"schedule", "execution"} {
		v, _ := f.take(key, true)
		_, record := v.(map[string]any)
		f.bad = f.bad || !record
	}
	if v, found := f.take("runInWorktree", false); found {
		f.bad = f.bad || v != true
	}
	if v, found := f.take("baseBranch", false); found {
		f.bad = f.bad || pcTrim(v) == ""
	}
	return f.good()
}

// deleted-task-records.ts.
type acctDeleted struct {
	Version int         `json:"version"`
	Deleted [][2]string `json:"deleted"`
	Pending [][3]string `json:"pending"`
	Checked []string    `json:"checkedProjects"`
}

func (r *acctRuntime) deletedFile() string {
	return filepath.Join(r.dir, "projects", ".account-sync", "deleted-tasks.json")
}

func (r *acctRuntime) deletedTasks() acctDeleted {
	out := acctDeleted{Version: 1, Deleted: [][2]string{}, Pending: [][3]string{}, Checked: []string{}}
	raw := acctOptional(r.deletedFile())
	if raw != nil && (json.Unmarshal(raw, &out) != nil || out.Version != 1 || out.Deleted == nil) {
		acctMissing("The records of deleted tasks are unreadable")
	}
	return out
}

func (d acctDeleted) pretty() []byte {
	doc := &pcDoc{}
	doc.set("version", 1)
	doc.set("deleted", d.Deleted)
	doc.set("pending", d.Pending)
	doc.set("checkedProjects", d.Checked)
	return doc.pretty()
}

func (r *acctRuntime) changeDeleted(change func(*acctDeleted) bool) {
	acctLocked(r.deletedFile(), func() {
		if d := r.deletedTasks(); change(&d) {
			acctStep(pcReplace(r.deletedFile(), d.pretty(), false))
		}
	})
}

func (d *acctDeleted) without(tasks ...acctTaskKey) bool {
	deleted, pending := len(d.Deleted), len(d.Pending)
	d.Deleted = slices.DeleteFunc(d.Deleted, func(t [2]string) bool { return slices.Contains(tasks, acctTaskKey{t[0], t[1]}) })
	d.Pending = slices.DeleteFunc(d.Pending, func(t [3]string) bool { return slices.Contains(tasks, acctTaskKey{t[1], t[2]}) })
	return len(d.Deleted) != deleted || len(d.Pending) != pending
}

func (d *acctDeleted) add(task acctTaskKey) bool {
	if slices.Contains(d.Deleted, [2]string{task.scope, task.id}) {
		return false
	}
	d.Deleted = append(d.Deleted, [2]string{task.scope, task.id})
	return true
}

func acctHolds(rows []json.RawMessage, id string) bool {
	return slices.ContainsFunc(rows, func(raw json.RawMessage) bool {
		row := acctTaskRow(raw)
		return row["id"] == id && pcString(row["loopFile"]) == ""
	})
}

// What a deletion that did not end left behind.
func (r *acctRuntime) settleDeleted() {
	projects := []string{}
	for _, t := range r.deletedTasks().Pending {
		if !slices.Contains(projects, t[0]) {
			projects = append(projects, t[0])
		}
	}
	for _, project := range projects {
		if f := acctTry(func() {
			acctLocked(r.projectFile(project), func() {
				p := r.taskFile(project)
				r.changeDeleted(func(d *acctDeleted) bool {
					rest := [][3]string{}
					for _, t := range d.Pending {
						if t[0] != project {
							rest = append(rest, t)
						} else if p.doc.has("scheduledTasks") && !acctHolds(p.rows, t[2]) {
							d.add(acctTaskKey{t[1], t[2]})
						}
					}
					changed := len(rest) != len(d.Pending)
					d.Pending = rest
					return changed
				})
			})
		}); f != nil {
			acctWarn(acctSyncName, "deleted task records were not updated: "+f.msg)
		}
	}
}

func (r *acctRuntime) forgetPresent(project string, task acctTaskKey) {
	acctLocked(r.projectFile(project), func() {
		if acctHolds(r.taskFile(project).rows, task.id) {
			r.changeDeleted(func(d *acctDeleted) bool { return d.without(task) })
		}
	})
}

// The schedule of this server deleted a task.
func (r *acctRuntime) taskDeleted(project, id string) {
	task := acctTaskKey{r.identityOf(project), id}
	r.changeDeleted(func(d *acctDeleted) bool {
		d.without(task)
		return d.add(task)
	})
}

// personal-loop-files.ts.
func acctLoopName(name string) bool {
	return !strings.HasPrefix(name, ".") && name == norm.NFC.String(name) && strings.HasSuffix(name, ".md") && len(name) > 3 &&
		!strings.ContainsAny(name, `/\:`) && !strings.ContainsFunc(name, func(c rune) bool { return c < 32 })
}

func (r *acctRuntime) loopRoot() string { return filepath.Join(r.home, ".agents", "loops") }

func (r *acctRuntime) loopsThere() bool {
	for _, dir := range []string{filepath.Dir(r.loopRoot()), r.loopRoot()} {
		if stat := acctLstat(dir); stat == nil {
			return false
		} else if !stat.IsDir() {
			acctMissing("Personal loop storage is not a directory")
		}
	}
	return true
}

func (r *acctRuntime) loop(name string) []byte {
	if !acctLoopName(name) {
		acctMissing("Invalid personal loop name")
	}
	if !r.loopsThere() {
		return nil
	}
	f, err := os.OpenFile(filepath.Join(r.loopRoot(), name), os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if pcGone(err) {
		return nil
	}
	acctStep(err)
	defer f.Close()
	if stat := acctMust(f.Stat()); !stat.Mode().IsRegular() {
		acctMissing("Personal loop is not a regular file")
	}
	return acctMust(io.ReadAll(io.LimitReader(f, acctItemLimit+1)))
}

func (r *acctRuntime) loops() (out []acctKnown) {
	if !r.loopsThere() {
		return nil
	}
	for _, entry := range acctMust(os.ReadDir(r.loopRoot())) {
		if !acctLoopName(entry.Name()) {
			continue
		}
		row := acctKnown{id: entry.Name(), bound: true}
		if stat := acctLstat(filepath.Join(r.loopRoot(), entry.Name())); stat != nil && stat.Mode().IsRegular() {
			row.fingerprint, row.bound = acctStampOf(stat), false
		}
		out = append(out, row)
	}
	return out
}

func (r *acctRuntime) importLoop(op acctOp, name string) string {
	if !acctLoopName(name) {
		return "invalid"
	}
	if op.item != nil && (op.item.ContentType != syncFileType || len(op.item.Meta) > 0) {
		return "invalid"
	}
	matches := func() bool {
		var now *string
		if raw := r.loop(name); raw != nil {
			now = acctWholeOf(acctFileItem(raw, nil))
		}
		return acctSame(now, op.expected)
	}
	r.loopsThere()
	acctStep(os.MkdirAll(r.loopRoot(), 0700))
	file := filepath.Join(r.loopRoot(), name)
	marker := filepath.Join(r.loopRoot(), ".account-sync", name)
	result := "applied"
	acctLocked(file, func() {
		if len(r.loop(name)) > acctItemLimit {
			result = "unavailable"
			return
		} else if !matches() {
			result = "changed"
			return
		}
		if op.item == nil {
			acctStep(os.RemoveAll(file))
			acctStep(os.RemoveAll(marker))
			return
		}
		if stat := acctLstat(filepath.Dir(marker)); stat != nil && !stat.IsDir() {
			acctMissing("Personal loop storage is not a directory")
		}
		acctStep(os.MkdirAll(filepath.Dir(marker), 0700))
		temp := filepath.Join(r.loopRoot(), ".tmp-"+pcUUID())
		acctStep(os.WriteFile(temp, op.item.Body, 0600))
		defer os.Remove(temp)
		if !matches() {
			result = "changed"
			return
		}
		// A loop from another machine waits here until a person turns it on.
		before := acctOptional(marker)
		mark := func(value []byte) {
			held := marker + ".tmp-" + pcUUID()
			defer os.Remove(held)
			acctStep(os.WriteFile(held, value, 0600))
			acctStep(os.Rename(held, marker))
		}
		mark([]byte("hold"))
		if err := os.Rename(temp, file); err != nil {
			if before == nil {
				os.Remove(marker)
			} else if string(before) == "approved" {
				mark(before)
			}
			panic(err)
		}
	})
	return result
}

// loop-merge.ts for the flat fields a loop has. Anything else goes to the
// newer side whole, as a loop that cannot be parsed does.
type acctLoopText struct {
	bom, body string
	lines     []string
	fields    map[string]any
}

var (
	acctLoopShape = regexp.MustCompile(`(?s)^(\x{FEFF}?)---\r?\n(.*?)\r?\n---(?:\r?\n|$)(.*)$`)
	acctLoopField = regexp.MustCompile(`^([A-Za-z_][\w-]*):[ \t]+(\S.*?)[ \t]*$`)
)

func acctLoopParsed(item *syncItem) *acctLoopText {
	parts := acctLoopShape.FindStringSubmatch(string(item.Body))
	if parts == nil || string([]rune(string(item.Body))) != string(item.Body) {
		return nil
	}
	out := &acctLoopText{bom: parts[1], body: parts[3], fields: map[string]any{}}
	for _, line := range strings.Split(parts[2], "\n") {
		line = strings.TrimSuffix(line, "\r")
		out.lines = append(out.lines, line)
		if strings.TrimSpace(line) == "" || strings.HasPrefix(line, "#") {
			continue
		}
		field := acctLoopField.FindStringSubmatch(line)
		if field == nil || strings.ContainsAny(field[2][:1], "|>&*!{[%@`") || strings.Contains(field[2], " #") || out.fields[field[1]] != nil {
			return nil
		}
		out.fields[field[1]] = field[2]
	}
	return out
}

func acctMergeLoop(m acctMerge) acctMerged {
	fallback := acctMerged{take: "remote"}
	if m.localWins() {
		fallback.take = "local"
	}
	if m.local.item == nil || m.remote.item == nil {
		return fallback
	}
	left, right := acctLoopParsed(m.local.item), acctLoopParsed(m.remote.item)
	var previous, body map[string]any
	if m.base != nil {
		old := acctLoopParsed(m.base)
		if old == nil {
			return fallback
		}
		previous, body = old.fields, map[string]any{"body": old.body}
	}
	if left == nil || right == nil {
		return fallback
	}
	fields := acctMergeFields(previous, left.fields, right.fields, m.localWins())
	text := acctMergeFields(body, map[string]any{"body": left.body}, map[string]any{"body": right.body}, m.localWins())["body"]
	switch {
	case acctAlike(left.fields, right.fields) && left.body == right.body:
		return fallback
	case acctAlike(fields, left.fields) && text == left.body:
		return acctMerged{take: "local"}
	case acctAlike(fields, right.fields) && text == right.body:
		return acctMerged{take: "remote"}
	}
	preferred := right
	if m.localWins() {
		preferred = left
	}
	lines, seen := []string{}, map[string]bool{}
	for _, line := range preferred.lines {
		if field := acctLoopField.FindStringSubmatch(line); field != nil && !strings.HasPrefix(line, "#") {
			value, kept := fields[field[1]]
			if seen[field[1]] = true; !kept {
				continue
			} else if value != field[2] {
				line = field[1] + ": " + value.(string)
			}
		}
		lines = append(lines, line)
	}
	rest := []string{}
	for key := range fields {
		if !seen[key] {
			rest = append(rest, key+": "+fields[key].(string))
		}
	}
	sort.Strings(rest)
	head := strings.Join(append(lines, rest...), "\n")
	return acctMerged{take: "merged", item: acctFileItem([]byte(preferred.bom+"---\n"+head+"\n---\n"+pcString(text)), nil)}
}

func acctMergeTask(m acctMerge, own func(any) bool) acctMerged {
	if m.local.item == nil || m.remote.item == nil {
		return acctMerged{take: "remote"}
	}
	activation := func(item *syncItem) map[string]any {
		task := acctItemObject(item)
		return map[string]any{"enabled": acctOn(task["enabled"]), "runsOn": task["runsOn"]}
	}
	merged := m.fields(func(item *syncItem) map[string]any {
		task := acctItemObject(item)
		out := map[string]any{}
		for key, v := range task {
			if key != "enabled" && key != "runsOn" {
				out[key] = v
			}
		}
		out["activation"] = activation(item)
		return out
	})
	owner, _ := merged["activation"].(map[string]any)
	delete(merged, "activation")
	here, there := activation(m.local.item), activation(m.remote.item)
	if m.base != nil && here["enabled"] != there["enabled"] {
		// Only one side turned it on, and the pause of the other may be a claim.
		if before := activation(m.base); before["enabled"] == false && (before["runsOn"] == nil || own(before["runsOn"]) == there["enabled"]) {
			if owner = there; here["enabled"] == true {
				owner = here
			}
		}
	}
	merged["enabled"], merged["runsOn"] = acctOn(owner["enabled"]), owner["runsOn"]
	return acctMerged{take: "merged", item: acctJSONItem(merged)}
}

func (r *acctRuntime) importTask(op acctOp, scope, id string) string {
	if !acctGitScope.MatchString(scope) {
		return "unavailable"
	}
	projects := r.projectsOf(scope)
	if len(projects) == 0 {
		return "unavailable"
	}
	var value map[string]any
	if op.item != nil {
		var ok bool
		if value, ok = op.object(); !ok || !acctTaskGood(value) || value["id"] != id || acctOn(value["enabled"]) && value["runsOn"] == nil {
			return "invalid"
		}
	}
	project, found := projects[0], 0
	var held map[string]any
	for _, at := range projects {
		for _, row := range r.syncTasks(at) {
			if pcString(row["loopFile"]) == "" && row["id"] == id {
				project, held = at, row
				found++
			}
		}
	}
	if found > 1 || held != nil && !acctTaskPortable(held) {
		return "unavailable"
	}
	task := acctTaskKey{scope, id}
	if op.item != nil {
		r.changeDeleted(func(d *acctDeleted) bool {
			if !slices.Contains(d.Deleted, [2]string{scope, id}) {
				return false
			}
			d.without(task)
			d.Pending = append(d.Pending, [3]string{project, scope, id})
			return true
		})
	}
	result := "applied"
	for range acctSwaps {
		p := r.taskFile(project)
		at := slices.IndexFunc(p.rows, func(raw json.RawMessage) bool { return acctTaskRow(raw)["id"] == id })
		var existing map[string]any
		loop := false
		if at >= 0 {
			if existing = acctTaskRow(p.rows[at]); pcString(existing["loopFile"]) != "" {
				loop, existing = true, nil
			}
		}
		var now *string
		if existing != nil {
			now = acctWholeOf(acctTaskItem(existing, r.tasks.active))
		}
		if !acctSame(now, op.expected) {
			return "changed"
		}
		var next json.RawMessage
		if value != nil {
			draft := map[string]any{}
			for key, v := range value {
				if key != "runsOn" {
					draft[key] = v
				}
			}
			draft["enabled"] = false
			for _, key := range []string{"targetSessionId", "cleanupWorktree"} {
				if v, had := existing[key]; had {
					draft[key] = v
				}
			}
			row, ok := r.consult("task", map[string]any{"id": id, "task": draft, "old": existing}).(map[string]any)
			if !ok {
				return "invalid"
			}
			for _, key := range []string{"runsOn", "takenOver"} {
				delete(row, key)
			}
			if value["runsOn"] != nil {
				row["runsOn"] = value["runsOn"]
			}
			here := r.tasks.local(value["runsOn"])
			row["syncEnabled"] = value["enabled"]
			row["enabled"] = acctOn(value["enabled"]) && here && acctOn(existing["enabled"])
			if here && acctOn(existing["takenOver"]) {
				row["takenOver"] = true
			}
			if !bytes.Equal(acctTaskItem(row, r.tasks.active).Body, op.item.Body) {
				return "invalid"
			}
			next = acctJSON(row)
		}
		busy := false
		acctLocked(r.projectFile(project), func() {
			fresh := r.taskFile(project)
			if !acctAlike(fresh.rows, p.rows) || r.identityOf(project) != scope {
				busy = true
				return
			}
			if existing == nil && value == nil {
				return
			}
			rows := []json.RawMessage{}
			for i, raw := range fresh.rows {
				if i != at {
					rows = append(rows, raw)
				} else if loop {
					rows = append(rows, acctTaskWith(raw, "id", pcUUID()))
				}
			}
			if next != nil {
				rows = append(rows, next)
			}
			fresh.rows = rows
			r.saveProject(project, fresh)
		})
		if busy {
			result = "unavailable"
			continue
		}
		if op.item != nil {
			r.forgetPresent(project, task)
		}
		if pcString(held["targetSessionId"]) != "" && acctOn(held["enabled"]) && (next == nil || !acctOn(acctTaskRow(next)["enabled"])) {
			r.tell("task-cancel", map[string]any{"project": project, "id": id})
		}
		return "applied"
	}
	return result
}

func (r *acctRuntime) tasksKind(at acctPlace) *acctAdapter {
	a := acctKnowledge("tasks")
	a.idle, a.delay, a.scopeOf = false, acctUsual, acctScopeFirst
	r.tasks = acctTaskDevices{at.device, append(slices.Clone(at.earlier), at.device)}
	devices := r.tasks
	r.tellDevices()
	a.release = func() {
		if r.tasks.active == devices.active {
			r.tasks.active = ""
			r.tellDevices()
		}
	}
	a.merge = func(m acctMerge) acctMerged {
		if acctScopeFirst(m.key) == "loops" {
			return acctMergeLoop(m)
		}
		return acctMergeTask(m, devices.local)
	}
	a.recorded = func(key string) bool { return acctScopeFirst(key) != "loops" }
	a.forget = func(keys []string) {
		tasks := []acctTaskKey{}
		for _, key := range keys {
			if parts := acctParts(key); len(parts) > 1 {
				tasks = append(tasks, acctTaskKey{parts[0], parts[1]})
			}
		}
		if len(tasks) > 0 {
			r.changeDeleted(func(d *acctDeleted) bool { return d.without(tasks...) })
		}
	}
	keyOf := func(t acctTaskKey) string {
		if !acctGitScope.MatchString(t.scope) || t.id == "" || t.id != norm.NFC.String(t.id) {
			return ""
		}
		return acctScopeKey(t.scope, t.id)
	}
	a.list = func() acctListing {
		out := acctListing{scopes: map[string]bool{}}
		out.scope("loops", func() ([]acctKnown, bool) { return r.loops(), true })
		r.settleDeleted()
		recorded := r.deletedTasks()
		holders, unread := map[string]string{}, map[string]bool{}
		adopted, scanned := []acctTaskKey{}, []string{}
		for _, scope := range r.identities() {
			counts, loaded := map[string]int{}, false
			loops, seen := []acctTaskKey{}, []string{}
			owners := map[string]string{}
			out.scope(scope, func() (rows []acctKnown, known bool) {
				found := []map[string]any{}
				for _, project := range r.projectsOf(scope) {
					for _, row := range r.syncTasks(project) {
						if id := pcString(row["id"]); pcString(row["loopFile"]) == "" {
							found = append(found, row)
							counts[id]++
							holders[keyOf(acctTaskKey{scope, id})] = project
						} else if r.tasks.owns(row) {
							loops = append(loops, acctTaskKey{scope, id})
							owners[id] = project
						}
					}
					seen = append(seen, project)
				}
				loaded = true
				for _, row := range found {
					id := pcString(row["id"])
					known := acctKnown{id: id, fingerprint: acctWhole(acctTaskItem(row, r.tasks.active)), bound: !acctTaskPortable(row)}
					if counts[id] > 1 {
						known.id = ""
					}
					rows = append(rows, known)
				}
				return rows, true
			})
			if !loaded {
				unread[scope] = true
			}
			if !loaded || !acctGitScope.MatchString(scope) {
				continue
			}
			for _, loop := range loops {
				if !slices.Contains(recorded.Checked, owners[loop.id]) && counts[loop.id] == 0 && !strings.HasPrefix(loop.id, "loop:") {
					adopted = append(adopted, loop)
				}
			}
			for _, project := range seen {
				if !slices.Contains(recorded.Checked, project) {
					scanned = append(scanned, project)
				}
			}
		}
		if len(adopted) > 0 || len(scanned) > 0 {
			r.changeDeleted(func(d *acctDeleted) bool {
				changed := false
				for _, task := range adopted {
					changed = d.add(task) || changed
				}
				for _, project := range scanned {
					if !slices.Contains(d.Checked, project) {
						d.Checked, changed = append(d.Checked, project), true
					}
				}
				recorded = *d
				return changed
			})
		}
		broken := []acctTaskKey{}
		for _, t := range recorded.Deleted {
			task := acctTaskKey{t[0], t[1]}
			key := keyOf(task)
			if key == "" {
				broken = append(broken, task)
			} else if project, held := holders[key]; held {
				r.forgetPresent(project, task)
			} else if !unread[task.scope] {
				out.deletedKeys = append(out.deletedKeys, key)
			}
		}
		if len(broken) > 0 {
			r.changeDeleted(func(d *acctDeleted) bool { return d.without(broken...) })
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		parts := acctParts(key)
		if len(parts) == 2 && parts[0] == "loops" {
			if raw := r.loop(parts[1]); raw != nil {
				item := acctFileItem(raw, nil)
				return item, acctWhole(item)
			}
		} else if len(parts) == 2 {
			found := []*syncItem{}
			for _, project := range r.projectsOf(parts[0]) {
				for _, row := range r.syncTasks(project) {
					if row["id"] == parts[1] && pcString(row["loopFile"]) == "" {
						found = append(found, acctTaskItem(row, r.tasks.active))
					}
				}
			}
			if len(found) == 1 {
				return found[0], acctWhole(found[0])
			}
		}
		panic(errors.New("Task definition is unavailable"))
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEntries(ops, func(op acctOp) string {
			parts := acctParts(op.key)
			switch {
			case len(parts) != 2:
				return "invalid"
			case parts[0] == "loops":
				return r.importLoop(op, parts[1])
			}
			return r.importTask(op, parts[0], parts[1])
		})
	}
	a.print = func() string {
		out := acctStamp(filepath.Join(r.dir, "project-identities.json"))
		for _, identity := range r.identities() {
			for _, project := range r.projectsOf(identity) {
				for _, row := range r.taskFile(project).rows {
					task := acctTaskRow(row)
					out += "\n" + project + string(acctTaskItem(task, r.tasks.active).Body) + pcString(task["targetSessionId"]) + pcString(task["loopFile"])
				}
			}
		}
		for _, loop := range r.loops() {
			out += "\n" + loop.id + loop.fingerprint
		}
		return out
	}
	a.snapshot = acctCopies(a)
	return a
}
