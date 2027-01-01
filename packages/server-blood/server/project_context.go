// Storage for the local Blood project-context worker. The worker holds
// the same writer and settings locks as Sync for the entire call.
package main

// #include <stdint.h>
import "C"

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"

	"ocplace/plat"
)

type pcObject = map[string]any
type pcCall struct {
	knowledge                       string
	Root, Checkout, VerifiedSession string
	RootDev, RootInode              uint64
	Writable                        bool
	Route                           int
	Profile, Scope, Item, Body      string
	Dev, Inode                      uint64
}

var pcID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$`)
var pcFile = regexp.MustCompile(`^[a-zA-Z0-9._-]{1,237}\.md$`)
var pcScope = regexp.MustCompile(`^(git_[0-9a-f]{32}|path_[A-Za-z0-9_-]{1,195})$`)
var pcSlug = regexp.MustCompile(`[^a-z0-9]+`)
var pcUnavailable = errors.New("project storage unavailable")
var pcConflict = errors.New("project content changed")

func pcRandom() string {
	var b [16]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func pcUUID() string {
	var b [16]byte
	rand.Read(b[:])
	b[6] = b[6]&15 | 64
	b[8] = b[8]&63 | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

var pcRun = pcRandom()

func pcString(v any) string { s, _ := v.(string); return s }
func pcClip(s string, n int) string {
	for i, r := range s {
		n--
		if r > 65535 {
			n--
		}
		if n < 0 {
			return s[:i]
		}
	}
	return s
}

// Preserve exact integers and unknown fields. Duplicate keys cannot be
// round-tripped and would make the selected item ambiguous.
func pcValue(d *json.Decoder, depth int) (any, error) {
	if depth > 64 {
		return nil, pcUnavailable
	}
	t, err := d.Token()
	if err != nil {
		return nil, err
	}
	switch t {
	case json.Delim('{'):
		m := pcObject{}
		for d.More() {
			key, err := d.Token()
			k, ok := key.(string)
			if _, dup := m[k]; err != nil || !ok || dup {
				return nil, pcUnavailable
			}
			m[k], err = pcValue(d, depth+1)
			if err != nil {
				return nil, err
			}
		}
		_, err = d.Token()
		return m, err
	case json.Delim('['):
		a := []any{}
		for d.More() {
			x, err := pcValue(d, depth+1)
			if err != nil {
				return nil, err
			}
			a = append(a, x)
		}
		_, err = d.Token()
		return a, err
	}
	return t, nil
}

func pcDecode(raw []byte) pcObject {
	if !utf8.Valid(raw) || !json.Valid(raw) {
		return nil
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	v, err := pcValue(d, 0)
	if err != nil {
		return nil
	}
	m, _ := v.(pcObject)
	return m
}

func pcRead(dir *os.File, name string, limit int64) ([]byte, error) {
	return pcReadMode(dir, name, limit, 0077)
}

func pcSharedRead(dir *os.File, name string, limit int64) ([]byte, error) {
	return pcReadMode(dir, name, limit, 0022)
}

func pcPlanRoot(c pcCall) (*os.File, error) {
	if !filepath.IsAbs(c.Root) || filepath.ToSlash(filepath.Clean(c.Root)) != c.Root || filepath.Dir(c.Root) == filepath.Clean(c.Root) {
		return nil, pcUnavailable
	}
	return pcPinned(c.Root, c.RootDev, c.RootInode, false)
}

func pcReadMode(dir *os.File, name string, limit int64, mask uint32) ([]byte, error) {
	if !filepath.IsLocal(name) || filepath.Base(name) != name || name == "." {
		return nil, pcUnavailable
	}
	f, size, err := pcOpenFile(dir, name, mask)
	if err == syscall.ENOENT {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if size > limit {
		return nil, pcUnavailable
	}
	b, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(b)) != size || !utf8.Valid(b) {
		return nil, pcUnavailable
	}
	return b, nil
}

func pcReplace(dir *os.File, name string, before, after []byte) error {
	return pcReplaceMode(dir, name, before, after, 0077)
}

func pcSharedReplace(dir *os.File, name string, before, after []byte) error {
	return pcReplaceMode(dir, name, before, after, 0022)
}

func pcReplaceMode(dir *os.File, name string, before, after []byte, mask uint32) error {
	fd := int(dir.Fd())
	var temp string
	if after != nil {
		f, err := plat.Temp(dir, ".context-")
		if err != nil {
			return err
		}
		temp = f.Name()
		defer func() {
			if temp != "" {
				pcUnlink(fd, temp)
			}
		}()
		_, err = f.Write(after)
		if err == nil {
			err = f.Sync()
		}
		if e := f.Close(); err == nil {
			err = e
		}
		if err != nil {
			return err
		}
	}
	now, err := pcReadMode(dir, name, 16<<20, mask)
	if err != nil || (now == nil) != (before == nil) || !bytes.Equal(now, before) {
		return pcConflict
	}
	if after == nil {
		return pcUnlink(fd, name)
	}
	if before == nil {
		// Exclusive creation, including unindexed plan files.
		if err := plat.Link(dir, temp, name); err != nil {
			return err
		}
		// Reads reject hard links. Do not acknowledge a file the next
		// request would refuse because its temporary name survived.
		err = pcUnlink(fd, temp)
	} else {
		err = plat.Renameat(fd, temp, fd, name)
	}
	if err == nil {
		temp = ""
	}
	return err
}

type pcStore struct {
	repo                                     *pcRepository
	team                                     *os.File
	teamPath                                 string
	teamFailed, teamWrite, noIndex, noChange bool
	source                                   *os.File
	sourceFile                               string
	dir, plans                               *os.File
	raw, oldPlan, newPlan                    []byte
	file, token                              string
	doc                                      pcObject
}

func (s *pcStore) rows(kind string) []any { a, _ := s.doc[kind].([]any); return a }
func pcFind(rows []any, id string) int {
	return slices.IndexFunc(rows, func(v any) bool { return v.(pcObject)["id"] == id })
}

func (s *pcStore) load() error {
	if s.dir != nil {
		var err error
		s.raw, err = pcRead(s.dir, "context.json", 16<<20)
		if err != nil {
			return err
		}
	}
	if s.raw == nil {
		s.doc = pcObject{"version": 2, "notes": []any{}, "todos": []any{}, "plans": []any{}, "planSessions": pcObject{}}
		return nil
	}
	s.doc = pcDecode(s.raw)
	if s.doc["version"] != json.Number("2") {
		return pcUnavailable
	}
	files := map[string]bool{}
	for kind, max := range map[string]int{"notes": 200, "todos": 500, "plans": 500} {
		rows := s.rows(kind)
		if rows == nil || len(rows) > max {
			return pcUnavailable
		}
		seen := map[string]bool{}
		for _, v := range rows {
			m, _ := v.(pcObject)
			id := pcString(m["id"])
			if !pcID.MatchString(id) || seen[id] {
				return pcUnavailable
			}
			seen[id] = true
			if kind == "plans" {
				file := pcString(m["file"])
				if shared, ok := m["shared"]; ok {
					if _, valid := shared.(bool); !valid {
						return pcUnavailable
					}
				}
				key := fmt.Sprintf("%t/%s", m["shared"] == true, file)
				if !pcFile.MatchString(file) || files[key] || strings.HasPrefix(id, "shared:") {
					return pcUnavailable
				}
				files[key] = true
			}
		}
	}
	return nil
}

func (s *pcStore) replacePlan(before, after []byte) error {
	if s.teamWrite {
		return pcSharedReplace(s.plans, s.file, before, after)
	}
	return pcReplace(s.plans, s.file, before, after)
}

func (s *pcStore) save() error {
	local := s.doc
	// Materialize a new personal plan before redirecting shared links to
	// it. Personal deletion does the inverse so a failed unlink is retryable.
	redirect := s.source != nil && s.source == s.team
	if r := s.repo; r != nil {
		if !redirect {
			if err := r.write(s.doc); err != nil {
				return err
			}
		}
		local = maps.Clone(s.doc)
		for _, k := range []string{"notes", "todos"} {
			local[k] = r.personal[k]
		}
		if s.newPlan == nil && s.oldPlan == nil && reflect.DeepEqual(local, r.personal) {
			return nil
		}
	}
	raw, err := json.Marshal(local)
	if err != nil || len(raw) > 16<<20 {
		return pcUnavailable
	}
	if s.newPlan != nil {
		if err = s.replacePlan(s.oldPlan, s.newPlan); err != nil {
			return err
		}
		err = pcSync(s.plans)
	}
	if err == nil && !s.noIndex {
		err = pcReplace(s.dir, "context.json", s.raw, raw)
	}
	if err != nil {
		if s.newPlan != nil {
			if s.replacePlan(s.newPlan, s.oldPlan) != nil || pcSync(s.plans) != nil {
				return pcUnavailable
			}
		}
		return err
	}
	if !s.noIndex {
		if err = pcSync(s.dir); err != nil {
			return err
		}
	}
	if redirect && s.repo != nil {
		if err = s.repo.write(s.doc); err != nil {
			return err
		}
	}
	if s.source != nil {
		remove := pcReplace
		if s.source == s.team {
			remove = pcSharedReplace
		}
		if err = remove(s.source, s.sourceFile, s.newPlan, nil); err != nil {
			return err
		}
		return pcSync(s.source)
	}
	if s.oldPlan != nil && s.newPlan == nil {
		if err = s.replacePlan(s.oldPlan, nil); err != nil {
			return err
		}
		return pcSync(s.plans)
	}
	return nil
}

func pcPlan(row pcObject) pcObject {
	link := maps.Clone(row)
	delete(link, "shared")
	link["source"] = "personal"
	if row["shared"] == true {
		link["source"] = "shared"
	}
	delete(link, "progress")
	delete(link, "session")
	return link
}

func (s *pcStore) view() pcObject {
	view := pcObject{"notes": s.rows("notes"), "todos": s.rows("todos"), "notesTodosStore": s.token, "sharedPlansDir": nil}
	s.planView(view)
	return view
}

func pcMarkdown(raw string) (string, string) {
	text := strings.ReplaceAll(strings.ReplaceAll(raw, "\r\n", "\n"), "\r", "\n")
	first, rest, _ := strings.Cut(strings.TrimSpace(text), "\n")
	title := strings.TrimSpace(strings.TrimLeft(first, "#"))
	if title == "" {
		title = "Plan"
	}
	if strings.HasPrefix(first, "# ") || strings.HasPrefix(first, "#\t") {
		_, rest, _ = strings.Cut(strings.TrimLeft(text, " \t\n"), "\n")
		return pcClip(title, 160), strings.TrimLeft(rest, "\n")
	}
	return pcClip(title, 160), strings.TrimSpace(text)
}

func pcText(v any, limit int) string {
	s := strings.TrimSpace(pcString(v))
	if strings.ContainsRune(s, 0) || pcClip(s, limit) != s {
		return ""
	}
	return s
}

func (s *pcStore) links(row, patch pcObject, todo bool) bool {
	if id, ok := patch["planId"]; ok {
		if id == nil {
			delete(row, "planId")
		} else {
			if pcFind(s.rows("plans"), pcString(id)) < 0 && !s.externalPlan(pcString(id)) {
				return false
			}
			row["planId"] = id
		}
	}
	if deps, ok := patch["dependsOn"]; todo && ok {
		list, valid := deps.([]any)
		if !valid || len(list) > 500 {
			return false
		}
		delete(row, "dependsOn")
		if len(list) > 0 {
			row["dependsOn"] = list
		}
	}
	return true
}

func pcTodoGraph(rows, previous []any) bool {
	all := map[string]pcObject{}
	for _, v := range rows {
		row, _ := v.(pcObject)
		id := pcString(row["id"])
		if !pcID.MatchString(id) || all[id] != nil {
			return false
		}
		all[id] = row
	}
	state := map[string]int{}
	var visit func(string) bool
	visit = func(id string) bool {
		if state[id] != 0 {
			return state[id] == 2
		}
		state[id] = 1
		row := all[id]
		if value, ok := row["dependsOn"]; ok {
			deps, ok := value.([]any)
			if !ok {
				return false
			}
			kept := []any{}
			seen := map[string]bool{}
			for _, d := range deps {
				key := pcString(d)
				if all[key] == nil && pcFind(previous, key) >= 0 {
					continue
				}
				if all[key] == nil || seen[key] || !visit(key) {
					return false
				}
				seen[key] = true
				kept = append(kept, key)
			}
			if len(kept) == 0 {
				delete(row, "dependsOn")
			} else {
				row["dependsOn"] = kept
			}
		}
		state[id] = 2
		return true
	}
	for id := range all {
		if !visit(id) {
			return false
		}
	}
	return true
}

func pcInsertTodo(rows []any, row pcObject) []any {
	if row["completed"] == true {
		return append(rows, row)
	}
	i := slices.IndexFunc(rows, func(v any) bool { return v.(pcObject)["completed"] == true })
	if i < 0 {
		return append(rows, row)
	}
	return slices.Insert(rows, i, any(row))
}

func (s *pcStore) todos(c pcCall, b pcObject, now int64) int {
	old := s.rows("todos")
	rows := slices.Clone(old)
	switch c.Route {
	case 1251:
		if token, ok := b["store"]; ok {
			if !strings.HasPrefix(pcString(token), "local:") && !strings.HasPrefix(pcString(token), "repository:") {
				return 400
			}
			if token != s.token {
				return 409
			}
		}
		list, ok := b["todos"].([]any)
		if !ok || len(list) > 500 {
			return 400
		}
		rows = []any{}
		for _, v := range list {
			item, _ := v.(pcObject)
			id, text := pcString(item["id"]), pcText(item["text"], 1000)
			if !pcID.MatchString(id) || text == "" {
				return 400
			}
			row := pcObject{"id": id, "createdAt": now}
			if i := pcFind(old, id); i >= 0 {
				row = maps.Clone(old[i].(pcObject))
			}
			if n, ok := item["createdAt"].(json.Number); ok {
				at, err := n.Int64()
				if err != nil || at < 0 || at > 9007199254740991 {
					return 400
				}
				row["createdAt"] = at
			}
			row["text"], row["completed"] = text, item["completed"] == true
			if !s.links(row, item, true) {
				return 400
			}
			rows = append(rows, row)
		}
	case 1252:
		id, text := pcString(b["id"]), pcText(b["text"], 1000)
		if _, ok := b["id"]; ok && !pcID.MatchString(id) {
			return 400
		}
		if id == "" || pcFind(old, id) >= 0 {
			id = pcUUID()
		}
		if len(rows) >= 500 || text == "" {
			return 400
		}
		row := pcObject{"id": id, "text": text, "completed": false, "createdAt": now}
		if c.knowledge != "" {
			row["completed"] = b["completed"] == true
		}
		if !s.links(row, b, true) {
			return 400
		}
		rows = pcInsertTodo(rows, row)
	case 1253, 1254:
		i := pcFind(rows, c.Item)
		if i < 0 {
			return 404
		}
		if c.Route == 1254 {
			rows = slices.Delete(rows, i, i+1)
			break
		}
		row := rows[i].(pcObject)
		_, hasLinks := b["planId"]
		_, hasDeps := b["dependsOn"]
		if !s.links(row, b, true) {
			return 400
		}
		text, edit := b["text"]
		done, complete := b["completed"]
		if !edit && !complete && !hasDeps && !hasLinks {
			return 400
		}
		if edit {
			if pcText(text, 1000) == "" {
				return 400
			}
			row["text"] = pcText(text, 1000)
		}
		if complete && done != row["completed"] {
			if _, ok := done.(bool); !ok {
				return 400
			}
			row["completed"] = done
			rows = pcInsertTodo(slices.Delete(rows, i, i+1), row)
		}
	}
	if !pcTodoGraph(rows, old) {
		return 400
	}
	s.doc["todos"] = rows
	return 200
}

func (s *pcStore) notes(c pcCall, b pcObject, now int64) (int, pcObject) {
	rows := s.rows("notes")
	var row pcObject
	if c.Route == 1255 {
		if len(rows) >= 200 {
			return 400, nil
		}
		source, ok := b["source"]
		if !ok {
			source = "manual"
		}
		if source != "manual" && source != "selection" && source != "agent" {
			return 400, nil
		}
		row = pcObject{"id": pcUUID(), "createdAt": now, "source": source, "pinned": false}
		if v, ok := b["origin"]; ok {
			o, _ := v.(pcObject)
			session := pcText(o["sessionId"], 512)
			if session == "" {
				return 400, nil
			}
			origin := pcObject{"sessionId": session}
			if m, ok := o["messageId"]; ok {
				if pcText(m, 512) == "" {
					return 400, nil
				}
				origin["messageId"] = pcText(m, 512)
			}
			row["origin"] = origin
		}
		s.doc["notes"] = slices.Insert(rows, 0, any(row))
	} else {
		i := pcFind(rows, c.Item)
		if i < 0 {
			return 404, nil
		}
		if c.Route == 1257 {
			s.doc["notes"] = slices.Delete(rows, i, i+1)
			return 200, nil
		}
		row = rows[i].(pcObject)
		if expected, ok := b["expectedBody"]; ok {
			if _, ok := expected.(string); !ok {
				return 400, nil
			}
			if expected != row["body"] {
				return 409, nil
			}
		}
		if pin, ok := b["pinned"]; ok {
			if _, ok := pin.(bool); !ok {
				return 400, nil
			}
			row["pinned"] = pin
		} else if _, link := b["planId"]; !link && b["body"] == nil {
			return 400, nil
		}
	}
	if body, ok := b["body"]; ok || c.Route == 1255 {
		text := pcText(pcClip(pcString(body), 3000), 3000)
		if text == "" {
			return 400, nil
		}
		row["body"] = text
	}
	if !s.links(row, b, false) {
		return 400, nil
	}
	row["updatedAt"] = now
	return 200, pcObject{"note": row}
}

// Walk each component from an open parent. A checkout can supply the config
// and the directory entries, but cannot select a parent or a symlink.
func pcPlanDir(parent *os.File, name string, create bool) (*os.File, error) {
	fd := int(parent.Fd())
	if create {
		if err := plat.Mkdirat(fd, name, 0755); err != nil && err != syscall.EEXIST {
			return nil, err
		}
	}
	return pcChild(parent, name)
}

func pcValidPlansDir(c pcCall, rel string) bool {
	if !filepath.IsLocal(rel) || filepath.ToSlash(filepath.Clean(rel)) == "." || strings.IndexByte(rel, 0) >= 0 || len(rel) > 4096 || len(rel) > 1 && rel[1] == ':' {
		return false
	}
	for _, name := range strings.Split(rel, "/") {
		if name == ".." || strings.EqualFold(name, ".git") {
			return false
		}
	}
	path := filepath.ToSlash(filepath.Join(c.Root, rel))
	return !pcWithin(c.Profile, path)
}

func pcTeamDir(c pcCall, create bool) (*os.File, string, error) {
	if create && !c.Writable {
		return nil, "", pcUnavailable
	}
	dir, err := pcPlanRoot(c)
	if err != nil {
		return nil, "", err
	}
	defer func() {
		if dir != nil {
			dir.Close()
		}
	}()
	rel := ".openchamber/plans"
	config, err := pcPlanDir(dir, ".openchamber", false)
	if err == nil {
		raw, e := pcSharedRead(config, "project.json", 1<<20)
		config.Close()
		if e != nil {
			return nil, "", e
		}
		if raw != nil {
			doc := pcDecode(raw)
			if doc["version"] != json.Number("1") {
				return nil, "", pcUnavailable
			}
			if doc["plansDir"] != nil {
				rel = strings.ReplaceAll(strings.TrimSpace(pcString(doc["plansDir"])), `\`, "/")
			}
		}
	} else if err != syscall.ENOENT {
		return nil, "", err
	}
	if !pcValidPlansDir(c, rel) {
		return nil, "", pcUnavailable
	}
	path := filepath.ToSlash(filepath.Join(c.Root, rel))
	for _, name := range strings.Split(filepath.ToSlash(filepath.Clean(rel)), "/") {
		next, err := pcPlanDir(dir, name, create)
		if !create && err == syscall.ENOENT {
			return nil, path, nil
		}
		if err != nil {
			return nil, "", err
		}
		dir.Close()
		dir = next
	}
	result := dir
	dir = nil
	return result, path, nil
}

var pcSteps = regexp.MustCompile(`(?i)^##[\s\p{Z}\v\x{feff}]+steps[\s\p{Z}\v\x{feff}]*$`)
var pcEnd = regexp.MustCompile(`^#{1,2}[\s\p{Z}\v\x{feff}]`)
var pcCheck = regexp.MustCompile(`^[\s\p{Z}\v\x{feff}]*[-*+][\s\p{Z}\v\x{feff}]+\[([ xX])\][\s\p{Z}\v\x{feff}]`)

func pcProgress(raw []byte) pcObject {
	steps := false
	done, total := 0, 0
	for text := strings.ReplaceAll(string(raw), "\r", "\n"); text != ""; {
		line, rest, _ := strings.Cut(text, "\n")
		text = rest
		if !steps {
			steps = pcSteps.MatchString(line)
			continue
		}
		if pcEnd.MatchString(line) {
			break
		}
		if m := pcCheck.FindStringSubmatch(line); m != nil {
			total++
			if m[1] != " " {
				done++
			}
		}
	}
	if total == 0 {
		return nil
	}
	return pcObject{"done": done, "total": total}
}

func (s *pcStore) claimed(file string, shared bool) bool {
	for _, v := range s.rows("plans") {
		row := v.(pcObject)
		if (row["shared"] == true) == shared && row["file"] == file {
			return true
		}
	}
	return false
}

func (s *pcStore) externalPlan(id string) bool {
	data, err := s.externalData(id)
	return data != nil && (err == nil || err == pcPlanLarge)
}

var pcPlanLarge = errors.New("plan file too large")

// Keep a bounded title prefix for listings, but never treat it as the full
// document when comparing, editing, moving or calculating progress.
func pcPlanData(dir *os.File, file string, shared bool) ([]byte, error) {
	const limit = 800000
	mask := uint32(0077)
	if shared {
		mask = 0022
	}
	data, err := pcReadMode(dir, file, limit, mask)
	if err != pcUnavailable || !pcFile.MatchString(file) {
		return data, err
	}
	f, size, e := pcOpenFile(dir, file, mask)
	if e != nil {
		return nil, e
	}
	defer f.Close()
	if size <= limit {
		return nil, err
	}
	prefix, e := io.ReadAll(io.LimitReader(f, limit))
	if e != nil || len(prefix) != limit {
		return nil, pcUnavailable
	}
	return prefix, pcPlanLarge
}

func (s *pcStore) externalData(id string) ([]byte, error) {
	file, ok := strings.CutPrefix(id, "shared:")
	if !ok || !pcFile.MatchString(file) || s.team == nil || s.claimed(file, true) {
		return nil, nil
	}
	return pcPlanData(s.team, file, true)
}

func (s *pcStore) planView(view pcObject) {
	rows := []any{}
	sessions, _ := s.doc["planSessions"].(pcObject)
	enrich := func(row pcObject, data []byte) pcObject {
		if progress := pcProgress(data); progress != nil {
			row["progress"] = progress
		}
		if session, ok := sessions[pcString(row["id"])].(pcObject); ok {
			row["session"] = pcObject{"sessionId": session["sessionId"], "linkedAt": session["linkedAt"]}
		}
		return row
	}
	var personal *os.File
	if s.dir != nil {
		personal, _ = archiveDir(s.dir, "plans", false)
	}
	if personal != nil {
		defer personal.Close()
	}
	dataFor := func(file string, shared bool) []byte {
		if s.file == file && shared == s.teamWrite {
			return s.newPlan
		}
		if shared && s.team != nil {
			data, _ := pcSharedRead(s.team, file, 800000)
			return data
		}
		if !shared && personal != nil {
			data, _ := pcRead(personal, file, 800000)
			return data
		}
		return nil
	}
	var entries []os.DirEntry
	if s.team != nil {
		var err error
		entries, err = s.team.ReadDir(4097)
		if err != nil && err != io.EOF || len(entries) > 4096 {
			s.teamFailed = true
		}
	}
	if s.teamFailed {
		view["sharedPlansError"] = "Shared plans folder unavailable"
	} else {
		view["sharedPlansDir"] = s.teamPath
	}
	for _, v := range s.rows("plans") {
		link := pcPlan(v.(pcObject))
		shared := link["source"] == "shared"
		if shared && s.teamFailed {
			continue
		}
		rows = append(rows, enrich(link, dataFor(pcString(link["file"]), shared)))
	}
	extra := []any{}
	if !s.teamFailed {
		for _, entry := range entries {
			file := entry.Name()
			if !entry.Type().IsRegular() || !pcFile.MatchString(file) || s.claimed(file, true) ||
				s.source != nil && s.source == s.team && file == s.sourceFile {
				continue
			}
			var data []byte
			var err error
			if s.teamWrite && file == s.file {
				data = s.newPlan
			} else {
				data, err = pcPlanData(s.team, file, true)
			}
			if data == nil {
				continue
			}
			large := err == pcPlanLarge
			info, err := plat.Stat(s.team, file)
			if err != nil || !plat.Regular(info) {
				continue
			}
			title, _ := pcMarkdown(string(data))
			if large {
				data = nil
			}
			stamp := plat.Modified(info)
			if s.teamWrite && s.file == file {
				stamp = time.Now().UnixMilli()
			}
			extra = append(extra, enrich(pcObject{"id": "shared:" + file, "file": file, "source": "shared", "pinned": false, "createdAt": stamp, "title": title}, data))
		}
	}
	slices.SortStableFunc(extra, func(a, b any) int { return int(b.(pcObject)["createdAt"].(int64) - a.(pcObject)["createdAt"].(int64)) })
	view["plans"] = append(rows, extra...)
}

func (s *pcStore) movePlan(c pcCall, row pcObject, data []byte, external bool, now int64) (int, pcObject) {
	share := c.Route == 1263
	if share == (row["shared"] == true) {
		return 404, nil
	}
	if external && len(s.rows("plans")) >= 500 {
		return 400, nil
	}
	s.source, s.sourceFile = s.plans, pcString(row["file"])
	s.teamWrite = share
	if share {
		if s.team == nil {
			dir, path, err := pcTeamDir(c, true)
			if err != nil || path != s.teamPath {
				if dir != nil {
					dir.Close()
				}
				return 503, nil
			}
			s.team = dir
		}
		s.plans = s.team
	} else {
		dir, err := archiveDir(s.dir, "plans", true)
		if err != nil {
			return 503, nil
		}
		s.plans = dir
	}
	name := s.sourceFile
	for n := 1; ; n++ {
		if n > 4096 {
			return 409, nil
		}
		if !s.claimed(name, share) {
			_, err := plat.Stat(s.plans, name)
			if errors.Is(err, os.ErrNotExist) {
				break
			}
			if err != nil {
				return 503, nil
			}
		}
		name = fmt.Sprintf("%s-%d.md", pcClip(strings.TrimSuffix(s.sourceFile, ".md"), 230), n)
	}
	s.file, s.newPlan = name, data
	row["file"], row["shared"] = name, share
	if !share {
		row["title"], _ = pcMarkdown(string(data))
	}
	if external {
		id := pcUUID()
		row["id"], row["createdAt"] = id, now
		s.doc["plans"] = slices.Insert(s.rows("plans"), 0, any(row))
		s.relink(c.Item, id)
	}
	return 200, pcObject{"plan": pcPlan(row)}
}

func (s *pcStore) relink(old, id string) {
	for _, kind := range []string{"notes", "todos"} {
		for _, v := range s.rows(kind) {
			entry := v.(pcObject)
			if entry["planId"] != old {
				continue
			}
			if id == "" {
				delete(entry, "planId")
				delete(entry, "dependsOn")
			} else {
				entry["planId"] = id
			}
		}
	}
	if sessions, ok := s.doc["planSessions"].(pcObject); ok {
		if id != "" && sessions[old] != nil {
			sessions[id] = sessions[old]
		}
		delete(sessions, old)
	}
}

func (s *pcStore) plan(c pcCall, b pcObject, now int64) (int, pcObject) {
	rows := s.rows("plans")
	i := pcFind(rows, c.Item)
	create := c.Route == 1258
	external := !create && i < 0
	var data []byte
	var err error
	row := pcObject{}
	if external {
		if strings.HasPrefix(c.Item, "shared:") && s.teamFailed {
			return 503, nil
		}
		if c.Route == 1261 || !strings.HasPrefix(c.Item, "shared:") {
			return 404, nil
		}
		data, err = s.externalData(c.Item)
		if err == pcPlanLarge {
			return 413, nil
		}
		if data == nil {
			return 404, nil
		}
		row = pcObject{"id": c.Item, "file": strings.TrimPrefix(c.Item, "shared:"), "shared": true, "pinned": false, "createdAt": int64(0)}
	} else if !create {
		row = rows[i].(pcObject)
	}
	shared := row["shared"] == true
	if (c.Route == 1263 || c.Route == 1264 || shared && (c.Route == 1260 || c.Route == 1262)) && !c.Writable {
		return 403, nil
	}
	if (shared || c.Route == 1263) && s.teamFailed {
		return 503, nil
	}
	if shared {
		if s.team == nil {
			return 404, nil
		}
		s.plans, s.teamWrite = s.team, true
	} else {
		s.plans, err = archiveDir(s.dir, "plans", create)
	}
	if err != nil {
		return 503, nil
	}
	if create {
		if len(rows) >= 500 {
			return 400, nil
		}
		if _, ok := b["body"].(string); !ok {
			return 400, nil
		}
		if title, ok := b["title"]; ok {
			if _, ok := title.(string); !ok {
				return 400, nil
			}
		}
		title := strings.TrimSpace(pcClip(strings.TrimSpace(pcString(b["title"])), 160))
		if title == "" {
			title = "Plan"
		}
		if strings.ContainsRune(title, 0) {
			return 400, nil
		}
		body := strings.TrimSpace(pcClip(pcString(b["body"]), 200000))
		raw := "# " + title + "\n"
		if body != "" {
			raw += "\n" + body
		}
		slug := strings.Trim(pcSlug.ReplaceAllString(strings.ToLower(title), "-"), "-")
		if slug == "" {
			slug = "plan"
		}
		base := fmt.Sprintf("%d-%s", now, slug)
		s.file = base + ".md"
		for attempt := 1; ; attempt++ {
			used := false
			for _, v := range rows {
				entry, _ := v.(pcObject)
				if entry["shared"] != true && pcString(entry["file"]) == s.file {
					used = true
					break
				}
			}
			if !used {
				break
			}
			s.file = fmt.Sprintf("%s-%d.md", base, attempt)
		}
		id := pcUUID()
		s.newPlan = []byte(raw)
		// The web writes over an unindexed file at the chosen name.
		if existing, readErr := pcRead(s.plans, s.file, 16<<20); readErr == nil && existing != nil {
			s.oldPlan = existing
		}
		link := pcObject{"id": id, "file": s.file, "createdAt": now, "title": title, "pinned": false}
		s.doc["plans"] = slices.Insert(rows, 0, any(link))
		return 201, pcObject{"plan": pcPlan(link)}
	}
	file := pcString(row["file"])
	if !external {
		data, err = pcPlanData(s.plans, file, shared)
	}
	if err == pcPlanLarge {
		return 413, nil
	}
	if err != nil {
		return 503, nil
	}
	if data == nil {
		return 404, nil
	}
	switch c.Route {
	case 1263, 1264:
		return s.movePlan(c, row, data, external, now)
	case 1265:
		value, ok := b["sessionId"]
		if !ok {
			return 400, nil
		}
		sessions, ok := s.doc["planSessions"].(pcObject)
		if !ok {
			if s.doc["planSessions"] != nil {
				return 503, nil
			}
			sessions = pcObject{}
			s.doc["planSessions"] = sessions
		}
		if value == nil {
			s.noChange = sessions[c.Item] == nil
			delete(sessions, c.Item)
		} else {
			id := strings.TrimSpace(pcString(value))
			if id == "" {
				return 400, nil
			}
			if c.VerifiedSession != id {
				return 403, nil
			}
			sessions[c.Item] = pcObject{"sessionId": id, "linkedAt": now}
		}
		return 200, pcObject{"plan": pcPlan(row)}
	case 1259:
		title, body := pcMarkdown(string(data))
		reply := pcPlan(row)
		reply["title"], reply["body"], reply["raw"] = title, body, string(data)
		reply["path"] = filepath.ToSlash(filepath.Join(c.Profile, "projects", c.Scope, "plans", file))
		if shared {
			reply["path"] = filepath.Join(s.teamPath, file)
		}
		return 200, reply
	case 1260:
		raw, ok := b["raw"].(string)
		if !ok || len(raw) > 800000 {
			return 400, nil
		}
		if expected, ok := b["expectedRaw"]; ok {
			if _, ok := expected.(string); !ok {
				return 400, nil
			}
			if expected != string(data) {
				return 409, nil
			}
		}
		title, body := pcMarkdown(raw)
		if strings.ContainsRune(title, 0) {
			return 400, nil
		}
		if n, ok := row["updatedAt"].(json.Number); ok {
			at, err := n.Int64()
			if err != nil || at >= 9007199254740991 {
				return 503, nil
			}
			now = max(now, at+1)
		}
		row["title"], row["updatedAt"] = title, now
		s.noIndex = external
		s.file, s.oldPlan, s.newPlan = file, data, []byte(raw)
		return 200, pcObject{"plan": pcPlan(row), "raw": raw, "body": body, "title": title}
	case 1261:
		if _, ok := b["pinned"].(bool); !ok {
			return 400, nil
		}
		row["pinned"] = b["pinned"]
		return 200, pcObject{"plan": pcPlan(row)}
	case 1262:
		s.file, s.oldPlan = file, data
		if !external {
			s.doc["plans"] = slices.Delete(rows, i, i+1)
		}
		s.relink(c.Item, "")
		if external && s.dir == nil {
			s.noIndex = true
		}
		return 200, nil
	}
	return 400, nil
}

func pcExecute(c pcCall) (int, []byte) {
	setup := c.Route >= 1266 && c.Route <= 1268
	if c.Route == 1268 && !c.Writable {
		return 403, nil
	}
	if !pcScope.MatchString(c.Scope) || !filepath.IsAbs(c.Profile) || (!setup && c.Route != 182 && (c.Route < 1250 || c.Route > 1265)) {
		return 403, nil
	}
	b := pcObject{}
	if c.Body != "" {
		b = pcDecode([]byte(c.Body))
		if b == nil {
			return 400, nil
		}
	}
	if c.Route == 182 {
		var message string
		b, message = pcKnowledgeInput(&c, b)
		if message != "" {
			return pcKnowledgeError(400, message)
		}
	}
	profile, err := pcPinned(c.Profile, c.Dev, c.Inode, true)
	if err == pcUnavailable {
		return 403, nil
	}
	if err != nil {
		return 503, nil
	}
	defer profile.Close()
	create := c.Route == 1251 || c.Route == 1252 || c.Route == 1255 || c.Route == 1258 || c.Route == 1267 || c.Route == 1264 || c.Route == 1265 && b["sessionId"] != nil
	s := pcStore{token: fmt.Sprintf("local:%s.%d.%d.%s", pcRun, c.Dev, c.Inode, c.Scope)}
	projects, err := archiveDir(profile, "projects", create)
	if err == nil {
		defer projects.Close()
		s.dir, err = archiveDir(projects, c.Scope, create)
		if s.dir != nil {
			defer s.dir.Close()
		}
	}
	if err != nil && (create || err != syscall.ENOENT) {
		return 503, nil
	}
	if c.Checkout != "" {
		r := pcRepository{call: c, projects: projects}
		defer r.close()
		if !strings.HasPrefix(c.Checkout, "path_") || !pcScope.MatchString(c.Checkout) || r.config() != nil {
			return 503, nil
		}
		if c.knowledge != "" && r.enabled {
			return 403, nil
		}
		if setup {
			return r.setup(&s, b)
		}
		if s.load() != nil {
			return 503, nil
		}
		if r.enabled {
			if err := r.read(); err != nil {
				return pcStorageStatus(err), nil
			}
			s.repo = &r
			r.personal = pcDecode(s.raw)
			if r.personal == nil {
				r.personal = maps.Clone(s.doc)
				r.personal["planSessions"] = pcObject{}
			}
			s.doc["notes"], s.doc["todos"] = r.entries["notes"], r.entries["todos"]
			s.token = "repository:" + strings.TrimPrefix(s.token, "local:")
		}
		s.token += fmt.Sprintf(".%d", pcGeneration.Load())
	} else if setup || s.load() != nil {
		return 503, nil
	}
	if c.knowledge == "" {
		s.team, s.teamPath, err = pcTeamDir(c, false)
		s.teamFailed = err != nil
	}
	defer func() {
		if s.team != nil {
			s.team.Close()
		}
		if s.plans != nil && s.plans != s.team {
			s.plans.Close()
		}
		if s.source != nil && s.source != s.plans && s.source != s.team {
			s.source.Close()
		}
	}()
	now := time.Now().UnixMilli()
	status := 200
	var response pcObject
	switch {
	case c.knowledge != "":
		status, response = s.knowledge(c, b, now)
		if status >= 400 && response != nil {
			return pcKnowledgeError(status, pcString(response["error"]))
		}
	case c.Route == 1250:
	case c.Route <= 1254:
		status = s.todos(c, b, now)
	case c.Route <= 1257:
		status, response = s.notes(c, b, now)
	default:
		status, response = s.plan(c, b, now)
	}
	if status >= 400 {
		return status, nil
	}
	if c.knowledge == "" && (c.Route == 1252 || c.Route == 1255) {
		status = 201
	}
	if response == nil {
		response = s.view()
	} else if c.Route != 1259 && c.knowledge == "" {
		view := s.view()
		response["context"] = view
		if link, ok := response["plan"].(pcObject); ok {
			rows := view["plans"].([]any)
			if i := pcFind(rows, pcString(link["id"])); i >= 0 {
				response["plan"] = rows[i]
			}
		}
	}
	output, err := json.Marshal(response)
	if err != nil || len(output) > 16<<20 {
		return 503, nil
	}
	if s.noChange {
		return 10200, output
	}
	if c.Route != 1250 && c.Route != 1259 {
		err = s.save()
		if err == pcConflict {
			return 409, nil
		}
		if err != nil {
			return pcStorageStatus(err), nil
		}
	}
	return status, output
}

// The standalone worker and OwnedHost each serialize one pinned project.
// The token identifies this run and switch, not a document revision.
var pcGeneration atomic.Uint64
var pcMalformed = errors.New("invalid notes-todos.json")
var pcDenied = errors.New("repository write not granted")

const pcEntries = "notes-todos.json"
const pcOption = "notesTodosInRepository"

func pcStorageStatus(err error) int {
	switch err {
	case pcMalformed:
		return 500
	case pcConflict:
		return 409
	case pcDenied:
		return 403
	default:
		return 503
	}
}

type pcRepository struct {
	call                        pcCall
	projects, dir               *os.File
	settings, entries, personal pcObject
	configRaw, raw              []byte
	enabled                     bool
}

func (r *pcRepository) close() {
	if r.dir != nil {
		r.dir.Close()
	}
}
func (r *pcRepository) config() error {
	var err error
	if r.projects != nil {
		r.configRaw, err = pcRead(r.projects, r.call.Checkout+".json", 8<<20)
		if err != nil {
			return err
		}
	}
	r.settings = pcObject{"version": 1}
	if r.configRaw != nil {
		r.settings = pcDecode(r.configRaw)
		if r.settings == nil {
			return pcUnavailable
		}
		if v, exists := r.settings[pcOption]; exists {
			var ok bool
			r.enabled, ok = v.(bool)
			if !ok {
				return pcUnavailable
			}
		}
	}
	return nil
}

func (r *pcRepository) open(create bool) error {
	root, err := pcPlanRoot(r.call)
	if err != nil {
		return err
	}
	defer root.Close()
	d := int(root.Fd())
	if create {
		if !r.call.Writable {
			return pcDenied
		}
		if err = plat.Mkdirat(d, ".openchamber", 0700); err == nil {
			if err = pcSync(root); err != nil {
				return err
			}
		} else if err != syscall.EEXIST {
			return err
		}
	}
	r.dir, err = pcChild(root, ".openchamber")
	if err == syscall.ENOENT && !create {
		return nil
	}
	return err
}

func pcEmpty() pcObject { return pcObject{"version": 1, "notes": []any{}, "todos": []any{}} }
func (r *pcRepository) read() error {
	r.entries = pcEmpty()
	if r.dir == nil {
		if err := r.open(false); err != nil {
			return err
		}
	}
	if r.dir == nil {
		return nil
	}
	var err error
	r.raw, err = pcSharedRead(r.dir, pcEntries, 16<<20)
	if err != nil || r.raw == nil {
		return err
	}
	doc := pcDecode(r.raw)
	if doc == nil {
		return pcMalformed
	}
	if v, ok := doc["version"]; ok && v != json.Number("1") {
		return pcMalformed
	}
	for k, limit := range map[string]int{"notes": 200, "todos": 500} {
		if _, ok := doc[k]; !ok {
			doc[k] = []any{}
		}
		rows, ok := doc[k].([]any)
		if !ok || len(rows) > limit {
			return pcMalformed
		}
		seen := map[string]bool{}
		for _, v := range rows {
			row, _ := v.(pcObject)
			id := pcString(row["id"])
			if !pcID.MatchString(id) || seen[id] {
				return pcMalformed
			}
			seen[id] = true
		}
	}
	r.entries = doc
	return nil
}

func (r *pcRepository) write(doc pcObject) error {
	next := maps.Clone(r.entries)
	next["notes"], next["todos"] = doc["notes"], doc["todos"]
	before := pcDecode(r.raw)
	if r.raw == nil {
		before = pcEmpty()
	}
	for _, k := range []string{"notes", "todos"} {
		if _, ok := before[k]; !ok {
			before[k] = []any{}
		}
	}
	if reflect.DeepEqual(next, before) {
		return nil
	}
	if !r.call.Writable {
		return pcDenied
	}
	if r.dir == nil {
		if err := r.open(true); err != nil {
			return err
		}
	}
	raw, err := json.Marshal(next)
	if err != nil || len(raw) > 16<<20 {
		return pcUnavailable
	}
	if err = pcSharedReplace(r.dir, pcEntries, r.raw, raw); err != nil {
		return err
	}
	return pcSync(r.dir)
}

func pcMerge(into, from []any) []any {
	out := slices.Clone(into)
	for _, v := range from {
		item := v.(pcObject)
		i := pcFind(out, pcString(item["id"]))
		if i < 0 {
			out = append(out, v)
			continue
		}
		kept, ok := out[i].(pcObject)["updatedAt"].(json.Number)
		moved, also := item["updatedAt"].(json.Number)
		if ok && also {
			old, _ := kept.Float64()
			newer, _ := moved.Float64()
			if old > newer {
				continue
			}
		}
		out[i] = v
	}
	return out
}

// Symlinked project stores may share the same personal context. Leave it
// intact when exclusivity cannot be established.
func (r *pcRepository) exclusive() bool {
	list, err := r.projects.ReadDir(-1)
	if err != nil {
		return false
	}
	for _, e := range list {
		if e.Type()&os.ModeSymlink != 0 {
			return false
		}
		if !e.IsDir() || e.Name() == r.call.Scope {
			continue
		}
		f, err := archiveDir(r.projects, e.Name(), false)
		if err != nil {
			return false
		}
		_, err = pcRead(f, "context.json", 16<<20)
		f.Close()
		if err != nil {
			return false
		}
	}
	return true
}

func (r *pcRepository) move(s *pcStore, on bool) int {
	if on && !r.call.Writable {
		return 403
	}
	if s.load() != nil {
		return 503
	}
	if err := r.read(); err != nil && (on || err != pcMalformed) {
		return pcStorageStatus(err)
	}
	from, into := s.doc, r.entries
	if !on {
		from, into = into, from
	}
	merged := pcObject{}
	for k, limit := range map[string]int{"notes": 200, "todos": 500} {
		rows := pcMerge(into[k].([]any), from[k].([]any))
		if len(rows) > limit {
			return 400
		}
		merged[k] = rows
	}
	// Stage the destination before committing the checkout flag. If that
	// commit fails, retries merge by id from the still authoritative store.
	if on {
		if err := r.write(merged); err != nil {
			return pcStorageStatus(err)
		}
		r.settings[pcOption] = true
	} else {
		s.doc["notes"], s.doc["todos"] = merged["notes"], merged["todos"]
		if err := s.save(); err != nil {
			return pcStorageStatus(err)
		}
		delete(r.settings, pcOption)
	}
	raw, err := json.Marshal(r.settings)
	if err != nil || len(raw) > 8<<20 {
		return 503
	}
	if err = pcReplace(r.projects, r.call.Checkout+".json", r.configRaw, raw); err != nil {
		return pcStorageStatus(err)
	}
	pcGeneration.Add(1)
	if pcSync(r.projects) != nil {
		return 503
	}
	if on && (len(s.rows("notes"))+len(s.rows("todos")) > 0) && r.exclusive() {
		s.doc["notes"], s.doc["todos"] = []any{}, []any{}
		if err = s.save(); err != nil {
			return pcStorageStatus(err)
		}
	}
	return 201
}

func pcSetupText(v any, limit int) string {
	return pcClip(strings.TrimSpace(pcString(v)), limit)
}

func pcList(v any) []any {
	a, _ := v.([]any)
	return a
}

func pcSetupRows(key string, value any) []any {
	out := []any{}
	seen := map[string]bool{}
	for _, entry := range pcList(value) {
		row, _ := entry.(pcObject)
		name := strings.TrimSpace(pcString(row["name"]))
		switch key {
		case "draftStarters":
			kind := pcString(row["type"])
			id := kind + ":" + name
			if (kind == "command" || kind == "skill") && name != "" && !seen[id] {
				seen[id] = true
				out = append(out, pcObject{"type": kind, "name": name})
			}
		case "projectActions":
			id, command := strings.TrimSpace(pcString(row["id"])), pcSetupText(row["command"], 4000)
			if id == "" || seen[id] || command == "" || name == "" {
				continue
			}
			seen[id] = true
			action := pcObject{"id": id, "name": pcClip(name, 80), "command": command}
			if icon := strings.TrimSpace(pcString(row["icon"])); icon != "" {
				action["icon"] = icon
			}
			for field, limit := range map[string]int{"openUrl": 2000, "desktopOpenSshForward": 300} {
				if text := pcSetupText(row[field], limit); text != "" {
					action[field] = text
				}
			}
			if row["autoOpenUrl"] == true {
				action["autoOpenUrl"] = true
			}
			if row["runIn"] == "parent" {
				action["runIn"] = "parent"
			}
			platforms := []string{}
			for _, raw := range pcList(row["platforms"]) {
				p := strings.ToLower(strings.TrimSpace(pcString(raw)))
				if (p == "linux" || p == "macos" || p == "windows") && !slices.Contains(platforms, p) {
					platforms = append(platforms, p)
				}
			}
			if len(platforms) > 0 {
				action["platforms"] = platforms
			}
			out = append(out, action)
		case "hiddenSharedActionIds":
			if id := strings.TrimSpace(pcString(entry)); id != "" && !seen[id] {
				seen[id] = true
				out = append(out, id)
			}
		default:
			if command := pcSetupText(entry, 4000); command != "" {
				out = append(out, command)
				if len(out) == 50 {
					return out
				}
			}
		}
	}
	return out
}

// Only setup keys can enter the file from a request. Preserve other owners'
// entries (including magic prompts) from the locked disk snapshot.
func pcPatchSetup(c pcCall, doc, patch pcObject, fromDisk bool) bool {
	for _, key := range []string{"setupWorktree", "teardownWorktree", "projectActions", "draftStarters"} {
		if value, ok := patch[key]; ok {
			if pcList(value) == nil {
				return false
			}
			delete(doc, key)
			if rows := pcSetupRows(key, value); len(rows) != 0 {
				doc[key] = rows
			}
		}
	}
	if v, ok := patch["setupWorktreeWait"]; ok {
		if wait, ok := v.(bool); ok {
			doc["setupWorktreeWait"] = wait
		} else if v == nil && !fromDisk {
			delete(doc, "setupWorktreeWait")
		} else {
			return false
		}
	}
	if v, ok := patch["plansDir"]; ok {
		rel, text := v.(string)
		rel = strings.ReplaceAll(strings.TrimSpace(rel), `\`, "/")
		delete(doc, "plansDir")
		if v == nil || (!fromDisk && text && rel == "") {
			return true
		}
		if !pcValidPlansDir(c, rel) {
			return false
		}
		doc["plansDir"] = filepath.ToSlash(filepath.Clean(rel))
	}
	return true
}

// Match the web client's JSON.stringify order and escaping for stored grants.
// Saving shared settings must not grant permission to run a changed command.
func pcSetupHash(shared pcObject) any {
	type executable struct {
		ID      string `json:"id"`
		Command string `json:"command"`
		RunIn   string `json:"runIn,omitempty"`
	}
	actions := []executable{}
	for _, v := range pcList(shared["projectActions"]) {
		a := v.(pcObject)
		actions = append(actions, executable{pcString(a["id"]), pcString(a["command"]), pcString(a["runIn"])})
	}
	setup, teardown := pcList(shared["setupWorktree"]), pcList(shared["teardownWorktree"])
	if len(actions)+len(setup)+len(teardown) == 0 {
		return nil
	}
	slices.SortFunc(actions, func(a, b executable) int {
		return slices.Compare(utf16.Encode([]rune(a.ID)), utf16.Encode([]rune(b.ID)))
	})
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.Encode(struct {
		Setup    []any        `json:"setupWorktree"`
		Actions  []executable `json:"projectActions"`
		Teardown []any        `json:"teardownWorktree,omitempty"`
	}{setup, actions, teardown})
	// Go additionally escapes the two JS line separators. Skip escaped backslashes.
	raw := bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
	out := raw[:0]
	for len(raw) > 0 {
		switch {
		case bytes.HasPrefix(raw, []byte(`\\`)):
			out, raw = append(out, '\\', '\\'), raw[2:]
		case bytes.HasPrefix(raw, []byte(`\u2028`)), bytes.HasPrefix(raw, []byte(`\u2029`)):
			out, raw = append(out, 0xe2, 0x80, 0xa8+raw[5]-'8'), raw[6:]
		default:
			out, raw = append(out, raw[0]), raw[1:]
		}
	}
	return fmt.Sprintf("sha256:%x", sha256.Sum256(out))
}

func pcSetupView(doc pcObject) pcObject {
	view := pcObject{"setupWorktreeWait": nil}
	if wait, ok := doc["setupWorktreeWait"].(bool); ok {
		view["setupWorktreeWait"] = wait
	}
	for _, key := range []string{"setupWorktree", "teardownWorktree", "projectActions", "draftStarters"} {
		view[key] = pcSetupRows(key, doc[key])
	}
	for _, entry := range pcList(view["projectActions"]) {
		action := entry.(pcObject)
		if action["icon"] == nil {
			action["icon"] = nil
		}
	}
	return view
}

func pcMergedSetup(local, doc pcObject, status string, on bool) pcObject {
	shared := pcSetupView(doc)
	shared["status"], shared["path"], shared["plansDir"] = status, ".openchamber/project.json", doc["plansDir"]
	personal := pcSetupView(pcObject{
		"setupWorktree": local["setup-worktree"], "setupWorktreeWait": local["setup-worktree-wait"],
		"teardownWorktree": local["teardownWorktree"], "projectActions": local["projectActions"], "draftStarters": local["draftStarters"],
	})
	personal["setupWorktreeMode"], personal["createWorktreeCommand"] = "append", pcSetupText(local["createWorktreeCommand"], 4000)
	personal["hiddenSharedActionIds"], personal["sharedTrust"], personal[pcOption] = pcSetupRows("hiddenSharedActionIds", local["hiddenSharedActionIds"]), nil, on
	hash := pcSetupHash(shared)
	trust, _ := local["sharedTrust"].(pcObject)
	grant := strings.TrimSpace(pcString(trust["hash"]))
	if grant != "" {
		at, ok := trust["trustedAt"].(json.Number)
		if !ok {
			at = "0"
		}
		personal["sharedTrust"] = pcObject{"hash": grant, "trustedAt": at}
	}
	view := pcObject{"shared": shared, "personal": personal, "trust": pcObject{"hash": hash, "trusted": hash == nil || hash == grant}}
	for _, key := range []string{"setupWorktree", "teardownWorktree"} {
		view[key] = append(slices.Clone(pcList(shared[key])), pcList(personal[key])...)
	}
	if local["setupWorktreeMode"] == "replace" {
		personal["setupWorktreeMode"], view["setupWorktree"] = "replace", personal["setupWorktree"]
	}
	view["setupWorktreeWait"] = shared["setupWorktreeWait"] == true
	if personal["setupWorktreeWait"] != nil {
		view["setupWorktreeWait"] = personal["setupWorktreeWait"]
	}
	hidden := map[string]bool{}
	for _, id := range pcList(personal["hiddenSharedActionIds"]) {
		hidden[pcString(id)] = true
	}
	personal["projectActionsPrimaryId"] = nil
	for _, value := range pcList(personal["projectActions"]) {
		id := pcString(value.(pcObject)["id"])
		hidden[id] = true
		if id == strings.TrimSpace(pcString(local["projectActionsPrimaryId"])) {
			personal["projectActionsPrimaryId"] = id
		}
	}
	view["projectActionsPrimaryId"] = personal["projectActionsPrimaryId"]
	for _, key := range []string{"projectActions", "draftStarters"} {
		rows := []any{}
		seen := map[string]bool{}
		for _, source := range []string{"shared", "personal"} {
			for _, value := range pcList(view[source].(pcObject)[key]) {
				row := maps.Clone(value.(pcObject))
				if key == "projectActions" {
					if source == "shared" && hidden[pcString(row["id"])] {
						continue
					}
				} else {
					id := pcString(row["type"]) + ":" + pcString(row["name"])
					if seen[id] {
						continue
					}
					seen[id] = true
				}
				row["source"] = source
				rows = append(rows, row)
			}
		}
		view[key] = rows
	}
	return view
}

func (r *pcRepository) setup(s *pcStore, b pcObject) (int, []byte) {
	on := r.enabled
	if r.call.Route == 1267 {
		var ok bool
		on, ok = b[pcOption].(bool)
		if !ok || len(b) != 1 {
			return 400, nil
		}
		if on && !r.call.Writable {
			return 403, nil
		}
	}
	write := r.call.Route == 1268
	if write && !pcPatchSetup(r.call, pcObject{}, b, false) {
		return 400, nil
	}
	if r.open(write) != nil {
		return 503, nil
	}
	var before, after []byte
	doc := pcObject{"version": 1}
	state := "missing"
	if r.dir != nil {
		if write {
			lock, err := plat.Lock(int(r.dir.Fd()))
			if err != nil {
				return 409, nil
			}
			defer lock.Close()
		}
		raw, err := pcSharedRead(r.dir, "project.json", 1<<20)
		if err != nil {
			return 503, nil
		}
		if raw != nil {
			before, doc = raw, pcDecode(raw)
			if doc["version"] != json.Number("1") || !pcPatchSetup(r.call, doc, doc, true) {
				if write {
					return 409, nil
				}
				return 503, nil
			}
			state = "ok"
		}
	}
	local := r.settings
	if s.dir != nil {
		raw, err := pcRead(s.dir, "setup.json", 1<<20)
		if err != nil {
			return 503, nil
		}
		if raw != nil {
			local = pcDecode(raw)
			if local == nil {
				return 503, nil
			}
		}
	}
	if write {
		pcPatchSetup(r.call, doc, b, false)
		state = "missing"
		if len(doc) > 1 {
			raw, err := json.MarshalIndent(doc, "", "  ")
			if err != nil || len(raw) >= 1<<20 {
				return 400, nil
			}
			after, state = append(raw, '\n'), "ok"
		}
	}
	common := pcMergedSetup(local, doc, state, on)
	if r.call.Route == 1266 {
		common["platform"] = plat.Name
	}
	output, err := json.Marshal(common)
	if err != nil || len(output) > 16<<20 {
		return 503, nil
	}
	if write && !bytes.Equal(before, after) {
		if err := pcSharedReplace(r.dir, "project.json", before, after); err != nil {
			return pcStorageStatus(err), nil
		}
		if pcSync(r.dir) != nil {
			return 503, nil
		}
	}
	if on == r.enabled {
		return 200, output
	}
	status := r.move(s, on)
	if status != 201 {
		return status, nil
	}
	return status, output
}

func pcKnowledgeError(status int, message string) (int, []byte) {
	raw, _ := json.Marshal(pcObject{"error": message})
	return status, raw
}

// Only fields named by the control contract can become storage inputs.
// In particular no request field establishes the calling session.
func pcKnowledgeInput(c *pcCall, in pcObject) (pcObject, string) {
	c.knowledge, c.Item = c.Item, strings.TrimSpace(pcString(in["id"]))
	has := func(k string) bool { _, ok := in[k]; return ok }
	kind := pcString(in["kind"])
	b := pcObject{"kind": kind}
	validKind := kind == "note" || kind == "plan" || kind == "todo"
	if c.knowledge == "knowledge.list" {
		c.Route = 1250
		if has("planId") {
			id := strings.TrimSpace(pcString(in["planId"]))
			if id == "" {
				return nil, "planId must be a non-empty string"
			}
			b["planId"] = id
		}
		if _, ok := in["ready"].(bool); has("ready") && !ok {
			return nil, "ready must be a boolean"
		}
		b["ready"] = in["ready"] == true
		if has("kind") && !validKind {
			return nil, "kind must be note, todo, plan"
		}
		return b, ""
	}
	if c.knowledge == "knowledge.show" && kind != "plan" {
		return nil, "kind must be plan"
	}
	if !validKind {
		return nil, "kind must be note, todo, plan"
	}
	if c.knowledge != "knowledge.save" {
		if c.Item == "" {
			return nil, "id must be a non-empty string"
		}
		switch c.knowledge {
		case "knowledge.show":
			c.Route = 1259
		case "knowledge.delete":
			c.Route = map[string]int{"todo": 1254, "note": 1257, "plan": 1262}[kind]
		default:
			return nil, "Invalid action"
		}
		return b, ""
	}
	if kind == "todo" && has("expected") {
		return nil, "expected applies to notes and plans; a todo save changes only the fields it names"
	}
	for _, key := range map[string][]string{"note": {"dependsOn", "sessionId"}, "todo": {"sessionId"}, "plan": {"planId", "dependsOn"}}[kind] {
		if has(key) {
			return nil, key + " does not apply to a " + kind
		}
	}
	create := !has("id")
	if kind == "plan" && has("sessionId") {
		if create {
			return nil, "sessionId links an existing plan: save the plan first, then pass its id"
		}
		if has("body") || has("expected") {
			return nil, "Save the plan markdown and its sessionId in separate calls"
		}
		if in["sessionId"] != nil && strings.TrimSpace(pcString(in["sessionId"])) == "" {
			return nil, "sessionId must be a non-empty string"
		}
		if c.Item == "" {
			return nil, "id must be a non-empty string"
		}
		c.Route = 1261
		b["sessionId"] = in["sessionId"]
		return b, ""
	}
	if create && has("expected") {
		return nil, "expected requires an id: pass the id of the note or plan you are replacing, or leave expected out to create"
	}
	if kind == "todo" && has("completed") {
		if _, ok := in["completed"].(bool); !ok {
			return nil, "completed must be a boolean"
		}
		b["completed"] = in["completed"]
	}
	if kind != "plan" && !create && c.Item == "" {
		return nil, "id must be a non-empty string"
	}
	if kind == "note" && has("expected") {
		if _, ok := in["expected"].(string); !ok {
			return nil, "expected must be a string"
		}
		b["expectedBody"] = in["expected"]
	}
	body := pcString(in["body"])
	if create || kind == "plan" || has("body") {
		if strings.TrimSpace(body) == "" {
			return nil, "body must be a non-empty string"
		}
		maximum := map[string]int{"todo": 1000, "note": 3000, "plan": 200000}[kind]
		if pcClip(body, maximum) != body {
			return nil, fmt.Sprintf("body must be at most %d characters", maximum)
		}
	}
	switch kind {
	case "plan":
		if create {
			if !pcHeading.MatchString(body) {
				return nil, "A plan starts with a # title line"
			}
			c.Route = 1258
			b["title"], b["body"] = pcMarkdown(body)
		} else {
			if c.Item == "" {
				return nil, "id must be a non-empty string"
			}
			c.Route = 1260
			b["raw"] = body
			if has("expected") {
				if _, ok := in["expected"].(string); !ok {
					return nil, "expected must be a string"
				}
				b["expectedRaw"] = in["expected"]
			}
		}
	case "note":
		if create {
			return nil, "Creating a note requires a calling session"
		}
		c.Route = 1256
		if !has("body") && !has("planId") {
			return nil, "body or planId is required to change a note"
		}
		if has("body") {
			b["body"] = body
		}
	case "todo":
		c.Route = 1253
		if create {
			c.Route = 1252
			b["id"] = pcUUID()
		}
		if !has("body") && !has("completed") && !has("planId") && !has("dependsOn") {
			return nil, "body, completed, planId or dependsOn is required to change a todo"
		}
		if has("body") {
			b["text"] = body
		}
	}
	if has("planId") {
		b["planId"] = nil
		if in["planId"] != nil {
			id := strings.TrimSpace(pcString(in["planId"]))
			if id == "" {
				return nil, "planId must be a non-empty string or null"
			}
			b["planId"] = id
		}
	}
	if has("dependsOn") {
		values, ok := in["dependsOn"].([]any)
		if !ok {
			return nil, "dependsOn must be an array of todo ids"
		}
		deps := []any{}
		seen := map[string]bool{}
		for _, value := range values {
			id := strings.TrimSpace(pcString(value))
			if id == "" {
				return nil, "dependsOn must be an array of todo ids"
			}
			if !seen[id] {
				deps = append(deps, id)
				seen[id] = true
			}
		}
		b["dependsOn"] = deps
	}
	return b, ""
}

var pcHeading = regexp.MustCompile(`^\s*#\s+\S`)

func (s *pcStore) knowledgePlan(c pcCall, row pcObject, raw string) pcObject {
	file := pcString(row["file"])
	entry := pcObject{"id": row["id"], "title": row["title"], "source": "personal", "createdAt": row["createdAt"],
		"path": filepath.ToSlash(filepath.Join(c.Profile, "projects", c.Scope, "plans", file))}
	if progress := pcProgress([]byte(raw)); progress != nil {
		entry["progress"] = progress
	}
	sessions, _ := s.doc["planSessions"].(pcObject)
	if link, ok := sessions[pcString(row["id"])].(pcObject); ok {
		entry["session"] = pcObject{"sessionId": link["sessionId"], "linkedAt": link["linkedAt"]}
	}
	return entry
}

func (s *pcStore) knowledgeList(c pcCall, b pcObject) pcObject {
	result := pcObject{"notes": []any{}, "todos": []any{}, "plans": []any{}}
	done := map[string]bool{}
	for _, v := range s.rows("todos") {
		row := v.(pcObject)
		done[pcString(row["id"])] = row["completed"] == true
	}
	for _, kind := range []string{"note", "todo", "plan"} {
		if b["kind"] != "" && b["kind"] != kind {
			continue
		}
		list := []any{}
		for _, v := range s.rows(kind + "s") {
			row := v.(pcObject)
			link := row["planId"]
			if kind == "plan" {
				if row["shared"] == true {
					continue
				}
				link = row["id"]
			}
			if b["planId"] != nil && link != b["planId"] {
				continue
			}
			if kind == "todo" && b["ready"] == true {
				deps, _ := row["dependsOn"].([]any)
				if row["completed"] == true || slices.ContainsFunc(deps, func(id any) bool { return !done[pcString(id)] }) {
					continue
				}
			}
			if kind == "plan" {
				if s.plans == nil && s.dir != nil {
					s.plans, _ = archiveDir(s.dir, "plans", false)
				}
				var raw []byte
				if s.plans != nil {
					raw, _ = pcRead(s.plans, pcString(row["file"]), 800000)
				}
				row = s.knowledgePlan(c, row, string(raw))
			}
			list = append(list, row)
		}
		result[kind+"s"] = list
	}
	return result
}

func (s *pcStore) knowledge(c pcCall, b pcObject, now int64) (int, pcObject) {
	if c.Route == 1250 {
		return 200, s.knowledgeList(c, b)
	}
	kind := pcString(b["kind"])
	failure := func(status int, message string) (int, pcObject) { return status, pcObject{"error": message} }
	personal := func(id string) bool {
		rows := s.rows("plans")
		i := pcFind(rows, id)
		return i >= 0 && rows[i].(pcObject)["shared"] != true
	}
	if kind == "plan" && c.Route != 1258 && !personal(c.Item) {
		return failure(404, "Plan not found: "+c.Item)
	}
	if p := pcString(b["planId"]); p != "" && !personal(p) {
		return failure(400, "Plan "+p+" not found")
	}
	var status int
	var result pcObject
	switch kind {
	case "todo":
		id := c.Item
		if c.Route == 1252 {
			id = pcString(b["id"])
		}
		if c.Route != 1254 {
			rows := s.rows("todos")
			index := pcFind(rows, id)
			if index < 0 && c.Route == 1253 {
				return failure(404, "Todo not found")
			}
			plan := pcString(b["planId"])
			if _, ok := b["planId"]; !ok && index >= 0 {
				plan = pcString(rows[index].(pcObject)["planId"])
			}
			deps, patch := b["dependsOn"].([]any)
			if !patch && index >= 0 {
				deps, _ = rows[index].(pcObject)["dependsOn"].([]any)
			}
			for _, d := range deps {
				key := pcString(d)
				if key == id {
					return failure(400, "A todo cannot depend on itself")
				}
				i := pcFind(rows, key)
				if i < 0 {
					return failure(400, "Dependency "+key+" not found")
				}
				if plan == "" || rows[i].(pcObject)["planId"] != plan {
					return failure(400, "A dependency must link two todos of the same plan")
				}
			}
			for _, v := range rows {
				other := v.(pcObject)
				links, _ := other["dependsOn"].([]any)
				if slices.Contains(links, any(id)) && (plan == "" || other["planId"] != plan) {
					return failure(400, "A dependency must link two todos of the same plan")
				}
			}
			if c.Route == 1252 && len(rows) >= 500 {
				return failure(400, "A project can hold at most 500 todos")
			}
		}
		if text, ok := b["text"]; ok && pcText(text, 1000) == "" {
			return 400, nil
		}
		status = s.todos(c, b, now)
		if status == 400 {
			return failure(400, "Dependencies cannot form a cycle")
		}
		if status == 200 && c.Route != 1254 {
			rows := s.rows("todos")
			i := pcFind(rows, id)
			if i < 0 {
				return 503, nil
			}
			result = pcObject{"todo": rows[i]}
		}
	case "note":
		status, result = s.notes(c, b, now)
		if status == 409 {
			return failure(409, "Project note changed; reload before saving")
		}
	case "plan":
		if c.Route == 1258 && len(s.rows("plans")) >= 500 {
			return failure(400, "A project can hold at most 500 personal plans")
		}
		read := c
		if c.Route == 1261 {
			read.Route = 1259
		}
		status, result = s.plan(read, b, now)
		if status == 409 {
			return failure(409, "Plan changed; reload before saving")
		}
		if status < 300 && c.Route == 1259 {
			return 200, pcObject{"id": result["id"], "title": result["title"]}
		}
		if status < 300 && c.Route != 1262 {
			row, _ := result["plan"].(pcObject)
			raw := string(s.newPlan)
			if c.Route == 1261 {
				row = result
				raw = pcString(result["raw"])
				sessions, ok := s.doc["planSessions"].(pcObject)
				if !ok {
					if s.doc["planSessions"] != nil {
						return 503, nil
					}
					sessions = pcObject{}
					s.doc["planSessions"] = sessions
				}
				if b["sessionId"] == nil {
					delete(sessions, c.Item)
				} else {
					sessions[c.Item] = pcObject{"sessionId": strings.TrimSpace(pcString(b["sessionId"])), "linkedAt": now}
				}
			}
			entry := s.knowledgePlan(c, row, raw)
			result = pcObject{"plan": entry}
			if c.Route != 1261 && entry["progress"] == nil {
				result["warning"] = `This plan has no "## Steps" checklist ("- [ ] step" lines under a "## Steps" heading), so its progress cannot be shown. Add one with the plan's coarse steps.`
			}
		}
	}
	if status == 404 {
		if kind == "todo" {
			return failure(404, "Todo not found")
		}
		return failure(404, map[string]string{"plan": "Plan", "note": "Note"}[kind]+" not found: "+c.Item)
	}
	if status >= 400 {
		return status, nil
	}
	if c.knowledge == "knowledge.delete" {
		return 200, pcObject{"deleted": true}
	}
	return 200, result
}

//export oc_project_context
func oc_project_context(p *C.char, n C.uint64_t, out *C.char, capacity C.uint64_t) C.uint64_t {
	var c pcCall
	if n > 26<<20 || capacity != 16<<20 || json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &c) != nil {
		return 0
	}
	status, body := pcExecute(c)
	if status == 413 {
		body = []byte(`{"error":"The plan file is larger than 800 kB","code":"plan_file_too_large"}`)
	}
	if body == nil {
		message := map[int]string{400: "Invalid project content", 403: "Project not authorized", 404: "Item not found", 409: "Project content changed; reload before saving", 503: "Project storage unavailable"}[status]
		if status == 500 {
			message = "Invalid repository notes and todos"
		}
		body, _ = json.Marshal(pcObject{"error": message})
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(capacity)), body)
	return C.uint64_t(status*100000000 + len(body))
}
func pcSync(dir *os.File) error { return plat.Sync(int(dir.Fd())) }

func pcPinned(path string, dev, ino uint64, private bool) (*os.File, error) {
	fd, err := plat.OpenDir(path)
	if err != nil {
		return nil, err
	}
	if !plat.CheckDir(fd, dev, ino) || private && !plat.PushPrivate(fd, true) {
		plat.Close(fd)
		return nil, pcUnavailable
	}
	return os.NewFile(uintptr(fd), path), nil
}

func pcChild(parent *os.File, name string) (*os.File, error) {
	fd, err := plat.Openat(int(parent.Fd()), name, plat.Directory|plat.Safe, 0)
	if err != nil {
		return nil, err
	}
	if !pcShared(fd, true) {
		plat.Close(fd)
		return nil, pcUnavailable
	}
	return os.NewFile(uintptr(fd), filepath.Join(parent.Name(), name)), nil
}

func pcOpenFile(dir *os.File, name string, mask uint32) (*os.File, int64, error) {
	fd, err := plat.Openat(int(dir.Fd()), name, os.O_RDONLY|plat.Safe, 0)
	if err != nil {
		return nil, 0, err
	}
	f := os.NewFile(uintptr(fd), name)
	info, err := f.Stat()
	check := pcShared
	if mask == 0077 {
		check = plat.Private
	}
	if err != nil || !info.Mode().IsRegular() || !check(fd, false) {
		f.Close()
		return nil, 0, pcUnavailable
	}
	return f, info.Size(), nil
}
