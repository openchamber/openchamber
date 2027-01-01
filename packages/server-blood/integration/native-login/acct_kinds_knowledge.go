package main

import (
	"bytes"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// memory.ts, notes.ts, plans.ts and knowledge-support.ts. The entries live in
// the files the rest of this server writes: pcStore holds its lock for notes,
// todos and plans, and memory takes the turn of the Memory panel.

var (
	acctGitScope = regexp.MustCompile(`^git_[a-f0-9]{32}$`)
	acctPatterns = regexp.MustCompile(`^[a-zA-Z0-9._:-]+$`)
)

func acctKnowledge(ns string) *acctAdapter {
	return &acctAdapter{ns: ns, idle: true, merge: func(m acctMerge) acctMerged {
		if m.local.item == nil || m.remote.item == nil {
			return acctMerged{take: "remote"}
		}
		return acctMerged{take: "merged", item: acctJSONItem(m.fields(acctItemObject))}
	}}
}

func acctWhole(item *syncItem) string {
	return acctRevision([]byte(item.ContentType + ":" + string(acctJSON(item.Meta)) + ":" + acctRevision(item.Body)))
}

func acctWholeOf(item *syncItem) *string {
	if item == nil {
		return nil
	}
	return acctText(acctWhole(item))
}

// snapshotItems: a copy of everything before the first sync changes it.
func acctCopies(a *acctAdapter) func(string) {
	return func(dir string) {
		for _, row := range a.list().items {
			item, _ := a.read(row.key)
			acctDurable(filepath.Join(dir, acctRevision([]byte(row.key))+".json"), acctJSON(struct {
				Key  string         `json:"key"`
				Type string         `json:"contentType"`
				Meta map[string]any `json:"meta"`
				Body []byte         `json:"body"`
			}{row.key, item.ContentType, item.Meta, item.Body}))
		}
	}
}

// The checkouts of a repository on this machine, in the order main asks them.
func (r *acctRuntime) projectsOf(identity string) []string {
	out := []string{}
	v, _ := acctParse(acctOptional(filepath.Join(r.dir, "project-identities.json")))
	projects, _ := acctOwn(v, "projects")
	rows, _ := projects.(map[string]any)
	for project, row := range rows {
		held, _ := acctOwn(row, "identity")
		if id, _ := acctOwn(held, "id"); id == identity {
			out = append(out, project)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return slices.Compare(utf16.Encode([]rune(out[i])), utf16.Encode([]rune(out[j]))) < 0
	})
	return out
}

func acctScopeKey(scope, id string) string { return acctKey(append(strings.Split(scope, "/"), id)...) }

type acctKnown struct {
	id, fingerprint string
	bound           bool
}

// listedScope. load answers false when this machine cannot tell what is there.
func (out *acctListing) scope(scope string, load func() ([]acctKnown, bool)) {
	if out.scopes == nil {
		out.scopes = map[string]bool{}
	}
	out.scopes[scope] = false
	acctTry(func() {
		rows, known := load()
		items, skipped := []acctLocal{}, []acctTitle{}
		for _, row := range rows {
			if row.id == "" || row.id != norm.NFC.String(row.id) {
				continue
			}
			key := acctScopeKey(scope, row.id)
			if row.bound || strings.HasPrefix(scope, "path_") || strings.HasPrefix(scope, "project/path_") {
				skipped = append(skipped, acctTitle{Key: key, Title: row.id, Reason: "machine-bound"})
			} else {
				items = append(items, acctLocal{key, scope, row.fingerprint})
			}
		}
		out.items = append(out.items, items...)
		out.skipped = append(out.skipped, skipped...)
		out.scopes[scope] = known && len(rows) == len(items)
	})
}

// entryResult.
func (op acctOp) ended(result string) acctResult {
	switch result {
	case "applied":
		return acctApplied(op.key, acctWholeOf(op.item))
	case "changed":
		return acctResultOf(op.key, "changed", "")
	case "invalid":
		return acctResultOf(op.key, "rejected", "Item cannot be stored without changing its definition")
	case "missing-dependency":
		return acctResultOf(op.key, "deferred", "A linked plan or todo must sync first")
	}
	return acctResultOf(op.key, "deferred", "Personal storage is unavailable for this project")
}

func acctEntries(ops []acctOp, apply func(acctOp) string) []acctResult {
	return acctEach(ops, "Personal storage could not be read or written", func(op acctOp) acctResult { return op.ended(apply(op)) })
}

func (op acctOp) object() (map[string]any, bool) {
	if op.item.ContentType != acctJSONType || len(op.item.Meta) > 0 {
		return nil, false
	}
	v, ok := acctParse(op.item.Body)
	m, object := v.(map[string]any)
	return m, ok && object
}

// What a strict zod object takes, one field at a time.
type acctFields struct {
	m    map[string]any
	seen map[string]bool
	bad  bool
}

func acctStrict(m map[string]any) *acctFields { return &acctFields{m: m, seen: map[string]bool{}} }
func (f *acctFields) take(key string, must bool) (any, bool) {
	v, found := f.m[key]
	f.seen[key] = true
	f.bad = f.bad || must && !found
	return v, found
}

// z.string().trim().min(1).max(limit): a value with spaces around is another one.
func (f *acctFields) text(key string, must bool, limit int) {
	if v, found := f.take(key, must); found {
		text, ok := v.(string)
		f.bad = f.bad || !ok || text == "" || pcTrim(text) != text || limit > 0 && pcUnits(text) > limit
	}
}
func (f *acctFields) time(key string, must bool) {
	if v, found := f.take(key, must); found {
		at, ok := v.(float64)
		f.bad = f.bad || !ok || at < 0 || math.IsInf(at, 0)
	}
}
func (f *acctFields) flag(key string) {
	v, _ := f.take(key, true)
	_, ok := v.(bool)
	f.bad = f.bad || !ok
}
func (f *acctFields) among(key string, values ...string) {
	v, _ := f.take(key, true)
	text, _ := v.(string)
	f.bad = f.bad || !slices.Contains(values, text)
}
func (f *acctFields) good() bool {
	for key := range f.m {
		f.bad = f.bad || !f.seen[key]
	}
	return !f.bad
}

// Memory.
func acctMemoryGood(m map[string]any) bool {
	f := acctStrict(m)
	f.text("id", true, 0)
	f.text("title", true, 60)
	f.text("body", true, 2000)
	f.among("type", "fact", "preference", "reference")
	f.time("createdAt", true)
	f.time("updatedAt", true)
	f.text("sessionId", false, 0)
	return f.good()
}

// The entries of a memory file, as sanitizeEntries of main leaves them.
func acctMemory(file string, limit int) []map[string]any {
	raw, err := os.ReadFile(file)
	if pcGone(err) {
		return nil
	} else if err != nil {
		panic(err)
	}
	v, _ := acctParse(raw)
	held, _ := acctOwn(v, "entries")
	rows, ok := held.([]any)
	if !ok {
		acctMissing("Stored agent memory is malformed")
	}
	out, seen := []map[string]any{}, map[string]bool{}
	for _, row := range rows {
		m, _ := row.(map[string]any)
		id, title, body := pcTrim(m["id"]), pcClip(pcTrim(m["title"]), 60), pcTrim(pcClip(pcString(m["body"]), 2000))
		if len(out) >= limit || id == "" || title == "" || body == "" || seen[id] {
			continue
		}
		seen[id] = true
		at := func(key string, otherwise float64) float64 {
			if v, ok := m[key].(float64); ok && v >= 0 {
				return v
			}
			return otherwise
		}
		entry := map[string]any{"id": id, "title": title, "body": body, "type": "fact", "createdAt": at("createdAt", 0)}
		entry["updatedAt"] = at("updatedAt", entry["createdAt"].(float64))
		if kind := m["type"]; kind == "preference" || kind == "reference" {
			entry["type"] = kind
		}
		if session := pcTrim(m["sessionId"]); session != "" {
			entry["sessionId"] = session
		}
		out = append(out, entry)
	}
	if len(out) != len(rows) {
		acctMissing("Stored agent memory has incomplete entries")
	}
	acctNewest(out)
	return out
}

func acctNewest(rows []map[string]any) {
	sort.SliceStable(rows, func(i, j int) bool { return rows[i]["updatedAt"].(float64) > rows[j]["updatedAt"].(float64) })
}

// The Memory panel, the agents and the tidying pass change memory in turns.
func (r *acctRuntime) memoryTurn(run func()) {
	if r.memoryGate == nil {
		r.memoryGate = make(chan struct{}, 1)
	}
	r.await(func() { r.memoryGate <- struct{}{} })
	defer func() {
		r.tell("memory-done", map[string]any{})
		<-r.memoryGate
	}()
	if r.consult("memory-turn", nil) != true {
		acctMissing("Agent memory is busy")
	}
	run()
}

func (r *acctRuntime) memoryKind() *acctAdapter {
	a := acctKnowledge("memory")
	scopeOf := func(key string) string {
		parts := acctExact(key)
		return strings.Join(parts[:max(0, len(parts)-1)], "/")
	}
	// The file of a scope, and the checkout whose windows hear of a change.
	target := func(scope string) (file, project string, limit int) {
		if scope == "global" {
			return filepath.Join(r.dir, "memory.json"), "", 60
		}
		identity, found := strings.CutPrefix(scope, "project/")
		if projects := r.projectsOf(identity); found && len(projects) > 0 && acctPatterns.MatchString(identity) {
			return filepath.Join(r.dir, "projects", pcStem(identity), "memory.json"), projects[0], 200
		}
		return "", "", 0
	}
	a.scopeOf = scopeOf
	a.list = func() (out acctListing) {
		scopes := []string{"global"}
		for _, identity := range r.identities() {
			scopes = append(scopes, "project/"+identity)
		}
		for _, scope := range scopes {
			out.scope(scope, func() (rows []acctKnown, known bool) {
				file, _, limit := target(scope)
				if file == "" {
					return nil, false
				}
				for _, entry := range acctMemory(file, limit) {
					rows = append(rows, acctKnown{id: entry["id"].(string), fingerprint: acctWhole(acctJSONItem(entry))})
				}
				return rows, true
			})
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		parts := acctExact(key)
		if file, _, limit := target(scopeOf(key)); file != "" {
			for _, entry := range acctMemory(file, limit) {
				if entry["id"] == parts[len(parts)-1] {
					item := acctJSONItem(entry)
					return item, acctWhole(item)
				}
			}
		}
		acctMissing("Memory entry is unavailable")
		return nil, ""
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEntries(ops, func(op acctOp) (result string) {
			scope := scopeOf(op.key)
			file, project, limit := target(scope)
			if file == "" || project != "" && !acctGitScope.MatchString(strings.TrimPrefix(scope, "project/")) {
				return "unavailable"
			}
			parts := acctExact(op.key)
			id := parts[len(parts)-1]
			var value map[string]any
			if op.item != nil {
				var ok bool
				if value, ok = op.object(); !ok || !acctMemoryGood(value) {
					return "invalid"
				}
			}
			r.memoryTurn(func() {
				if now, _, _ := target(scope); now != file {
					result = "unavailable"
					return
				}
				rows := acctMemory(file, limit)
				at := slices.IndexFunc(rows, func(row map[string]any) bool { return row["id"] == id })
				var current *syncItem
				if at >= 0 {
					current = acctJSONItem(rows[at])
				}
				if !acctSame(acctWholeOf(current), op.expected) {
					result = "changed"
					return
				}
				if result = "applied"; at < 0 && value == nil {
					return
				}
				if at >= 0 {
					rows = slices.Delete(rows, at, at+1)
				}
				if value != nil {
					if value["id"] != id || len(rows) >= limit {
						result = "invalid"
						return
					}
					rows = append(rows, value)
				}
				// A text that looks like an instruction to the agent is marked.
				texts, out := []string{}, []any{}
				for _, row := range rows {
					texts = append(texts, pcString(row["title"])+"\n"+pcString(row["body"]))
				}
				marks, ok := r.consult("memory-flagged", texts).([]any)
				if !ok || len(marks) != len(rows) {
					acctMissing("Agent memory is unavailable")
				}
				for i, row := range rows {
					entry := acctOrdered(row, "id", "title", "body", "type", "createdAt", "updatedAt")
					if marks[i] == true {
						entry = entry.with("flagged", true)
					}
					if session, found := row["sessionId"]; found {
						entry = entry.with("sessionId", session)
					}
					out = append(out, entry)
				}
				acctStep(pcReplace(file, bytes.TrimSpace(acctPretty(struct {
					Version int   `json:"version"`
					Entries []any `json:"entries"`
				}{1, out})), true))
				r.tell("told", map[string]any{"kind": "memory", "project": project})
			})
			return result
		})
	}
	a.print = func() string {
		out := acctStamps(filepath.Join(r.dir, "memory.json"), filepath.Join(r.dir, "project-identities.json"))
		for _, identity := range r.identities() {
			out += acctStamp(filepath.Join(r.dir, "projects", pcStem(identity), "memory.json")) + "\n"
		}
		return out
	}
	a.snapshot = acctCopies(a)
	return a
}

// An object whose fields keep the order they were given in.
type acctFieldsInOrder []struct {
	key string
	v   any
}

func acctOrdered(m map[string]any, keys ...string) (out acctFieldsInOrder) {
	for _, key := range keys {
		if v, found := m[key]; found {
			out = out.with(key, v)
		}
	}
	return out
}
func (o acctFieldsInOrder) with(key string, v any) acctFieldsInOrder {
	return append(o, struct {
		key string
		v   any
	}{key, v})
}
func (o acctFieldsInOrder) MarshalJSON() ([]byte, error) {
	out := []byte("{")
	for i, row := range o {
		if i > 0 {
			out = append(out, ',')
		}
		out = append(append(append(out, acctJSON(row.key)...), ':'), acctJSON(row.v)...)
	}
	return append(out, '}'), nil
}

// Notes, todos and plans: the entries of context.json, held like a request holds them.
func (r *acctRuntime) context(project, scope string, run func(*pcStore) string) (result string) {
	func() {
		pcLock.Lock()
		defer pcLock.Unlock()
		store := &pcStore{call: pcCall{Profile: r.dir, Id: project, Storage: scope, Shared: len(r.projectsOf(scope)) > 1}, dir: filepath.Join(r.dir, "projects")}
		if !acctPatterns.MatchString(project) {
			acctMissing("projectId contains unsupported characters")
		}
		result = run(store)
		if store.changed {
			r.tell("told", map[string]any{"kind": "context", "project": project})
		}
	}()
	return result
}

// The fields of a stored row as JSON of any other server of ours has them.
func acctPlain(row any) map[string]any {
	v, ok := acctParse(pcCompact(row))
	if !ok {
		acctMissing("Stored project context is malformed")
	}
	return v.(map[string]any)
}

func acctStoredRow(v map[string]any) pcObject {
	out, err := pcParse(acctJSON(v))
	if err != nil {
		panic(err)
	}
	return out.(pcObject)
}

func acctNoteGood(m map[string]any) bool {
	f := acctStrict(m)
	f.text("id", true, 0)
	f.time("createdAt", true)
	f.text("planId", false, 0)
	f.text("body", true, 3000)
	f.time("updatedAt", true)
	f.among("source", "manual", "selection", "agent")
	f.flag("pinned")
	if v, found := f.take("origin", false); found {
		origin, ok := v.(map[string]any)
		in := acctStrict(origin)
		in.text("sessionId", true, 0)
		in.text("messageId", false, 0)
		f.bad = f.bad || !ok || !in.good()
	}
	return f.good()
}

func acctTodoGood(m map[string]any) bool {
	f := acctStrict(m)
	f.text("id", true, 0)
	f.time("createdAt", true)
	f.text("planId", false, 0)
	f.text("text", true, 1000)
	f.flag("completed")
	if v, found := f.take("dependsOn", false); found {
		rows, ok := v.([]any)
		seen := map[string]bool{}
		for _, row := range rows {
			text, is := row.(string)
			ok = ok && is && text != "" && pcTrim(text) == text && !seen[text]
			seen[text] = true
		}
		f.bad = f.bad || !ok || len(rows) == 0
	}
	return f.good()
}

func acctPut(rows []any, id string, value pcObject) []any {
	at := pcFind(rows, id)
	switch {
	case at < 0 && value == nil:
		return rows
	case at < 0:
		return append(slices.Clone(rows), value)
	case value == nil:
		return pcWithout(rows, at)
	}
	return pcSwap(rows, at, value)
}

func acctParsed(v any) (any, error) {
	out, ok := acctParse(acctJSON(v))
	if !ok {
		return nil, errors.New("not JSON")
	}
	return out, nil
}

func acctStep(err error) {
	if err != nil {
		panic(err)
	}
}

// The files a project keeps its notes, todos and plans in.
func (r *acctRuntime) contextPrint(plans bool) string {
	out := acctStamp(filepath.Join(r.dir, "project-identities.json"))
	for _, identity := range r.identities() {
		out += "\n" + acctStamp(filepath.Join(r.dir, "projects", pcStem(identity), "context.json"))
		for _, project := range r.projectsOf(identity) {
			out += "\n" + acctStamp(filepath.Join(r.dir, "projects", pcStem(project)+".json"))
		}
		if plans {
			rows, _ := os.ReadDir(filepath.Join(r.dir, "projects", pcStem(identity), "plans"))
			for _, row := range rows {
				out += "\n" + row.Name() + acctStamp(filepath.Join(r.dir, "projects", pcStem(identity), "plans", row.Name()))
			}
		}
	}
	return out
}

func (r *acctRuntime) contextKind(ns string) *acctAdapter {
	a := acctKnowledge(ns)
	good, most, parse := acctNoteGood, 200, pcNotes
	if ns == "todos" {
		good, most, parse = acctTodoGood, 500, pcTodos
	}
	a.scopeOf = acctScopeFirst
	load := func(scope string) (rows []map[string]any, known bool) {
		for _, project := range r.projectsOf(scope) {
			r.context(project, scope, func(s *pcStore) string {
				doc, err := s.read()
				acctStep(err)
				if s.file != "" {
					return ""
				}
				known = true
				for _, row := range pcRows(doc, ns) {
					rows = append(rows, acctPlain(row))
				}
				return ""
			})
			if known {
				return rows, true
			}
		}
		return nil, false
	}
	a.list = func() (out acctListing) {
		for _, scope := range r.identities() {
			out.scope(scope, func() (rows []acctKnown, known bool) {
				held, known := load(scope)
				for _, row := range held {
					rows = append(rows, acctKnown{id: row["id"].(string), fingerprint: acctWhole(acctJSONItem(row))})
				}
				return rows, known
			})
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		if parts := acctExact(key); len(parts) > 1 {
			rows, _ := load(parts[0])
			for _, row := range rows {
				if row["id"] == parts[1] {
					item := acctJSONItem(row)
					return item, acctWhole(item)
				}
			}
		}
		acctMissing("Personal project entry is unavailable")
		return nil, ""
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEntries(ops, func(op acctOp) string {
			parts := acctExact(op.key)
			if len(parts) != 2 {
				return "invalid"
			}
			scope, id := parts[0], parts[1]
			if !acctGitScope.MatchString(scope) {
				return "unavailable"
			}
			var value pcObject
			if op.item != nil {
				v, ok := op.object()
				if !ok || !good(v) {
					return "invalid"
				}
				value = acctStoredRow(v)
			}
			for _, project := range r.projectsOf(scope) {
				if result := r.context(project, scope, func(s *pcStore) string {
					if !slices.Contains(r.projectsOf(scope), project) {
						return "unavailable"
					}
					doc, err := s.read()
					acctStep(err)
					if s.file != "" {
						return "unavailable"
					}
					rows := pcRows(doc, ns)
					var current *syncItem
					if at := pcFind(rows, id); at >= 0 {
						current = acctJSONItem(acctPlain(rows[at]))
					}
					if !acctSame(acctWholeOf(current), op.expected) {
						return "changed"
					}
					if value != nil && value["id"] != id {
						return "invalid"
					}
					input := acctPut(rows, id, value)
					next := parse(input, "0")
					if len(input) > most || len(next) != len(input) {
						return "invalid"
					}
					if ns == "todos" {
						at := pcFind(next, id)
						if at >= 0 {
							row := next[at].(pcObject)
							if plan := pcString(row["planId"]); plan != "" {
								there, err := s.planExists(doc, plan)
								if acctStep(err); !there {
									return "missing-dependency"
								}
							}
							for _, target := range pcList(row["dependsOn"]) {
								if pcFind(next, pcString(target)) < 0 {
									return "missing-dependency"
								}
							}
						} else if slices.ContainsFunc(next, func(row any) bool { return slices.Contains(pcList(row.(pcObject)["dependsOn"]), any(id)) }) {
							return "missing-dependency"
						}
						if pcTodoGraph(rows, next) != nil {
							return "invalid"
						}
					}
					acctStep(s.write(pcWith(doc, ns, next)))
					return "applied"
				}); result != "unavailable" {
					return result
				}
			}
			return "unavailable"
		})
	}
	a.print = func() string { return r.contextPrint(false) }
	a.snapshot = acctCopies(a)
	return a
}

func acctScopeFirst(key string) string {
	if parts := acctExact(key); len(parts) > 0 {
		return parts[0]
	}
	return ""
}

func acctPlanGood(m map[string]any) bool {
	f := acctStrict(m)
	f.text("id", true, 0)
	f.text("title", true, 160)
	f.time("createdAt", true)
	f.time("updatedAt", false)
	f.flag("pinned")
	file, _ := f.take("file", true)
	return f.good() && pcFile.MatchString(pcString(file))
}

func (r *acctRuntime) plansKind() *acctAdapter {
	a := acctKnowledge("plans")
	titles := map[string]string{}
	a.scopeOf = acctScopeFirst
	a.merge = func(m acctMerge) acctMerged {
		if m.local.item == nil || m.remote.item == nil {
			return acctMerged{take: "remote"}
		}
		merged := syncMergeText(m.base, m.local.item, m.remote.item)
		if merged["chunks"] != nil {
			regions := 0
			for _, chunk := range acctMust(acctParsed(merged["chunks"])).([]any) {
				if kind, _ := acctOwn(chunk, "type"); kind == "conflict" {
					regions++
				}
			}
			return acctMerged{take: "conflict", regions: regions}
		}
		return acctMerged{take: "merged", item: acctFileItem(merged["merged"].([]byte), m.fields(func(item *syncItem) map[string]any { return item.Meta }))}
	}
	a.titleOf = func(key string) string {
		if title, found := titles[key]; found {
			return title
		}
		if parts := acctExact(key); len(parts) > 0 {
			return parts[len(parts)-1]
		}
		return key
	}
	meta := func(row any) map[string]any {
		out := acctPlain(row)
		delete(out, "shared")
		return out
	}
	load := func(s *pcStore, row any) *syncItem {
		path, err := s.planPath(row.(pcObject))
		acctStep(err)
		raw, found, err := pcReadPlan(path)
		if acctStep(err); !found {
			acctMissing("Personal plan file is unavailable")
		}
		return acctFileItem([]byte(raw), meta(row))
	}
	personal := func(doc pcObject, id string) any {
		rows := pcRows(doc, "plans")
		if at := pcFind(rows, id); at >= 0 && rows[at].(pcObject)["shared"] != true {
			return rows[at]
		}
		return nil
	}
	a.list = func() (out acctListing) {
		for _, scope := range r.identities() {
			out.scope(scope, func() (rows []acctKnown, known bool) {
				projects := r.projectsOf(scope)
				if len(projects) == 0 {
					return nil, false
				}
				r.context(projects[0], scope, func(s *pcStore) string {
					doc, err := s.local()
					acctStep(err)
					for _, row := range pcRows(doc, "plans") {
						plan := row.(pcObject)
						if plan["shared"] == true {
							continue
						}
						id := pcString(plan["id"])
						titles[scope+"/"+id] = pcString(plan["title"])
						path, err := s.planPath(plan)
						acctStep(err)
						stat, err := os.Lstat(path)
						if err != nil || !stat.Mode().IsRegular() {
							rows = append(rows, acctKnown{})
							continue
						}
						rows = append(rows, acctKnown{id: id, fingerprint: acctRevision([]byte(acctStampOf(stat) + ":" + string(acctJSON(acctPlain(plan)))))})
					}
					return ""
				})
				return rows, true
			})
		}
		return out
	}
	a.read = func(key string) (item *syncItem, revision string) {
		if parts := acctExact(key); len(parts) > 1 {
			if projects := r.projectsOf(parts[0]); len(projects) > 0 {
				r.context(projects[0], parts[0], func(s *pcStore) string {
					doc, err := s.local()
					acctStep(err)
					if row := personal(doc, parts[1]); row != nil {
						item = load(s, row)
					}
					return ""
				})
			}
		}
		if item == nil {
			acctMissing("Personal plan is unavailable")
		}
		return item, acctWhole(item)
	}
	a.resolve = func(key, text, expected string) (done bool) {
		parts := acctExact(key)
		if len(parts) != 2 {
			return false
		}
		projects := r.projectsOf(parts[0])
		if len(projects) == 0 {
			return false
		}
		acctTry(func() {
			r.context(projects[0], parts[0], func(s *pcStore) string {
				s.call.Item = parts[1]
				view, err := s.savePlan(pcObject{"raw": text, "expectedRaw": expected})
				done = err == nil && view != nil
				return ""
			})
		})
		return done
	}
	a.apply = func(ops []acctOp) []acctResult {
		return acctEntries(ops, func(op acctOp) string {
			valid := op.item != nil && acctPlanGood(op.item.Meta)
			if valid {
				titles[op.key] = op.item.Meta["title"].(string)
			}
			parts := acctExact(op.key)
			if len(parts) != 2 {
				return "invalid"
			}
			scope, id := parts[0], parts[1]
			projects := r.projectsOf(scope)
			if !acctGitScope.MatchString(scope) || len(projects) == 0 {
				return "unavailable"
			}
			if op.item != nil && (!valid || len(op.item.Body) > pcPlanBytes || op.item.ContentType != syncFileType || !utf8.Valid(op.item.Body)) {
				return "invalid"
			}
			return r.context(projects[0], scope, func(s *pcStore) string { return r.importPlan(s, op, id, personal, load) })
		})
	}
	a.print = func() string { return r.contextPrint(true) }
	a.snapshot = acctCopies(a)
	return a
}

func acctStampOf(stat os.FileInfo) string {
	return fmt.Sprintf("%d:%d:%d", stat.ModTime().UnixNano(), stat.Size(), stat.Mode())
}

// importPersonalPlan.
func (r *acctRuntime) importPlan(s *pcStore, op acctOp, id string, personal func(pcObject, string) any, load func(*pcStore, any) *syncItem) string {
	if !slices.Contains(r.projectsOf(s.call.Storage), s.call.Id) {
		return "unavailable"
	}
	doc, err := s.local()
	acctStep(err)
	rows := pcRows(doc, "plans")
	existing := personal(doc, id)
	if existing == nil && pcFind(rows, id) >= 0 || strings.HasPrefix(id, "shared:") {
		return "unavailable"
	}
	var previous *syncItem
	if existing != nil {
		previous = load(s, existing)
	}
	if !acctSame(acctWholeOf(previous), op.expected) {
		return "changed"
	}
	var value pcObject
	if op.item != nil {
		if value = acctStoredRow(op.item.Meta); value["id"] != id {
			return "invalid"
		}
		value["shared"] = false
	}
	input := acctPut(rows, id, value)
	plans := pcPlans(input, "0")
	if len(input) > 500 || len(plans) != len(input) {
		return "invalid"
	}
	if value == nil {
		if existing == nil {
			return "applied"
		}
		path, err := s.planPath(existing.(pcObject))
		acctStep(err)
		next, _ := pcUnlinked(doc, id)
		acctStep(s.write(pcSession(pcWith(next, "plans", plans), id, nil)))
		if err = os.Remove(path); err != nil && !pcGone(err) {
			panic(err)
		}
		return "applied"
	}
	raw := string(op.item.Body)
	path, err := s.planPath(value)
	acctStep(err)
	content, found, err := pcReadPlan(path)
	acctStep(err)
	same := existing != nil && existing.(pcObject)["file"] == value["file"]
	if same && (!found || content != string(previous.Body)) {
		return "changed"
	}
	if !same && (!found || content != raw) {
		if _, err = os.Lstat(path); err == nil {
			return "invalid"
		} else if !pcGone(err) {
			panic(err)
		}
	}
	if !found || content != raw {
		acctStep(pcReplace(path, []byte(raw), false))
	}
	if err = s.write(pcWith(doc, "plans", plans)); err != nil {
		if now, there, _ := pcReadPlan(path); (!found || content != raw) && there && now == raw {
			if !found {
				os.Remove(path)
			} else {
				_ = pcReplace(path, []byte(content), false)
			}
		}
		panic(err)
	}
	return "applied"
}
