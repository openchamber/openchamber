package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"math"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"ocplace/plat"
)

// folders.ts, folder-sessions.ts, drafts.ts and projects.ts.

type acctJSONMap = map[string]any

// Where a repository is open on this machine. The first checkout keeps it.
type acctCheckout struct{ id, directory string }

func acctProjectPath(id string) string {
	raw, err := base64.RawURLEncoding.DecodeString(strings.TrimPrefix(id, "path_"))
	if err != nil || !strings.HasPrefix(id, "path_") {
		return ""
	}
	return string(raw)
}

func (r *acctRuntime) bindings(ns string) map[string]string {
	out := map[string]string{}
	if raw := acctOptional(r.syncFile(ns + "-checkouts.json")); raw != nil && json.Unmarshal(raw, &out) != nil {
		acctMissing("The checkouts of synced projects are unreadable")
	}
	return out
}

func (r *acctRuntime) checkouts(ns string) (out acctMap[acctCheckout]) {
	v, _ := acctParse(acctOptional(filepath.Join(r.dir, "project-identities.json")))
	held, _ := acctOwn(v, "projects")
	projects, _ := held.(acctJSONMap)
	twice := map[string]bool{}
	for _, project := range acctSorted(projects) {
		directory := acctProjectPath(project)
		identity, _ := acctOwn(projects[project], "identity")
		id, _ := acctOwn(identity, "id")
		scope, _ := id.(string)
		if directory == "" || scope == "" {
			continue
		}
		twice[scope] = out.has(scope)
		out.set(scope, acctCheckout{project, directory})
	}
	for scope, ambiguous := range twice {
		if ambiguous {
			out.drop(scope)
		}
	}
	bound, updated := r.bindings(ns), false
	for _, scope := range slices.Clone(out.keys) {
		if at, found := bound[scope]; !found {
			bound[scope], updated = out.m[scope].id, true
		} else if at != out.m[scope].id {
			out.drop(scope)
		}
	}
	if updated {
		acctDurable(r.syncFile(ns+"-checkouts.json"), acctJSON(bound))
	}
	return out
}

// Writes a file this server also writes, unless it changed meanwhile.
func (r *acctRuntime) swapFile(name string, before []byte, next any, notice any) bool {
	return r.swapFileOf(name, before, next, notice, "")
}

// The files of a removed draft go in the same turn, or they would take along
// what a window saved under its name right after.
func (r *acctRuntime) swapFileOf(name string, before []byte, next any, notice any, gone string) bool {
	var old any
	if before != nil {
		old = string(before)
	}
	return r.consult("swap", acctJSONMap{"gone": gone, "name": name, "before": old, "next": string(bytes.TrimSpace(acctPretty(next))), "notice": notice}) == true
}

const acctSwaps = 20

func acctNumber(v any) (float64, bool) {
	f, ok := v.(float64)
	return f, ok && !math.IsInf(f, 0) && !math.IsNaN(f)
}

func acctTexts(v any) ([]string, bool) {
	rows, ok := v.([]any)
	out := []string{}
	for _, row := range rows {
		text, is := row.(string)
		ok = ok && is
		out = append(out, text)
	}
	return out, ok
}

func acctUnique(rows []string) []string {
	out := slices.Clone(rows)
	sort.Slice(out, func(i, j int) bool { return acctBefore(out[i], out[j]) })
	return slices.Compact(out)
}

// session-folders/store.ts.
func acctFolderGood(v any) bool {
	f, ok := v.(acctJSONMap)
	for _, key := range []string{"id", "name"} {
		_, text := f[key].(string)
		ok = ok && text
	}
	_, created := acctNumber(f["createdAt"])
	_, members := acctTexts(f["sessionIds"])
	if ok = ok && created && members; !ok {
		return false
	}
	if v := f["parentId"]; v != nil {
		if _, ok = v.(string); !ok {
			return false
		}
	}
	if v, found := f["sessionSources"]; found {
		rows, is := v.(acctJSONMap)
		for _, row := range rows {
			_, text := row.(string)
			is = is && text
		}
		if !is {
			return false
		}
	}
	if v, found := f["mergedFolderIds"]; found {
		if _, ok = acctTexts(v); !ok {
			return false
		}
	}
	return true
}

func acctFoldersGood(v any) bool {
	s, ok := v.(acctJSONMap)
	scopes, mapped := s["foldersMap"].(acctJSONMap)
	if !ok || !mapped || s["version"] != float64(1) {
		return false
	}
	for _, rows := range scopes {
		list, is := rows.([]any)
		if !is || slices.ContainsFunc(list, func(row any) bool { return !acctFolderGood(row) }) {
			return false
		}
	}
	if _, ok = acctTexts(s["collapsedFolderIds"]); !ok {
		return false
	}
	times := func(v any, found bool) bool {
		rows, is := v.(acctJSONMap)
		for _, at := range rows {
			_, number := acctNumber(at)
			is = is && number
		}
		return is || !found
	}
	deleted, found := s["deletedFolderIds"]
	if !times(deleted, found) {
		return false
	}
	if v, found := s["folderOrder"]; found {
		rows, is := v.(acctJSONMap)
		for _, ids := range rows {
			_, texts := acctTexts(ids)
			is = is && texts
		}
		if !is {
			return false
		}
	}
	if v, found := s["removedMemberIds"]; found {
		rows, is := v.(acctJSONMap)
		for _, members := range rows {
			is = is && times(members, true)
		}
		return is
	}
	return true
}

const acctFoldersFile = "sessions-directories.json"

func (r *acctRuntime) folderState() (raw []byte, state acctJSONMap) {
	if raw = acctOptional(filepath.Join(r.dir, acctFoldersFile)); raw == nil {
		return nil, acctJSONMap{"version": float64(1), "foldersMap": acctJSONMap{}, "collapsedFolderIds": []any{}, "updatedAt": float64(0)}
	}
	v, _ := acctParse(raw)
	if !acctFoldersGood(v) {
		acctMissing("Stored session folders are malformed")
	}
	state = v.(acctJSONMap)
	delete(state, "machineSessions")
	if at, ok := acctNumber(state["updatedAt"]); ok {
		r.folders.file = max(r.folders.file, at)
	}
	return raw, state
}

// What other machines report about their chats lives in memory only.
type acctReports struct {
	owner    string
	machines acctJSONMap // directory, then device
	revision float64
	file     float64
	kept     []string
}

func (r *acctRuntime) tellFolders(changed bool) {
	f := &r.folders
	if changed {
		f.revision = max(float64(int64(acctNow())), f.file+1, f.revision+1)
	}
	var machines any
	if f.owner != "" {
		machines = f.machines
	}
	r.tell("folders", acctJSONMap{"machines": machines, "revision": f.revision, "kept": append([]string{}, f.kept...)})
	if changed {
		r.emit("openchamber:session-folders-changed", acctJSONMap{"updatedAt": f.revision})
	}
}

func acctRedirects(state acctJSONMap) string {
	out := []string{}
	scopes, _ := state["foldersMap"].(acctJSONMap)
	for scope, rows := range scopes {
		for from, to := range acctAliases(rows.([]any)) {
			out = append(out, string(acctJSON([]string{scope, from, to})))
		}
	}
	slices.Sort(out)
	return strings.Join(out, "\x00")
}

// importSnapshot. plan answers nil when nothing changes.
func (r *acctRuntime) importFolders(plan func(state acctJSONMap, at float64) (next acctJSONMap, after func())) {
	for range acctSwaps {
		raw, state := r.folderState()
		at := float64(int64(acctNow()))
		next, after := plan(state, at)
		if next == nil {
			if after != nil {
				after()
			}
			return
		}
		held, _ := acctNumber(state["updatedAt"])
		next = maps.Clone(next)
		next["updatedAt"] = max(at, held+1)
		if len(acctJSON(next)) > 4<<20 {
			acctMissing("Session folders too large")
		}
		f := &r.folders
		shown := next["updatedAt"].(float64)
		if !r.swapFile(acctFoldersFile, raw, next, nil) {
			continue
		}
		f.file = max(f.file, shown)
		if after != nil {
			after()
		}
		if f.revision >= shown {
			f.revision++
			r.tellFolders(false)
		}
		r.emit("openchamber:session-folders-changed", acctJSONMap{"updatedAt": max(shown, f.revision)})
		if acctRedirects(state) != acctRedirects(next) {
			r.emit("openchamber:session-drafts-changed", acctJSONMap{"updatedAt": shown})
		}
		return
	}
	acctMissing("Session folders are busy")
}

// folder-changes.ts.
func acctSibling(f acctJSONMap) string {
	return string(acctJSON([]any{f["parentId"], strings.ToLower(pcTrim(f["name"]))}))
}

func acctAliases(folders []any) map[string]string {
	out := map[string]string{}
	for _, row := range folders {
		f := row.(acctJSONMap)
		id := f["id"].(string)
		merged, _ := acctTexts(f["mergedFolderIds"])
		for _, alias := range merged {
			held, found := out[alias]
			if !found {
				held = alias
			}
			if acctBefore(id, alias) && acctBefore(id, held) {
				out[alias] = id
			}
		}
	}
	return out
}

func acctResolved(id string, aliases map[string]string) string {
	for {
		next, found := aliases[id]
		if !found || !acctBefore(next, id) {
			return id
		}
		id = next
	}
}

func acctJoin(first, second, winner acctJSONMap) acctJSONMap {
	out := maps.Clone(winner)
	sources := acctJSONMap{}
	for _, side := range []acctJSONMap{first, second, winner} {
		held, _ := side["sessionSources"].(acctJSONMap)
		maps.Copy(sources, held)
	}
	a, _ := acctTexts(first["mergedFolderIds"])
	b, _ := acctTexts(second["mergedFolderIds"])
	merged := acctUnique(append(a, b...))
	a, _ = acctTexts(first["sessionIds"])
	b, _ = acctTexts(second["sessionIds"])
	ids := []string{}
	for _, id := range append(a, b...) {
		if !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	out["sessionIds"] = acctAnyList(ids)
	delete(out, "sessionSources")
	delete(out, "mergedFolderIds")
	if len(sources) > 0 {
		out["sessionSources"] = sources
	}
	if len(merged) > 0 {
		out["mergedFolderIds"] = acctAnyList(merged)
	}
	return out
}

func acctAnyList(rows []string) []any {
	out := []any{}
	for _, row := range rows {
		out = append(out, row)
	}
	return out
}

func acctSources(f acctJSONMap, device string) acctJSONMap {
	out := acctJSONMap{}
	held, _ := f["sessionSources"].(acctJSONMap)
	ids, _ := acctTexts(f["sessionIds"])
	for _, id := range ids {
		if out[id] = held[id]; out[id] == nil {
			out[id] = device
		}
	}
	return out
}

func acctFolderItem(f acctJSONMap, device string) *syncItem {
	ids, _ := acctTexts(f["sessionIds"])
	merged, _ := acctTexts(f["mergedFolderIds"])
	id := f["id"].(string)
	merged = slices.DeleteFunc(acctUnique(merged), func(alias string) bool { return !acctBefore(id, alias) })
	return acctJSONItem(acctJSONMap{"id": id, "name": f["name"], "createdAt": f["createdAt"], "parentId": f["parentId"],
		"sessionIds": acctAnyList(acctUnique(ids)), "sessionSources": acctSources(f, device), "mergedFolderIds": acctAnyList(merged)})
}

func acctScopeFolders(state acctJSONMap, directory string) []any {
	scopes, _ := state["foldersMap"].(acctJSONMap)
	rows, _ := scopes[directory].([]any)
	return rows
}

func acctOrderOf(state acctJSONMap, directory string) ([]string, bool) {
	held, _ := state["folderOrder"].(acctJSONMap)
	if ids, found := held[directory]; found {
		out, _ := acctTexts(ids)
		return out, true
	}
	out := []string{}
	for _, row := range acctScopeFolders(state, directory) {
		out = append(out, row.(acctJSONMap)["id"].(string))
	}
	return out, false
}

func acctOrderFolders(folders []any, ids []string) []any {
	rank := func(row any) int {
		id := row.(acctJSONMap)["id"].(string)
		for i := len(ids) - 1; i >= 0; i-- {
			if ids[i] == id {
				return i
			}
		}
		return len(ids)
	}
	out := slices.Clone(folders)
	sort.SliceStable(out, func(i, j int) bool { return rank(out[i]) < rank(out[j]) })
	return out
}

func acctPlaced(folders []any) []any {
	placed := map[string]string{}
	for _, row := range folders {
		f := row.(acctJSONMap)
		ids, _ := acctTexts(f["sessionIds"])
		for _, id := range ids {
			if at, found := placed[id]; !found || acctBefore(f["id"].(string), at) {
				placed[id] = f["id"].(string)
			}
		}
	}
	out := []any{}
	for _, row := range folders {
		f := row.(acctJSONMap)
		ids, _ := acctTexts(f["sessionIds"])
		kept := slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return placed[id] != f["id"] })
		if len(kept) != len(ids) {
			f = maps.Clone(f)
			f["sessionIds"] = acctAnyList(kept)
		}
		out = append(out, f)
	}
	return out
}

// A copy of a section of the state, so the state itself stays as it was read.
func acctWithin(state acctJSONMap, section string, change func(acctJSONMap)) acctJSONMap {
	next := maps.Clone(state)
	held, _ := next[section].(acctJSONMap)
	copied := acctJSONMap{}
	maps.Copy(copied, held)
	change(copied)
	next[section] = copied
	return next
}

func acctNormalSiblings(state acctJSONMap, directories []string, at float64, device string) acctJSONMap {
	next := state
	for _, directory := range directories {
		before := acctScopeFolders(state, directory)
		aliases, retired := acctAliases(before), []string{}
		join := func(winner, loser acctJSONMap) acctJSONMap {
			winner, loser = maps.Clone(winner), maps.Clone(loser)
			winner["sessionSources"], loser["sessionSources"] = acctSources(winner, device), acctSources(loser, device)
			out := acctJoin(winner, loser, winner)
			ids, _ := acctTexts(out["sessionIds"])
			out["sessionIds"] = acctAnyList(acctUnique(ids))
			merged, _ := acctTexts(out["mergedFolderIds"])
			lost := loser["id"].(string)
			out["mergedFolderIds"] = acctAnyList(acctUnique(append(merged, lost)))
			aliases[lost] = winner["id"].(string)
			retired = append(retired, lost)
			return out
		}
		reparent := func(f acctJSONMap) acctJSONMap {
			parent, _ := f["parentId"].(string)
			to := acctResolved(parent, aliases)
			if parent == "" || to == parent {
				return f
			}
			f = maps.Clone(f)
			if f["parentId"] = to; to == f["id"] {
				f["parentId"] = nil
			}
			return f
		}
		var live acctMap[acctJSONMap]
		for _, row := range before {
			live.set(row.(acctJSONMap)["id"].(string), row.(acctJSONMap))
		}
		for _, row := range before {
			f := row.(acctJSONMap)
			id := f["id"].(string)
			if target := acctResolved(id, aliases); target != id && live.has(target) {
				live.set(target, join(live.m[target], f))
				live.drop(id)
			}
		}
		folders := []any{}
		for _, id := range live.keys {
			folders = append(folders, reparent(live.m[id]))
		}
		for {
			byName, unique := map[string]int{}, []any{}
			for _, row := range folders {
				f := row.(acctJSONMap)
				name := acctSibling(f)
				at, found := byName[name]
				if !found {
					byName[name] = len(unique)
					unique = append(unique, f)
					continue
				}
				winner, loser := unique[at].(acctJSONMap), f
				if acctBefore(f["id"].(string), winner["id"].(string)) {
					winner, loser = loser, winner
				}
				unique[at] = join(winner, loser)
			}
			if len(unique) == len(folders) {
				break
			}
			folders = nil
			for _, row := range unique {
				folders = append(folders, reparent(row.(acctJSONMap)))
			}
		}
		folders = acctPlaced(folders)
		order, _ := acctOrderOf(state, directory)
		ids := []string{}
		for _, id := range order {
			if id = acctResolved(id, aliases); !slices.Contains(ids, id) {
				ids = append(ids, id)
			}
		}
		if slices.Equal(ids, order) && bytes.Equal(acctJSON(folders), acctJSON(append([]any{}, before...))) {
			continue
		}
		next = acctWithin(next, "foldersMap", func(m acctJSONMap) { m[directory] = acctOrderFolders(folders, ids) })
		next = acctWithin(next, "folderOrder", func(m acctJSONMap) { m[directory] = acctAnyList(ids) })
		next = acctWithin(next, "deletedFolderIds", func(m acctJSONMap) {
			for _, id := range retired {
				m[id] = at
			}
		})
		held, _ := acctTexts(next["collapsedFolderIds"])
		collapsed := []string{}
		for _, id := range held {
			if id = acctResolved(id, aliases); !slices.Contains(collapsed, id) {
				collapsed = append(collapsed, id)
			}
		}
		next["collapsedFolderIds"] = acctAnyList(collapsed)
	}
	return next
}

// session-index/index.ts, the part folders need.
type acctChat struct {
	id, title, directory string
	pin                  any
}

func (r *acctRuntime) chats(at *acctOpenCode) (out []acctChat, ok bool) {
	if at == nil || at.url == "" {
		return nil, false
	}
	overlay := acctJSONMap{}
	if raw, err := os.ReadFile(filepath.Join(r.dir, "sessions-archive.json")); err == nil {
		v, _ := acctParse(raw)
		if overlay, ok = v.(acctJSONMap); !ok {
			return nil, false
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	seen := map[string]bool{}
	for cursor := ""; ; {
		address := at.url + "/api/session?limit=500"
		if cursor != "" {
			address += "&cursor=" + url.QueryEscape(cursor)
		}
		req, err := http.NewRequestWithContext(ctx, "GET", address, nil)
		if err != nil {
			return nil, false
		}
		if at.auth != "" {
			req.Header.Set("Authorization", at.auth)
		}
		res, err := acctLocalClient.Do(req)
		if err != nil {
			return nil, false
		}
		raw, err := io.ReadAll(res.Body)
		res.Body.Close()
		v, _ := acctParse(raw)
		page, _ := v.(acctJSONMap)
		rows, listed := page["data"].([]any)
		if err != nil || res.StatusCode != 200 || !listed {
			return nil, false
		}
		for _, row := range rows {
			if chat, shown := acctChatOf(row, overlay); shown {
				out = append(out, chat)
			}
		}
		held, _ := acctOwn(page["cursor"], "next")
		if page["cursor"] == nil {
			held = page["next"]
		}
		if cursor, _ = held.(string); cursor == "" || seen[cursor] {
			return out, true
		}
		seen[cursor] = true
	}
}

// Only chats of their own that are neither hidden nor archived.
func acctChatOf(v any, overlay acctJSONMap) (out acctChat, shown bool) {
	row, _ := v.(acctJSONMap)
	id, _ := row["id"].(string)
	meta, _ := row["metadata"].(acctJSONMap)
	ours, _ := meta["openchamber"].(acctJSONMap)
	parent, _ := row["parentID"].(string)
	if other, _ := ours["parentID"].(string); parent == "" {
		parent = other
	}
	held, _ := acctOwn(row["time"], "archived")
	at, _ := held.(float64)
	archived := at != 0
	if v, found := overlay[id]; found {
		archived = v != nil
	}
	if id == "" || parent != "" || meta["hidden"] == true || archived {
		return out, false
	}
	title, _ := row["title"].(string)
	directory, _ := row["directory"].(string)
	if v, _ := acctOwn(row["location"], "directory"); v != nil {
		directory, _ = v.(string)
	}
	out = acctChat{id: id, title: title, directory: directory}
	if pinned, ok := ours["pinned"].(acctJSONMap); ok {
		list, text := pinned["list"].(string)
		if at, number := acctNumber(pinned["at"]); number && (pinned["list"] == nil || text && list != "") {
			pin := acctJSONMap{"at": at, "list": nil}
			if list != "" {
				pin["list"] = list
			}
			out.pin = pin
		}
	}
	return out, true
}

func acctInside(root, file string) bool {
	rel, err := filepath.Rel(root, file)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func (r *acctRuntime) worktrees(directory string) []string {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	raw, err := exec.CommandContext(ctx, "git", "-C", directory, "worktree", "list", "--porcelain").Output()
	if err != nil {
		return nil
	}
	sub := ""
	v, _ := acctParse(acctOptional(filepath.Join(r.dir, "project-identities.json")))
	projects, _ := acctOwn(v, "projects")
	row, _ := acctOwn(projects, "path_"+base64.RawURLEncoding.EncodeToString([]byte(directory)))
	identity, _ := acctOwn(row, "identity")
	if kind, _ := acctOwn(identity, "kind"); kind == "git" {
		held, _ := acctOwn(identity, "subpath")
		sub, _ = held.(string)
	}
	out := []string{}
	for _, line := range strings.Split(string(raw), "\n") {
		if tree, ok := strings.CutPrefix(line, "worktree "); ok {
			out = append(out, filepath.Join(tree, sub))
		}
	}
	return out
}

func acctFolderMembers(folders []any, device string) map[string]bool {
	out := map[string]bool{}
	for _, row := range folders {
		for id, source := range acctSources(row.(acctJSONMap), device) {
			if source == device {
				out[id] = true
			}
		}
	}
	return out
}

// What this machine reports: chats in folders and pinned ones, by directory.
func (r *acctRuntime) ownChats(chats []acctChat, state acctJSONMap, directories []string, device string, machine acctJSONMap) map[string]acctJSONMap {
	out := map[string]acctJSONMap{}
	trees := map[string][]string{}
	for _, directory := range directories {
		if slices.ContainsFunc(chats, func(c acctChat) bool { return c.pin != nil && c.directory != "" && !acctInside(directory, c.directory) }) {
			trees[directory] = r.worktrees(directory)
		}
	}
	for _, directory := range directories {
		members := acctFolderMembers(acctScopeFolders(state, directory), device)
		sessions := acctJSONMap{}
		for _, c := range chats {
			filed := members[c.id]
			pinned := c.pin != nil && (filed || c.directory != "" && (acctInside(directory, c.directory) ||
				slices.ContainsFunc(trees[directory], func(tree string) bool { return acctInside(tree, c.directory) })))
			if !filed && !pinned {
				continue
			}
			row := acctJSONMap{"title": c.title, "pin": nil}
			if pinned {
				row["pin"] = c.pin
			}
			sessions[c.id] = row
		}
		if len(sessions) > 0 {
			out[directory] = acctJSONMap{"machine": machine, "sessions": sessions}
		}
	}
	return out
}

func acctMachineGood(v any) bool {
	m, ok := v.(acctJSONMap)
	machine, _ := m["machine"].(acctJSONMap)
	sessions, listed := m["sessions"].(acctJSONMap)
	_, name := machine["name"].(string)
	_, server := machine["serverId"].(string)
	held, found := machine["serverId"]
	if !ok || len(m) != 2 || len(machine) != 2 || !listed || !name || !found || !server && held != nil {
		return false
	}
	for _, v := range sessions {
		row, _ := v.(acctJSONMap)
		_, title := row["title"].(string)
		held, found := row["pin"]
		if len(row) != 2 || !title || !found {
			return false
		}
		if held != nil {
			pin, _ := held.(acctJSONMap)
			_, at := acctNumber(pin["at"])
			list, listed := pin["list"]
			_, text := list.(string)
			if len(pin) != 2 || !at || !listed || list != nil && !text {
				return false
			}
		}
	}
	return true
}

var acctDeviceKey = regexp.MustCompile(`^[A-Za-z0-9_-]{1,128}$`)

func (r *acctRuntime) foldersKind(at acctPlace) *acctAdapter {
	device, f := at.device, &r.folders
	a := &acctAdapter{ns: "folders", delay: acctUsual, scopeOf: acctScopeFirst}
	// A newer account takes the reports over from the one before it.
	previous := f.owner != "" && len(f.machines) > 0
	f.owner, f.machines = at.space, acctJSONMap{}
	owner := r.sync.revision
	keep := func() {
		kept := []string{}
		for _, id := range r.bindings("folders") {
			if directory := acctProjectPath(id); directory != "" {
				kept = append(kept, directory)
			}
		}
		slices.Sort(kept)
		if !slices.Equal(kept, f.kept) {
			f.kept = kept
			r.tellFolders(false)
		}
	}
	keep()
	r.tellFolders(previous)
	a.release = func() {
		if f.owner == at.space && r.sync.revision <= owner+1 {
			had := len(f.machines) > 0
			f.owner, f.machines, f.kept = "", acctJSONMap{}, nil
			r.tellFolders(had)
		}
	}
	machine := func() acctJSONMap {
		var server any
		if r.host.ServerID != "" {
			server = r.host.ServerID
		}
		return acctJSONMap{"name": r.device.Name, "serverId": server}
	}
	own := func(state acctJSONMap, directories []string) (out map[string]acctJSONMap, ok bool) {
		mine, from := machine(), r.openCode.Load()
		r.await(func() {
			var chats []acctChat
			if chats, ok = r.chats(from); ok {
				out = r.ownChats(chats, state, directories, device, mine)
			}
		})
		return out, ok
	}
	component := func(id string) string {
		if id == "order" || strings.HasPrefix(id, ":") {
			return ":" + id
		}
		return id
	}
	folderID := func(component string) string { return strings.TrimPrefix(component, ":") }
	readItem := func(state acctJSONMap, directory, component string) *syncItem {
		if component == "order" {
			if ids, written := acctOrderOf(state, directory); len(ids) > 0 || written {
				return acctJSONItem(acctJSONMap{"ids": acctAnyList(ids)})
			}
			return nil
		}
		id := folderID(component)
		if _, gone := acctOwn(state["deletedFolderIds"], id); gone {
			return nil
		}
		for _, row := range acctScopeFolders(state, directory) {
			if row.(acctJSONMap)["id"] == id {
				return acctFolderItem(row.(acctJSONMap), device)
			}
		}
		return nil
	}
	report := func(directory, from string) *syncItem {
		held, _ := acctOwn(f.machines, directory)
		if value, _ := acctOwn(held, from); value != nil && f.owner == at.space {
			return acctJSONItem(value)
		}
		return nil
	}
	directoriesOf := func(mapped acctMap[acctCheckout]) []string {
		out := []string{}
		for _, scope := range mapped.keys {
			out = append(out, mapped.m[scope].directory)
		}
		return out
	}
	a.replicaOf = func(key string) bool {
		parts := acctExact(key)
		return len(parts) > 2 && parts[1] == "sessions" && parts[2] != device
	}
	a.replica = func(key string) (*syncItem, string) {
		parts := acctExact(key)
		if len(parts) < 3 {
			return nil, ""
		}
		item := report(acctProjectPath(r.bindings("folders")[parts[0]]), parts[2])
		if item == nil {
			return nil, ""
		}
		return item, *acctItemRevision(item)
	}
	a.list = func() acctListing {
		var mapped acctMap[acctCheckout]
		var state acctJSONMap
		r.importFolders(func(current acctJSONMap, now float64) (acctJSONMap, func()) {
			mapped = r.checkouts("folders")
			state = acctNormalSiblings(current, directoriesOf(mapped), now, device)
			if acctAlike(state, current) {
				return nil, nil
			}
			return state, nil
		})
		keep()
		out := acctListing{scopes: map[string]bool{}}
		mine, known := own(state, directoriesOf(mapped))
		for _, scope := range mapped.keys {
			directory := mapped.m[scope].directory
			out.scopes[scope] = true
			key := acctKey(scope, "sessions", device)
			if value, found := mine[directory]; found {
				out.items = append(out.items, acctLocal{key, scope, *acctItemRevision(acctJSONItem(value))})
			}
			if !known {
				out.incomplete = append(out.incomplete, key)
			}
			components := []string{"order"}
			for _, row := range acctScopeFolders(state, directory) {
				if id := row.(acctJSONMap)["id"].(string); id != "" && !strings.Contains(id, "\x00") && len(id) <= 1024 {
					components = append(components, component(id))
				}
			}
			for _, component := range components {
				if item := readItem(state, directory, component); item != nil {
					out.items = append(out.items, acctLocal{acctKey(scope, component), scope, *acctItemRevision(item)})
				}
			}
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		var item *syncItem
		if parts := acctExact(key); len(parts) > 1 {
			mapped := r.checkouts("folders")
			if mapped.has(parts[0]) {
				directory := mapped.m[parts[0]].directory
				_, state := r.folderState()
				if len(parts) == 2 {
					item = readItem(state, directory, parts[1])
				} else if parts[1] == "sessions" && parts[2] == device {
					mine, _ := own(state, []string{directory})
					if value, found := mine[directory]; found {
						item = acctJSONItem(value)
					}
				}
			}
		}
		if item == nil {
			acctMissing("Folder item no longer exists")
		}
		return item, *acctItemRevision(item)
	}
	plainItem := func(op acctOp) (any, bool) {
		if op.item.ContentType != acctJSONType || len(op.item.Meta) > 0 {
			return nil, false
		}
		return acctParse(op.item.Body)
	}
	applyReport := func(reports acctJSONMap, state acctJSONMap, directory, from string, op acctOp) (acctJSONMap, acctResult) {
		var item *syncItem
		if from == device {
			mine, _ := own(state, []string{directory})
			if value, found := mine[directory]; found {
				item = acctJSONItem(value)
			}
		} else if held, _ := acctOwn(reports, directory); held != nil {
			if value, _ := acctOwn(held, from); value != nil {
				item = acctJSONItem(value)
			}
		}
		if !acctSame(acctItemRevision(item), op.expected) {
			return reports, acctResultOf(op.key, "changed", "")
		}
		if from == device {
			if op.item != nil && item != nil && bytes.Equal(item.Body, op.item.Body) {
				return reports, acctApplied(op.key, acctItemRevision(item))
			}
			return reports, acctResultOf(op.key, "deferred", "kept by this machine")
		}
		var value any
		if op.item != nil {
			var ok bool
			if value, ok = plainItem(op); !ok || !acctMachineGood(value) || !bytes.Equal(acctJSONItem(value).Body, op.item.Body) {
				return reports, acctResultOf(op.key, "rejected", "invalid machine sessions item")
			}
		}
		next := maps.Clone(reports)
		held, _ := next[directory].(acctJSONMap)
		devices := acctJSONMap{}
		maps.Copy(devices, held)
		if delete(devices, from); value != nil {
			devices[from] = value
		}
		if delete(next, directory); len(devices) > 0 {
			next[directory] = devices
		}
		return next, acctApplied(op.key, acctItemRevision(op.item))
	}
	// Nil when a folder of that id is in another project already.
	applyAt := func(state acctJSONMap, directory, component string, op acctOp, now float64) acctJSONMap {
		folders := acctScopeFolders(state, directory)
		order, _ := acctOrderOf(state, directory)
		var value any
		if op.item != nil {
			var ok bool
			if value, ok = acctParse(op.item.Body); !ok {
				acctMissing("invalid folder item")
			}
		}
		if component == "order" {
			ids := []string{}
			if op.item != nil {
				held, _ := acctOwn(value, "ids")
				var ok bool
				if ids, ok = acctTexts(held); !ok {
					acctMissing("invalid folder item")
				}
			}
			next := acctWithin(state, "folderOrder", func(m acctJSONMap) {
				if delete(m, directory); op.item != nil {
					m[directory] = acctAnyList(ids)
				}
			})
			return acctWithin(next, "foldersMap", func(m acctJSONMap) { m[directory] = acctOrderFolders(folders, ids) })
		}
		id := folderID(component)
		rows := []any{}
		for _, row := range folders {
			if row.(acctJSONMap)["id"] != id {
				rows = append(rows, row)
			}
		}
		if op.item != nil {
			if !acctFolderGood(value) || value.(acctJSONMap)["id"] != id {
				acctMissing("Folder id does not match its key")
			}
			scopes, _ := state["foldersMap"].(acctJSONMap)
			for scope, held := range scopes {
				if scope != directory && slices.ContainsFunc(held.([]any), func(row any) bool { return row.(acctJSONMap)["id"] == id }) {
					return nil
				}
			}
			rows = append(rows, value)
		}
		next := acctWithin(state, "deletedFolderIds", func(m acctJSONMap) {
			if delete(m, id); op.item == nil {
				m[id] = now
			}
		})
		return acctWithin(next, "foldersMap", func(m acctJSONMap) { m[directory] = acctOrderFolders(rows, order) })
	}
	a.apply = func(ops []acctOp) (out []acctResult) {
		r.importFolders(func(current acctJSONMap, now float64) (acctJSONMap, func()) {
			mapped := r.checkouts("folders")
			state, before := current, f.machines
			reports := before
			out = nil
			sorted := slices.Clone(ops)
			byOrder := func(op acctOp) int {
				if parts := acctExact(op.key); len(parts) > 1 && parts[1] == "order" {
					return 1
				}
				return 0
			}
			sort.SliceStable(sorted, func(i, j int) bool { return byOrder(sorted[i]) < byOrder(sorted[j]) })
			for _, op := range sorted {
				parts := acctExact(op.key)
				ofMachine := len(parts) == 3 && parts[1] == "sessions" && acctDeviceKey.MatchString(parts[2])
				if len(parts) < 2 || parts[1] == "" || len(parts) > 2 && !ofMachine || parts[0] != op.scope {
					out = append(out, acctResultOf(op.key, "rejected", "invalid folder key"))
					continue
				}
				if !mapped.has(parts[0]) {
					out = append(out, acctResultOf(op.key, "deferred", "project unavailable"))
					continue
				}
				directory, component := mapped.m[parts[0]].directory, parts[1]
				if ofMachine {
					var res acctResult
					reports, res = applyReport(reports, current, directory, parts[2], op)
					out = append(out, res)
					continue
				}
				if !acctSame(acctItemRevision(readItem(current, directory, component)), op.expected) {
					out = append(out, acctResultOf(op.key, "changed", ""))
					continue
				}
				id := folderID(component)
				held, gone := acctOwn(current["deletedFolderIds"], id)
				deleted, _ := held.(float64)
				if op.item != nil && component != "order" && gone && now-deleted <= 30*24*3600_000 {
					folders := acctScopeFolders(state, directory)
					winner := acctResolved(id, acctAliases(folders))
					if winner == id || !slices.ContainsFunc(folders, func(row any) bool { return row.(acctJSONMap)["id"] == winner }) {
						out = append(out, acctResultOf(op.key, "deferred", "folder deleted locally"))
						continue
					}
				}
				var next acctJSONMap
				var item *syncItem
				if acctTry(func() {
					if next = applyAt(state, directory, component, op, now); next == nil {
						return
					}
					item = readItem(next, directory, component)
					if op.item != nil && (item == nil || op.item.ContentType != acctJSONType || len(op.item.Meta) > 0 || !bytes.Equal(item.Body, op.item.Body)) {
						acctMissing("Noncanonical folder item")
					}
				}) != nil {
					out = append(out, acctResultOf(op.key, "rejected", "invalid folder item"))
				} else if next == nil {
					out = append(out, acctResultOf(op.key, "deferred", "folder id already used in another scope"))
				} else {
					state = next
					out = append(out, acctApplied(op.key, acctItemRevision(item)))
				}
			}
			after := func() {
				if f.owner == at.space && !acctAlike(reports, before) {
					f.machines = reports
					r.tellFolders(true)
				}
			}
			if acctAlike(state, current) {
				return nil, after
			}
			return state, after
		})
		return out
	}
	a.merge = func(m acctMerge) acctMerged {
		parts := acctExact(m.key)
		mine := acctMerged{take: "remote"}
		if m.localWins() {
			mine.take = "local"
		}
		if len(parts) > 2 && parts[1] == "sessions" {
			if parts[2] == device && m.local.item != nil {
				return acctMerged{take: "local"}
			}
			return acctMerged{take: "remote"}
		}
		if m.local.item == nil || m.remote.item == nil {
			return acctMerged{take: "remote"}
		}
		if len(parts) > 1 && parts[1] == "order" {
			return mine
		}
		left, right := acctItemObject(m.local.item), acctItemObject(m.remote.item)
		if m.base == nil && acctSibling(left) == acctSibling(right) {
			joined := acctJoin(right, left, right)
			if m.localWins() {
				joined = acctJoin(left, right, left)
			}
			return acctMerged{take: "merged", item: acctFolderItem(joined, device)}
		}
		fields := func(item *syncItem) acctJSONMap {
			folder := acctItemObject(item)
			out := acctJSONMap{}
			for _, key := range []string{"id", "name", "createdAt", "parentId", "sessionIds", "mergedFolderIds"} {
				out[key] = folder[key]
			}
			if out["mergedFolderIds"] == nil {
				out["mergedFolderIds"] = []any{}
			}
			return out
		}
		merged := m.fields(fields, "sessionIds", "mergedFolderIds")
		merged["sessionSources"] = m.fields(func(item *syncItem) acctJSONMap {
			sources, _ := acctItemObject(item)["sessionSources"].(acctJSONMap)
			if sources == nil {
				sources = acctJSONMap{}
			}
			return sources
		})
		if !acctFolderGood(merged) {
			acctMissing("invalid folder item")
		}
		return acctMerged{take: "merged", item: acctFolderItem(merged, device)}
	}
	// The list of chats is only read again when this server saw one change.
	edits, told := int64(-1), ""
	a.print = func() string {
		if now := r.chatEdits.Load(); now != edits {
			if chats, ok := r.chats(r.openCode.Load()); ok {
				edits, told = now, acctRevision([]byte(fmt.Sprint(chats)))
			}
		}
		return acctStamps(filepath.Join(r.dir, acctFoldersFile), filepath.Join(r.dir, "project-identities.json")) + told
	}
	a.snapshot = func(dir string) {
		_, state := r.folderState()
		acctDurable(filepath.Join(dir, acctFoldersFile), acctJSON(state))
	}
	return a
}

// Drafts. The attachments of one that came from another machine are loaded
// when somebody opens it.
const (
	acctDraftsFile = "session-drafts.json"
)

var acctDraftID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$`)

func acctNodeStamp(file string) string {
	stat, err := os.Stat(file)
	if pcGone(err) {
		return ""
	} else if err != nil {
		panic(err)
	}
	inner := stat.Sys().(*syscall.Stat_t)
	ms := func(sec, nsec int64) string {
		return strconv.FormatFloat(float64(sec)*1000+float64(nsec)/1e6, 'f', -1, 64)
	}
	changed := plat.Changed(inner)
	at := stat.ModTime()
	return fmt.Sprintf("%d:%s:%s:%d", inner.Ino, ms(at.Unix(), int64(at.Nanosecond())), ms(int64(changed.Sec), int64(changed.Nsec)), stat.Size())
}

// Everything but when the entry itself changed, which a rename does.
func acctStable(stamp string) string {
	parts := strings.Split(stamp, ":")
	if len(parts) > 2 {
		parts = slices.Delete(parts, 2, 3)
	}
	return strings.Join(parts, ":")
}

func acctRows(draft acctJSONMap, field string) (out []acctJSONMap) {
	rows, _ := draft[field].([]any)
	for _, row := range rows {
		out = append(out, row.(acctJSONMap))
	}
	return out
}

func acctRowList(rows []acctJSONMap) []any {
	out := []any{}
	for _, row := range rows {
		out = append(out, row)
	}
	return out
}

func acctRowAt(rows []acctJSONMap, id any) acctJSONMap {
	for _, row := range rows {
		if row["id"] == id {
			return row
		}
	}
	return nil
}

func acctWhen(ok bool, rest ...bool) bool { return ok && !slices.Contains(rest, false) }

func acctSize(v any) bool {
	n, ok := acctNumber(v)
	return ok && n >= 0 && n == math.Trunc(n)
}

func acctShortText(v any, least, most int) bool {
	text, ok := v.(string)
	n := pcUnits(text)
	return ok && n >= least && n <= most
}

func acctAttachmentGood(row acctJSONMap) bool {
	id, _ := row["id"].(string)
	kind := row["kind"] == "data" || row["kind"] == "path" && acctShortText(row["path"], 1, 4096)
	return acctWhen(kind, acctDraftID.MatchString(id), acctShortText(row["filename"], 0, 1024), acctShortText(row["mimeType"], 0, 256), acctSize(row["size"]))
}

func acctNoteRowGood(row acctJSONMap) bool {
	id, _ := row["id"].(string)
	name, named := row["filename"]
	return acctWhen(acctDraftID.MatchString(id), row["reason"] == "too-large" || row["reason"] == "machine-bound", acctSize(row["size"]), !named || acctShortText(name, 0, 1024))
}

// The fields a draft shares with its synced form.
func acctDraftBody(d acctJSONMap) bool {
	target, aimed := d["targetFolderId"]
	lead, leads := d["lead"]
	_, created := acctNumber(d["createdAt"])
	_, updated := acctNumber(d["updatedAt"])
	mentions, listed := acctTexts(d["mentions"])
	return acctWhen(acctShortText(d["text"], 0, 200_000), listed, len(mentions) <= 500, !aimed || acctShortText(target, 1, 512), !leads || lead == true, created, updated,
		!slices.ContainsFunc(mentions, func(text string) bool { return pcUnits(text) > 4096 }))
}

func acctDraftGood(v any) bool {
	d, ok := v.(acctJSONMap)
	id, _ := d["id"].(string)
	if !ok || !acctDraftID.MatchString(id) || !acctShortText(d["directory"], 1, 4096) || !acctDraftBody(d) {
		return false
	}
	project, found := d["projectId"]
	if !found || project != nil && !acctShortText(project, 0, 512) {
		return false
	}
	lists := []struct {
		field string
		must  bool
		most  int
		good  func(acctJSONMap) bool
	}{{"attachments", true, 20, acctAttachmentGood}, {"detachedAttachments", false, 1 << 30, acctAttachmentGood}, {"attachmentNotes", false, 20, acctNoteRowGood}}
	for _, list := range lists {
		rows, is := d[list.field].([]any)
		if !is && (list.must || d[list.field] != nil) || len(rows) > list.most {
			return false
		}
		for _, row := range rows {
			if m, _ := row.(acctJSONMap); m == nil || !list.good(m) {
				return false
			}
		}
	}
	return true
}

func (r *acctRuntime) draftStore() (raw []byte, drafts []acctJSONMap) {
	if raw = acctOptional(filepath.Join(r.dir, acctDraftsFile)); raw == nil {
		return nil, nil
	}
	v, _ := acctParse(raw)
	rows, ok := acctOwn(v, "drafts")
	list, listed := rows.([]any)
	version, _ := acctOwn(v, "version")
	if !ok || !listed || version != float64(1) {
		acctMissing("Stored session drafts are malformed")
	}
	for _, row := range list {
		if !acctDraftGood(row) {
			acctMissing("Stored session drafts are malformed")
		}
		drafts = append(drafts, row.(acctJSONMap))
	}
	return raw, drafts
}

func (r *acctRuntime) saveDrafts(before []byte, drafts []acctJSONMap, gone string) bool {
	if len(drafts) > 200 {
		acctMissing("Session draft limit reached")
	}
	return r.swapFileOf(acctDraftsFile, before, acctJSONMap{"version": 1, "drafts": acctRowList(drafts)}, nil, gone)
}

func (r *acctRuntime) attachmentFile(draft, id any) string {
	return filepath.Join(r.dir, "session-drafts", draft.(string), id.(string))
}

// Takes a file away only when it is still the one that was meant.
func (r *acctRuntime) dropAttachment(draft, id string, confirm func(string) bool, before func() bool) bool {
	file := r.attachmentFile(draft, id)
	root := filepath.Join(r.dir, "session-drafts-recovery")
	if err := os.MkdirAll(root, 0700); err != nil {
		panic(err)
	}
	dir := filepath.Join(root, draft+"-"+string(strings.NewReplacer("-", "x", "_", "x").Replace(page64(pageRandom(6))))[:6])
	if err := os.Mkdir(dir, 0700); err != nil {
		panic(err)
	}
	defer os.Remove(dir)
	staged := filepath.Join(dir, id)
	if err := os.Rename(file, staged); err != nil {
		if pcGone(err) {
			return false
		}
		panic(err)
	}
	done := false
	defer func() {
		if !done {
			if err := acctLink(staged, file); err != nil {
				return
			}
		}
		os.Remove(staged)
	}()
	done = confirm(staged) && (before == nil || before())
	return done
}

// acctLink puts a file back unless another one took its name. Where the disk has no hard links it is renamed.
func acctLink(from, to string) error {
	err := os.Link(from, to)
	if err == nil || os.IsExist(err) {
		return err
	}
	if _, look := os.Lstat(to); !os.IsNotExist(look) {
		if look == nil {
			return os.ErrExist
		}
		return look
	}
	return os.Rename(from, to)
}

func (r *acctRuntime) recoverAttachments(drafts []acctJSONMap) {
	root := filepath.Join(r.dir, "session-drafts-recovery")
	dirs, err := os.ReadDir(root)
	if err != nil && !pcGone(err) {
		panic(err)
	}
	for _, dir := range dirs {
		name := dir.Name()
		draft := acctRowAt(drafts, name[:max(0, len(name)-7)])
		files, err := os.ReadDir(filepath.Join(root, name))
		acctStep(err)
		for _, file := range files {
			staged, id := filepath.Join(root, name, file.Name()), file.Name()
			held := acctRowAt(acctRows(draft, "attachments"), id)
			if draft != nil && (acctRowAt(acctRows(draft, "detachedAttachments"), id) != nil || held != nil && held["kind"] == "data" && held["pending"] != true) {
				to := r.attachmentFile(draft["id"], id)
				acctStep(os.MkdirAll(filepath.Dir(to), 0777))
				if err := acctLink(staged, to); err != nil && !os.IsExist(err) {
					panic(err)
				}
			}
			if err := os.Remove(staged); !pcGone(err) {
				acctStep(err)
			}
		}
		acctStep(os.Remove(filepath.Join(root, name)))
	}
}

func (r *acctRuntime) draftsForSync() []acctJSONMap {
	for range acctSwaps {
		raw, drafts := r.draftStore()
		r.recoverAttachments(drafts)
		next, changed := []acctJSONMap{}, false
		for _, draft := range drafts {
			attachments, touched := []acctJSONMap{}, false
			for _, row := range acctRows(draft, "attachments") {
				if row["kind"] == "data" && row["pending"] != true && pcString(row["stamp"]) == "" {
					if stamp := acctNodeStamp(r.attachmentFile(draft["id"], row["id"])); stamp != "" {
						row, touched = maps.Clone(row), true
						row["stamp"] = stamp
					}
				}
				attachments = append(attachments, row)
			}
			detached := acctRows(draft, "detachedAttachments")
			kept := []acctJSONMap{}
			for _, row := range detached {
				stamp := acctNodeStamp(r.attachmentFile(draft["id"], row["id"]))
				if stamp == "" || stamp == row["stamp"] && r.dropAttachment(draft["id"].(string), row["id"].(string), func(file string) bool {
					return acctStable(acctNodeStamp(file)) == acctStable(stamp)
				}, nil) {
					continue
				}
				kept = append(kept, row)
			}
			if touched || len(kept) != len(detached) {
				changed = true
				draft = maps.Clone(draft)
				draft["attachments"], draft["detachedAttachments"] = acctRowList(attachments), acctRowList(kept)
			}
			next = append(next, draft)
		}
		if !changed || r.saveDrafts(raw, next, "") {
			return next
		}
	}
	acctMissing("Session drafts are busy")
	return nil
}

func acctAbsoluteEither(file string) bool { return acctAbsolute(file) || strings.HasPrefix(file, "\\") }

func acctRelativeDirectory(file string) bool {
	return !acctAbsoluteEither(file) && !strings.Contains(file, "\x00") &&
		!slices.ContainsFunc(strings.FieldsFunc(file, func(c rune) bool { return c == '/' || c == '\\' }), func(part string) bool { return part == ".." || part == "." })
}

func acctRelative(root, directory string) string {
	rel, err := filepath.Rel(root, directory)
	if err != nil {
		return ".."
	}
	if rel == "." {
		return ""
	}
	return filepath.ToSlash(rel)
}

func acctLocalOnly(row acctJSONMap) bool {
	size, _ := row["size"].(float64)
	return row["kind"] == "path" || size > acctItemLimit
}

// path.win32.basename: both separators count.
func acctBaseName(file string) string {
	file = strings.TrimRight(file, `/\`)
	if len(file) > 1 && file[1] == ':' {
		file = file[2:]
	}
	return file[strings.LastIndexAny(file, `/\`)+1:]
}

func acctDraftItem(scope, root string, draft acctJSONMap) *syncItem {
	id := draft["id"].(string)
	var notes acctMap[acctJSONMap]
	for _, note := range acctRows(draft, "attachmentNotes") {
		notes.set(note["id"].(string), note)
	}
	hidden, _ := acctTexts(draft["suppressedAttachmentNotes"])
	portable := []any{}
	for _, row := range acctRows(draft, "attachments") {
		held := row["id"].(string)
		if acctLocalOnly(row) {
			if !slices.Contains(hidden, held) {
				note := acctJSONMap{"id": held, "reason": "machine-bound", "size": row["size"]}
				if row["kind"] != "path" {
					note["reason"], note["filename"] = "too-large", acctBaseName(row["filename"].(string))
				}
				notes.set(held, note)
			}
			continue
		}
		notes.drop(held)
		portable = append(portable, acctJSONMap{"id": held, "kind": row["kind"], "filename": acctBaseName(row["filename"].(string)), "mimeType": row["mimeType"], "size": row["size"], "key": acctKey(scope, id, "att", held)})
	}
	shown := []any{}
	for _, key := range notes.keys {
		if len(shown) < 20 {
			note := acctJSONMap{}
			for _, field := range []string{"id", "reason", "size", "filename"} {
				if v, found := notes.m[key][field]; found {
					note[field] = v
				}
			}
			shown = append(shown, note)
		}
	}
	mentions := []any{}
	held, _ := acctTexts(draft["mentions"])
	for _, mention := range held {
		if !acctAbsoluteEither(mention) {
			mentions = append(mentions, mention)
		}
	}
	out := acctJSONMap{"relativeDirectory": acctRelative(root, draft["directory"].(string)), "text": draft["text"], "mentions": mentions,
		"attachments": portable, "attachmentNotes": shown, "createdAt": draft["createdAt"], "updatedAt": draft["updatedAt"]}
	if target, _ := draft["targetFolderId"].(string); target != "" && !strings.HasPrefix(target, "archived:") {
		out["targetFolderId"] = target
	}
	if draft["lead"] == true {
		out["lead"] = true
	}
	return acctJSONItem(out)
}

func (r *acctRuntime) draftsKind() *acctAdapter {
	a := &acctAdapter{ns: "drafts", delay: 10 * time.Second, hashOnly: true, scopeOf: acctScopeFirst}
	type place struct{ scope, id, attachment string }
	parseKey := func(key string) *place {
		parts := acctExact(key)
		if len(parts) < 2 || !acctDraftID.MatchString(parts[1]) {
			return nil
		}
		if len(parts) == 2 {
			return &place{parts[0], parts[1], ""}
		}
		if len(parts) != 4 || parts[2] != "att" || !acctDraftID.MatchString(parts[3]) {
			return nil
		}
		return &place{parts[0], parts[1], parts[3]}
	}
	projectOf := func(draft acctJSONMap, mapped acctMap[acctCheckout]) (out string) {
		directory := draft["directory"].(string)
		for _, scope := range mapped.keys {
			at := mapped.m[scope]
			if project := draft["projectId"]; project != nil && project != "" && project != at.id || !acctAbsoluteEither(directory) || !acctRelativeDirectory(acctRelative(at.directory, directory)) {
				continue
			}
			if out == "" || len(at.directory) > len(mapped.m[out].directory) {
				out = scope
			}
		}
		return out
	}
	attachment := func(draft acctJSONMap, id string) *syncItem {
		file := r.attachmentFile(draft["id"], id)
		if row := acctRowAt(acctRows(draft, "attachments"), id); row != nil && row["kind"] == "data" && row["pending"] != true {
			return acctFileItem(acctMust(os.ReadFile(file)), nil)
		}
		if acctRowAt(acctRows(draft, "detachedAttachments"), id) == nil {
			return nil
		}
		raw := acctOptional(file)
		if raw == nil {
			return nil
		}
		return acctFileItem(raw, nil)
	}
	type viewed struct {
		item     *syncItem
		revision string
		stamps   acctMap[string]
	}
	view := func(draft acctJSONMap, scope, root string) (out viewed) {
		for _, row := range acctRows(draft, "attachments") {
			if row["kind"] == "data" && row["pending"] != true && !acctLocalOnly(row) {
				out.stamps.set(row["id"].(string), acctNodeStamp(r.attachmentFile(draft["id"], row["id"])))
			}
		}
		out.item = acctDraftItem(scope, root, draft)
		pairs := [][]string{}
		for _, id := range out.stamps.keys {
			pairs = append(pairs, []string{id, out.stamps.m[id]})
		}
		out.revision = acctRevision(acctJSON([]any{*acctItemRevision(out.item), pairs}))
		return out
	}
	a.list = func() acctListing {
		mapped := r.checkouts("drafts")
		out := acctListing{scopes: map[string]bool{}}
		for _, scope := range mapped.keys {
			out.scopes[scope] = true
		}
		for _, draft := range r.draftsForSync() {
			scope := projectOf(draft, mapped)
			if scope == "" {
				if project, _ := draft["projectId"].(string); project != "" {
					identity := r.identityOf(project)
					if _, found := out.scopes[identity]; found {
						out.scopes[identity] = false
					}
				}
				continue
			}
			seen := view(draft, scope, mapped.m[scope].directory)
			id := draft["id"].(string)
			out.items = append(out.items, acctLocal{acctKey(scope, id), scope, seen.revision})
			for _, row := range acctRows(draft, "attachments") {
				if row["kind"] != "data" || row["pending"] == true {
					continue
				}
				held := row["id"].(string)
				stamp, found := seen.stamps.m[held]
				if !found {
					stamp = acctNodeStamp(r.attachmentFile(id, held))
				}
				if stamp == "" {
					out.scopes[scope] = false
					continue
				}
				out.items = append(out.items, acctLocal{acctKey(scope, id, "att", held), scope, stamp})
			}
			for _, row := range acctRows(draft, "detachedAttachments") {
				held := row["id"].(string)
				if stamp := acctNodeStamp(r.attachmentFile(id, held)); stamp != "" {
					out.items = append(out.items, acctLocal{acctKey(scope, id, "att", held), scope, stamp})
				}
			}
		}
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		if at := parseKey(key); at != nil {
			mapped := r.checkouts("drafts")
			_, drafts := r.draftStore()
			if draft := acctRowAt(drafts, at.id); draft != nil && mapped.has(at.scope) {
				if at.attachment == "" {
					seen := view(draft, at.scope, mapped.m[at.scope].directory)
					return seen.item, seen.revision
				}
				if item := attachment(draft, at.attachment); item != nil {
					return item, *acctItemRevision(item)
				}
			}
		}
		acctMissing("Draft item no longer exists")
		return nil, ""
	}
	// The draft as it has to be stored, or why it cannot be.
	manifest := func(op acctOp, at place, project acctCheckout, current acctJSONMap, seen *viewed) (out acctJSONMap, result, reason string) {
		v, ok := acctParse(op.item.Body)
		m, _ := v.(acctJSONMap)
		relative, text := m["relativeDirectory"].(string)
		attached, listed := m["attachments"].([]any)
		notes, noted := m["attachmentNotes"].([]any)
		if !ok || !text || !listed || !noted || len(attached) > 20 || len(notes) > 20 || !acctRelativeDirectory(relative) || pcUnits(relative) > 4096 || !acctDraftBody(m) {
			return nil, "rejected", "invalid draft item"
		}
		ids := map[string]bool{}
		keyed := true
		for _, row := range attached {
			entry, _ := row.(acctJSONMap)
			size, _ := entry["size"].(float64)
			if entry == nil || entry["kind"] != "data" || !acctAttachmentGood(entry) || size > acctItemLimit {
				return nil, "rejected", "invalid draft item"
			}
			id := entry["id"].(string)
			keyed = keyed && entry["key"] == acctKey(at.scope, at.id, "att", id) && !ids[id]
			ids[id] = true
		}
		for _, row := range notes {
			if note, _ := row.(acctJSONMap); note == nil || !acctNoteRowGood(note) {
				return nil, "rejected", "invalid draft item"
			}
		}
		if !keyed {
			return nil, "rejected", "invalid draft attachment keys"
		}
		local := slices.DeleteFunc(acctRows(current, "attachments"), func(row acctJSONMap) bool { return !acctLocalOnly(row) })
		if len(local)+len(attached) > 20 || slices.ContainsFunc(local, func(row acctJSONMap) bool { return ids[row["id"].(string)] }) {
			return nil, "deferred", "draft has local-only attachments"
		}
		out = acctJSONMap{"id": at.id, "projectId": project.id, "directory": filepath.Join(project.directory, relative)}
		for _, key := range []string{"targetFolderId", "lead", "text", "mentions", "attachmentNotes", "createdAt", "updatedAt"} {
			if v, found := m[key]; found {
				out[key] = v
			}
		}
		rows := []acctJSONMap{}
		for _, v := range attached {
			entry := maps.Clone(v.(acctJSONMap))
			delete(entry, "key")
			old := acctRowAt(acctRows(current, "attachments"), entry["id"])
			gone := acctRowAt(acctRows(current, "detachedAttachments"), entry["id"])
			if old != nil && old["kind"] != "data" {
				old = nil
			}
			switch {
			case gone != nil && acctNodeStamp(r.attachmentFile(at.id, entry["id"])) != "":
			case old == nil || old["pending"] == true:
				entry["pending"] = true
			}
			if from := old; from != nil || gone != nil {
				if from == nil {
					from = gone
				}
				if stamp, found := from["stamp"]; found {
					entry["stamp"] = stamp
				}
			}
			rows = append(rows, entry)
		}
		out["attachments"] = acctRowList(rows)
		if item := acctDraftItem(at.scope, project.directory, out); op.item.ContentType != acctJSONType || len(op.item.Meta) > 0 || !bytes.Equal(item.Body, op.item.Body) {
			return nil, "rejected", "noncanonical draft item"
		}
		mentions, _ := acctTexts(out["mentions"])
		held, _ := acctTexts(current["mentions"])
		for _, mention := range held {
			if acctAbsoluteEither(mention) {
				mentions = append(mentions, mention)
			}
		}
		if len(mentions) > 500 {
			return nil, "deferred", "draft has local-only mentions"
		}
		detached := slices.Clone(acctRows(current, "detachedAttachments"))
		for _, row := range acctRows(current, "attachments") {
			if row["kind"] == "data" && row["pending"] != true && !acctLocalOnly(row) {
				entry := acctJSONMap{}
				for _, key := range []string{"kind", "id", "filename", "mimeType", "size", "stamp"} {
					if v, found := row[key]; found {
						entry[key] = v
					}
				}
				if entry["stamp"] == nil && seen != nil && seen.stamps.has(row["id"].(string)) {
					entry["stamp"] = seen.stamps.m[row["id"].(string)]
				}
				detached = append(detached, entry)
			}
		}
		detached = slices.DeleteFunc(detached, func(row acctJSONMap) bool { return ids[row["id"].(string)] })
		hidden := []any{}
		for _, row := range local {
			hidden = append(hidden, row["id"])
		}
		out["attachments"] = acctRowList(append(rows, local...))
		out["detachedAttachments"] = acctRowList(detached)
		out["suppressedAttachmentNotes"] = hidden
		out["mentions"] = acctAnyList(mentions)
		return out, "", ""
	}
	save := func(raw []byte, drafts []acctJSONMap, id string, draft acctJSONMap) bool {
		next := slices.DeleteFunc(slices.Clone(drafts), func(row acctJSONMap) bool { return row["id"] == id })
		if draft != nil {
			if !acctDraftGood(draft) {
				acctMissing("invalid draft")
			}
			next = append(next, draft)
		}
		gone := id
		if draft != nil {
			gone = ""
		}
		return r.saveDrafts(raw, next, gone)
	}
	one := func(op acctOp) acctResult {
		at := parseKey(op.key)
		if at == nil || at.scope != op.scope {
			return acctResultOf(op.key, "rejected", "invalid draft key")
		}
		for range acctSwaps {
			raw, drafts := r.draftStore()
			current := acctRowAt(drafts, at.id)
			mapped := r.checkouts("drafts")
			if !mapped.has(at.scope) {
				return acctResultOf(op.key, "deferred", "project unavailable")
			}
			project := mapped.m[at.scope]
			if current != nil && projectOf(current, mapped) != at.scope {
				return acctResultOf(op.key, "deferred", "draft id already used in another scope")
			}
			var seen *viewed
			var body *syncItem
			var revision *string
			if current != nil && at.attachment == "" {
				held := view(current, at.scope, project.directory)
				seen, revision = &held, &held.revision
			} else if current != nil {
				body = attachment(current, at.attachment)
				revision = acctItemRevision(body)
			}
			if !acctSame(revision, op.expected) {
				return acctResultOf(op.key, "changed", "")
			}
			told := func() acctResult {
				r.emit("openchamber:session-drafts-changed", acctJSONMap{"updatedAt": float64(int64(acctNow()))})
				return acctApplied(op.key, acctItemRevision(op.item))
			}
			if at.attachment == "" {
				if op.item == nil {
					if slices.ContainsFunc(acctRows(current, "attachments"), acctLocalOnly) {
						return acctResultOf(op.key, "deferred", "draft has local-only attachments")
					}
					if !save(raw, drafts, at.id, nil) {
						continue
					}
					return told()
				}
				next, result, reason := manifest(op, *at, project, current, seen)
				if next == nil {
					return acctResultOf(op.key, result, reason)
				}
				held := view(next, at.scope, project.directory)
				if !save(raw, drafts, at.id, next) {
					continue
				}
				told()
				return acctApplied(op.key, &held.revision)
			}
			row := acctRowAt(acctRows(current, "attachments"), at.attachment)
			detached := acctRowAt(acctRows(current, "detachedAttachments"), at.attachment) != nil
			declared := row
			if declared == nil && detached {
				declared = acctRowAt(acctRows(current, "detachedAttachments"), at.attachment)
			}
			if declared == nil {
				return acctResultOf(op.key, "deferred", "draft attachment not declared")
			}
			if acctLocalOnly(declared) {
				return acctResultOf(op.key, "deferred", "attachment is local to this machine")
			}
			if op.item == nil {
				if !detached && slices.ContainsFunc(acctRows(current, "attachments"), acctLocalOnly) {
					return acctResultOf(op.key, "deferred", "draft has local-only attachments")
				}
				next := maps.Clone(current)
				if _, found := next["detachedAttachments"]; found {
					next["detachedAttachments"] = acctRowList(slices.DeleteFunc(acctRows(current, "detachedAttachments"), func(row acctJSONMap) bool { return row["id"] == at.attachment }))
				}
				if !detached {
					rows := acctRows(current, "attachments")
					for i, row := range rows {
						if row["kind"] == "data" && row["id"] == at.attachment {
							row = maps.Clone(row)
							row["pending"] = true
							delete(row, "stamp")
							rows[i] = row
						}
					}
					next["attachments"] = acctRowList(rows)
				}
				busy := false
				if !r.dropAttachment(at.id, at.attachment, func(file string) bool {
					raw := acctOptional(file)
					return raw != nil && op.expected != nil && acctRevision(raw) == *op.expected
				}, func() bool { busy = !save(raw, drafts, at.id, next); return !busy }) {
					if busy {
						continue
					}
					return acctResultOf(op.key, "changed", "")
				}
				return told()
			}
			size, _ := declared["size"].(float64)
			switch {
			case detached:
				return acctResultOf(op.key, "deferred", "draft attachment not declared")
			case body == nil && r.opening[at.id] == 0:
				return acctResultOf(op.key, "deferred", "lazy")
			case op.item.ContentType != syncFileType || len(op.item.Body) > acctItemLimit || len(op.item.Meta) > 0:
				return acctResultOf(op.key, "rejected", "invalid draft attachment body")
			case float64(len(op.item.Body)) != size:
				return acctResultOf(op.key, "deferred", "draft attachment size has changed")
			}
			file := r.attachmentFile(at.id, at.attachment)
			acctStep(os.MkdirAll(filepath.Dir(file), 0777))
			temp := fmt.Sprintf("%s.tmp-%d-%s", file, os.Getpid(), pcRandom())
			if err := os.WriteFile(temp, op.item.Body, 0600); err != nil {
				os.Remove(temp)
				panic(err)
			}
			acctStep(os.Rename(temp, file))
			next := maps.Clone(current)
			rows := acctRows(current, "attachments")
			for i, held := range rows {
				if held["id"] == at.attachment {
					held = maps.Clone(held)
					delete(held, "pending")
					held["stamp"] = acctNodeStamp(file)
					rows[i] = held
				}
			}
			next["attachments"] = acctRowList(rows)
			if save(raw, drafts, at.id, next) {
				return told()
			}
		}
		acctMissing("Session drafts are busy")
		return acctResult{}
	}
	a.apply = func(ops []acctOp) (out []acctResult) {
		rank := func(op acctOp) int {
			at := parseKey(op.key)
			file := at != nil && at.attachment != ""
			switch {
			case file && op.item == nil:
				return 1
			case file:
				return 3
			case op.item != nil:
				return 0
			}
			return 2
		}
		sorted := slices.Clone(ops)
		sort.SliceStable(sorted, func(i, j int) bool { return rank(sorted[i]) < rank(sorted[j]) })
		for _, op := range sorted {
			out = append(out, one(op))
		}
		return out
	}
	a.print = func() string {
		return acctStamps(filepath.Join(r.dir, acctDraftsFile), filepath.Join(r.dir, "project-identities.json"))
	}
	a.snapshot = func(dir string) {
		_, drafts := r.draftStore()
		acctDurable(filepath.Join(dir, acctDraftsFile), acctJSON(acctJSONMap{"version": 1, "drafts": acctRowList(drafts)}))
		from := filepath.Join(r.dir, "session-drafts")
		if _, err := os.Stat(from); err == nil {
			acctStep(os.CopyFS(filepath.Join(dir, "session-drafts"), os.DirFS(from)))
		}
	}
	return a
}

func (r *acctRuntime) identityOf(project string) string {
	v, _ := acctParse(acctOptional(filepath.Join(r.dir, "project-identities.json")))
	projects, _ := acctOwn(v, "projects")
	row, _ := acctOwn(projects, project)
	identity, _ := acctOwn(row, "identity")
	if id, _ := acctOwn(identity, "id"); id != nil {
		return id.(string)
	}
	return project
}

// Loads what a draft from another machine still waits for. False when nothing was waiting.
func (r *acctRuntime) openDraft(id, attachment string) bool {
	_, drafts := r.draftStore()
	held := acctRowAt(acctRows(acctRowAt(drafts, id), "attachments"), attachment)
	if r.sync.sched == nil || held == nil || held["pending"] != true {
		return false
	}
	if r.opening == nil {
		r.opening = map[string]int{}
	}
	r.opening[id]++
	defer func() {
		if r.opening[id]--; r.opening[id] <= 0 {
			delete(r.opening, id)
		}
	}()
	r.syncChanged("drafts", false)
	r.sync.engine.syncSpace("drafts", false)
	return true
}
