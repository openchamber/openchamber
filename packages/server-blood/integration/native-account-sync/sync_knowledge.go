package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"ocplace/plat"
)

// Blood resolves membership, storage identity and memory policy. Never derive
// a storage directory from a remote item, even during journal replay.
type knowledgePin struct {
	Project, Scope string
	Memory         bool
}

var knowledgeGit = regexp.MustCompile(`^git_[a-f0-9]{32}$`)
var knowledgeID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$`)
var knowledgeFile = regexp.MustCompile(`^[a-zA-Z0-9._-]+\.md$`)

func knowledgeAvailable(p *syncAccount, name string) bool {
	switch name {
	case "memory", "notes", "todos", "plans", "folders", "drafts", "tasks":
	default:
		return true
	}
	var pin knowledgePin
	if json.Unmarshal([]byte(p.t.knowledge), &pin) != nil || !filepath.IsAbs(p.root) ||
		pin.Project != "path_"+base64.RawURLEncoding.EncodeToString([]byte(p.root)) {
		return false
	}
	if name == "memory" {
		return pin.Memory
	}
	return knowledgeGit.MatchString(pin.Scope)
}

// Reject unsupported wire shapes before any push or pending journal write.
func knowledgeSyncValid(p *syncAccount, name, key string, item *syncItem) bool {
	switch name {
	case "memory", "notes", "todos", "plans", "folders", "drafts":
	default:
		return true
	}
	k := &knowledgeStore{p: p, kind: name}
	if !knowledgeAvailable(p, name) || json.Unmarshal([]byte(p.t.knowledge), &k.pin) != nil {
		return false
	}
	k.prefix = k.pin.Scope + "/"
	if name == "memory" {
		k.prefix = "global/"
	}
	if !strings.HasPrefix(key, k.prefix) || !knowledgeID.MatchString(strings.TrimPrefix(key, k.prefix)) {
		return false
	}
	if item == nil {
		return true
	}
	m, err := k.decode(item)
	return err == nil && k.valid(key, m)
}

func init() {
	for _, name := range []string{"memory", "notes", "todos", "plans", "folders", "drafts"} {
		syncRegister(name, syncAdapter{
			List: func(ctx context.Context, p *syncAccount) (syncListing, []string, error) {
				k, err := knowledgeOpen(ctx, p, name, false)
				if err != nil {
					return nil, nil, err
				}
				defer k.close()
				return k.items, nil, k.current()
			},
			Apply: func(ctx context.Context, p *syncAccount, before, after syncListing) error {
				if before == nil || after == nil {
					return accountUnavailable
				}
				k, err := knowledgeOpen(ctx, p, name, true)
				if err != nil {
					return err
				}
				defer k.close()
				return k.apply(before, after)
			},
		})
	}
}

type knowledgeStore struct {
	ctx                       context.Context
	p                         *syncAccount
	pin                       knowledgePin
	kind, field, file, prefix string
	dir, plans                *os.File
	opened                    []*os.File
	raw                       []byte
	doc                       syncMap
	items                     syncListing
	keys                      []string
	keep                      []any
	reserved                  map[string]bool
}

func (k *knowledgeStore) close() {
	for _, dir := range k.opened {
		dir.Close()
	}
}

func (k *knowledgeStore) current() error {
	if k.ctx.Err() != nil || !k.p.t.current() || !knowledgeAvailable(k.p, k.kind) {
		return accountUnavailable
	}
	parent := k.p.t.profile
	for _, dir := range k.opened {
		check, err := syncOpenAt(parent, dir.Name(), syscall.O_DIRECTORY)
		if err != nil {
			return accountUnavailable
		}
		a, e := check.Stat()
		check.Close()
		b, f := dir.Stat()
		if e != nil || f != nil || !os.SameFile(a, b) || !syncPrivate(dir, os.ModeDir|0700) {
			return accountUnavailable
		}
		parent = dir
	}
	return nil
}

func (k *knowledgeStore) subdir(parent *os.File, name string, create bool) (*os.File, error) {
	if parent == nil {
		return nil, nil
	}
	if create {
		if err := k.current(); err != nil {
			return nil, err
		}
		if err := plat.Mkdirat(int(parent.Fd()), name, 0700); err == nil {
			if err = parent.Sync(); err != nil {
				return nil, err
			}
		} else if !errors.Is(err, syscall.EEXIST) {
			return nil, err
		}
	}
	dir, err := syncOpenAt(parent, name, syscall.O_DIRECTORY)
	if !create && errors.Is(err, syscall.ENOENT) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	k.opened = append(k.opened, dir)
	return dir, k.current()
}

// Reject duplicate fields rather than guessing which value another runtime
// would see. Preserve numbers in unrelated context and other checkout records.
func knowledgeObject(raw []byte) (syncMap, error) {
	if !utf8.Valid(raw) || !json.Valid(raw) {
		return nil, accountUnavailable
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	var read func(int) (any, error)
	read = func(depth int) (any, error) {
		if depth > 64 {
			return nil, accountUnavailable
		}
		t, err := d.Token()
		if err != nil {
			return nil, err
		}
		switch t {
		case json.Delim('{'):
			m := syncMap{}
			for d.More() {
				key, err := d.Token()
				s, ok := key.(string)
				if _, exists := m[s]; exists || !ok || err != nil {
					return nil, accountUnavailable
				}
				if m[s], err = read(depth + 1); err != nil {
					return nil, err
				}
			}
			_, err := d.Token()
			return m, err
		case json.Delim('['):
			a := []any{}
			for d.More() {
				v, err := read(depth + 1)
				if err != nil {
					return nil, err
				}
				a = append(a, v)
			}
			_, err := d.Token()
			return a, err
		}
		return t, nil
	}
	value, err := read(0)
	m, ok := value.(syncMap)
	if err != nil || !ok {
		return nil, accountUnavailable
	}
	return m, nil
}

func knowledgeOpen(ctx context.Context, p *syncAccount, name string, create bool) (*knowledgeStore, error) {
	k := &knowledgeStore{ctx: ctx, p: p, kind: name, field: name, dir: p.t.profile, items: syncListing{}, reserved: map[string]bool{}}
	ok := false
	defer func() {
		if !ok {
			k.close()
		}
	}()
	if k.current() != nil || json.Unmarshal([]byte(p.t.knowledge), &k.pin) != nil {
		return nil, accountUnavailable
	}
	k.prefix = k.pin.Scope + "/"
	version := "1"
	switch name {
	case "memory":
		k.field, k.file, k.prefix = "entries", "memory.json", "global/"
	case "folders", "drafts":
		k.file = "session-drafts.json"
		if name == "folders" {
			k.file = "sessions-directories.json"
		}
		if err := k.checkout(); err != nil {
			return nil, err
		}
	default:
		version, k.file = "2", "context.json"
		projects, err := k.subdir(k.dir, "projects", create)
		if err != nil {
			return nil, err
		}
		k.dir, err = k.subdir(projects, k.pin.Scope, create)
		if err != nil {
			return nil, err
		}
		if name == "plans" {
			k.plans, err = k.subdir(k.dir, "plans", create)
			if err != nil {
				return nil, err
			}
		}
	}
	var err error
	if k.dir != nil {
		k.raw, err = syncRead(k.dir, k.file)
		if err != nil || len(k.raw) > 16<<20 {
			return nil, accountUnavailable
		}
	}
	if k.raw != nil {
		k.doc, err = knowledgeObject(k.raw)
		if err != nil || k.doc["version"] != json.Number(version) {
			return nil, accountUnavailable
		}
	} else {
		k.doc = syncMap{"version": json.Number(version), k.field: []any{}}
		if version == "2" {
			k.doc = syncMap{"version": 2, "notes": []any{}, "todos": []any{}, "plans": []any{}, "planSessions": syncMap{}}
		}
		if name == "folders" {
			k.doc = syncMap{"version": 1, "foldersMap": syncMap{}, "collapsedFolderIds": []any{}, "updatedAt": 0}
		}
	}
	if err = k.list(); err != nil {
		return nil, err
	}
	ok = true
	return k, nil
}

// Respect the checkout mapping used by the existing folder and draft stores.
func (k *knowledgeStore) checkout() error {
	file := k.kind + "-checkouts.json"
	raw, err := syncRead(k.p.t.dir, file)
	if err != nil {
		return err
	}
	m := syncMap{}
	if raw != nil {
		m, err = knowledgeObject(raw)
		if err != nil {
			return err
		}
	}
	if id, exists := m[k.pin.Scope]; exists {
		if id != k.pin.Project {
			return accountUnavailable
		}
		return nil
	}
	for _, id := range m {
		if id == k.pin.Project {
			return accountUnavailable
		}
	}
	m[k.pin.Scope] = k.pin.Project
	if err = k.current(); err != nil {
		return err
	}
	if err = syncWrite(k.p.t.dir, file, raw, syncJSON(m)); err != nil {
		return err
	}
	return k.current()
}

func knowledgeText(v any, limit int) bool {
	s, ok := v.(string)
	if !ok || s == "" || strings.TrimSpace(s) != s || strings.ContainsRune(s, 0) {
		return false
	}
	for _, r := range s {
		limit--
		if r > 65535 {
			limit--
		}
	}
	return limit >= 0
}

func knowledgeStamp(v any) bool {
	n, ok := v.(json.Number)
	i, err := n.Int64()
	return ok && err == nil && i >= 0 && i <= 9007199254740991
}

func knowledgeFields(m syncMap, allowed string) bool {
	for key := range m {
		if key == "" || strings.Contains(key, " ") || !strings.Contains(" "+allowed+" ", " "+key+" ") {
			return false
		}
	}
	return true
}

func knowledgeEmpty(v any) bool {
	a, ok := v.([]any)
	return ok && len(a) == 0
}

func (k *knowledgeStore) valid(key string, m syncMap) bool {
	id := strings.TrimPrefix(key, k.prefix)
	if !strings.HasPrefix(key, k.prefix) || !knowledgeID.MatchString(id) {
		return false
	}
	if k.kind == "folders" && id == "order" {
		ids, ok := m["ids"].([]any)
		if !ok || len(m) != 1 {
			return false
		}
		seen := map[string]bool{}
		for _, v := range ids {
			s, _ := v.(string)
			if seen[s] || !knowledgeID.MatchString(s) {
				return false
			}
			seen[s] = true
		}
		return true
	}
	if !knowledgeStamp(m["createdAt"]) || (k.kind != "drafts" && m["id"] != id) {
		return false
	}
	for _, key := range []string{"sessionId", "planId", "targetFolderId"} {
		if v, exists := m[key]; exists {
			s, _ := v.(string)
			if !knowledgeID.MatchString(s) {
				return false
			}
		}
	}
	_, pinned := m["pinned"].(bool)
	switch k.kind {
	case "memory":
		return knowledgeFields(m, "id createdAt updatedAt title body type sessionId") && knowledgeStamp(m["updatedAt"]) &&
			knowledgeText(m["title"], 60) && knowledgeText(m["body"], 2000) && (m["type"] == "fact" || m["type"] == "preference" || m["type"] == "reference")
	case "notes":
		if v, exists := m["origin"]; exists {
			o, ok := v.(syncMap)
			if !ok || !knowledgeFields(o, "sessionId messageId") || !knowledgeText(o["sessionId"], 512) {
				return false
			}
			if x, exists := o["messageId"]; exists && !knowledgeText(x, 512) {
				return false
			}
		}
		return pinned && knowledgeFields(m, "id createdAt updatedAt body source pinned origin planId") && knowledgeStamp(m["updatedAt"]) &&
			knowledgeText(m["body"], 3000) && (m["source"] == "manual" || m["source"] == "selection" || m["source"] == "agent")
	case "todos":
		_, ok := m["completed"].(bool)
		if v, exists := m["dependsOn"]; exists {
			deps, ok := v.([]any)
			if !ok || len(deps) == 0 {
				return false
			}
			seen := map[string]bool{id: true}
			for _, d := range deps {
				s, _ := d.(string)
				if !knowledgeID.MatchString(s) || seen[s] {
					return false
				}
				seen[s] = true
			}
		}
		return ok && knowledgeFields(m, "id createdAt text completed planId dependsOn") && knowledgeText(m["text"], 1000)
	case "plans":
		file, _ := m["file"].(string)
		stamp, has := m["updatedAt"]
		return pinned && knowledgeFields(m, "id createdAt updatedAt file title pinned") && (!has || knowledgeStamp(stamp)) &&
			knowledgeText(m["title"], 160) && len(file) <= 240 && knowledgeFile.MatchString(file)
	case "drafts":
		text, ok := m["text"].(string)
		lead, has := m["lead"]
		return ok && len(text) <= 200000 && !strings.Contains(id, ":") && (!has || lead == true) &&
			knowledgeFields(m, "relativeDirectory createdAt updatedAt text attachments attachmentNotes mentions targetFolderId lead") &&
			knowledgeStamp(m["updatedAt"]) && m["relativeDirectory"] == "" && knowledgeEmpty(m["attachments"]) &&
			knowledgeEmpty(m["attachmentNotes"]) && knowledgeEmpty(m["mentions"])
	case "folders":
		sources, ok := m["sessionSources"].(syncMap)
		return ok && len(sources) == 0 && len(m) == 7 && knowledgeFields(m, "id name createdAt sessionIds sessionSources mergedFolderIds parentId") &&
			knowledgeText(m["name"], 10000) && m["parentId"] == nil && knowledgeEmpty(m["sessionIds"]) && knowledgeEmpty(m["mergedFolderIds"])
	}
	return false
}

func knowledgeRows(m syncMap, field string) ([]any, error) {
	v, exists := m[field]
	if !exists {
		return []any{}, nil
	}
	rows, ok := v.([]any)
	if !ok {
		return nil, accountUnavailable
	}
	return rows, nil
}

func knowledgeMap(m syncMap, field string) (syncMap, error) {
	if v, exists := m[field]; exists {
		result, ok := v.(syncMap)
		if !ok {
			return nil, accountUnavailable
		}
		return result, nil
	}
	value := syncMap{}
	m[field] = value
	return value, nil
}

func (k *knowledgeStore) list() error {
	var rows []any
	var err error
	if k.kind == "folders" {
		scopes, ok := k.doc["foldersMap"].(syncMap)
		if !ok {
			return accountUnavailable
		}
		for root := range scopes {
			entries, e := knowledgeRows(scopes, root)
			if e != nil {
				return e
			}
			if root == k.p.root {
				rows = entries
				continue
			}
			for _, entry := range entries {
				m, _ := entry.(syncMap)
				id, _ := m["id"].(string)
				if id == "" {
					return accountUnavailable
				}
				k.reserved[id] = true
			}
		}
	} else {
		if _, ok := k.doc[k.field]; !ok {
			return accountUnavailable
		}
		rows, err = knowledgeRows(k.doc, k.field)
		if err != nil {
			return err
		}
	}
	size := 0
	files := map[string]bool{}
	ids := []any{}
	for _, row := range rows {
		m, ok := row.(syncMap)
		id, _ := m["id"].(string)
		key := k.prefix + id
		if !ok || id == "" || k.reserved[id] || k.items[key] != nil {
			return accountUnavailable
		}
		for _, field := range []string{"createdAt", "updatedAt"} {
			if stamp, ok := m[field].(json.Number); ok {
				m[field] = json.Number(strings.TrimSuffix(stamp.String(), ".0"))
			}
		}
		item := &syncItem{ContentType: "application/json", Meta: syncMap{}}
		switch k.kind {
		case "drafts":
			if m["directory"] != k.p.root || (m["projectId"] != nil && m["projectId"] != k.pin.Project) || len(k.pin.Project) > 512 {
				return accountUnavailable
			}
			for _, field := range []string{"detachedAttachments", "suppressedAttachmentNotes"} {
				if v, has := m[field]; has && !knowledgeEmpty(v) {
					return accountUnavailable
				}
				delete(m, field)
			}
			delete(m, "directory")
			delete(m, "projectId")
			delete(m, "id")
			m["relativeDirectory"] = ""
			if _, ok := m["attachmentNotes"]; !ok {
				m["attachmentNotes"] = []any{}
			}
		case "folders":
			if id == "order" {
				return accountUnavailable
			}
			ids = append(ids, id)
			if _, ok := m["mergedFolderIds"]; !ok {
				m["mergedFolderIds"] = []any{}
			}
			if _, ok := m["sessionSources"]; !ok {
				m["sessionSources"] = syncMap{}
			}
			if _, ok := m["parentId"]; !ok {
				m["parentId"] = nil
			}
			deleted, err := knowledgeMap(k.doc, "deletedFolderIds")
			if err != nil || deleted[id] != nil {
				return accountUnavailable
			}
		case "memory":
			delete(m, "flagged")
		case "plans":
			if m["shared"] == true {
				k.reserved[id] = true
				k.keep = append(k.keep, m)
				continue
			}
			if m["shared"] == false {
				delete(m, "shared")
			}
			if !k.valid(key, m) || k.plans == nil {
				return accountUnavailable
			}
			file := m["file"].(string)
			if files[file] {
				return accountUnavailable
			}
			files[file] = true
			item.ContentType, item.Meta = syncFileType, m
			item.Body, err = syncRead(k.plans, file)
			if err != nil || item.Body == nil || len(item.Body) > 800000 || !utf8.Valid(item.Body) {
				return accountUnavailable
			}
		}
		if !k.valid(key, m) {
			return accountUnavailable
		}
		if item.ContentType == "application/json" {
			item.Body = syncJSON(m)
		}
		size += len(item.Body)
		if size > 8<<20 {
			return accountUnavailable
		}
		k.keys = append(k.keys, key)
		k.items[key] = item
	}
	if k.kind == "folders" {
		order, err := knowledgeMap(k.doc, "folderOrder")
		if err != nil {
			return err
		}
		if _, ok := order[k.p.root]; ok {
			ids, err = knowledgeRows(order, k.p.root)
			if err != nil {
				return err
			}
		} else if len(ids) == 0 {
			return nil
		}
		value := syncMap{"ids": ids}
		key := k.prefix + "order"
		if !k.valid(key, value) {
			return accountUnavailable
		}
		k.items[key] = &syncItem{syncJSON(value), "application/json", syncMap{}}
	}
	return k.limit(len(rows))
}

func (k *knowledgeStore) limit(n int) error {
	max := map[string]int{"drafts": 200, "memory": 60, "notes": 200, "todos": 500, "plans": 500, "folders": 10000}
	if n > max[k.kind] {
		return accountUnavailable
	}
	return nil
}

func (k *knowledgeStore) decode(item *syncItem) (syncMap, error) {
	if k.kind == "plans" {
		if item.ContentType != syncFileType || len(item.Body) == 0 || len(item.Body) > 800000 || !utf8.Valid(item.Body) {
			return nil, accountUnavailable
		}
		return knowledgeObject(syncJSON(item.Meta))
	}
	if len(item.Meta) != 0 || item.ContentType != "application/json" {
		return nil, accountUnavailable
	}
	m, err := knowledgeObject(item.Body)
	if err != nil || !bytes.Equal(syncJSON(m), item.Body) {
		return nil, accountUnavailable
	}
	if k.kind == "drafts" {
		if len(k.pin.Project) > 512 || len(k.p.root) > 4096 {
			return nil, accountUnavailable
		}
	}
	return m, nil
}

// Compare the entire namespace inside the same writer as HTTP. A replay may
// already have replaced individual markdown files, or the whole document.
func (k *knowledgeStore) apply(before, after syncListing) error {
	keys := append([]string{}, k.keys...)
	added := []string{}
	for key, item := range after {
		if item != nil && k.items[key] == nil && !(k.kind == "folders" && key == k.prefix+"order") {
			added = append(added, key)
		}
	}
	sort.Strings(added)
	keys = append(keys, added...)
	rows := append([]any{}, k.keep...)
	for key, item := range before {
		// In particular, do not replay a delete against another project's
		// plan file when the authorized checkout changed after a crash.
		if !strings.HasPrefix(key, k.prefix) || !knowledgeID.MatchString(strings.TrimPrefix(key, k.prefix)) {
			return accountUnavailable
		}
		if item != nil && k.items[key] == nil && after[key] != nil {
			return syncChanged
		}
	}
	for key, current := range k.items {
		if !bytes.Equal(syncJSON(current), syncJSON(before[key])) && !bytes.Equal(syncJSON(current), syncJSON(after[key])) {
			if k.kind != "plans" || before[key] == nil || after[key] == nil ||
				!bytes.Equal(current.Body, after[key].Body) || !bytes.Equal(syncJSON(current.Meta), syncJSON(before[key].Meta)) {
				return syncChanged
			}
		}
	}
	values := map[string]syncMap{}
	for key, item := range after {
		if !knowledgeSyncValid(k.p, k.kind, key, item) {
			return accountUnavailable
		}
		if item == nil {
			continue
		}
		m, err := k.decode(item)
		if err != nil || !k.valid(key, m) || k.reserved[strings.TrimPrefix(key, k.prefix)] {
			return accountUnavailable
		}
		values[key] = m
	}
	for _, key := range keys {
		m := values[key]
		if m == nil {
			continue
		}
		if k.kind == "drafts" {
			delete(m, "relativeDirectory")
			m["directory"], m["projectId"], m["id"] = k.p.root, k.pin.Project, strings.TrimPrefix(key, k.prefix)
		}
		rows = append(rows, m)
	}
	if err := k.limit(len(rows)); err != nil {
		return err
	}
	if k.kind == "folders" {
		if err := k.folders(rows, values[k.prefix+"order"]); err != nil {
			return err
		}
	} else {
		k.doc[k.field] = rows
	}
	if k.kind == "plans" {
		if err := k.planFiles(before, after, values, false); err != nil {
			return err
		}
	}
	raw := syncJSON(k.doc)
	if len(raw) == 0 || len(raw) > 16<<20 || (k.kind == "folders" && len(raw) > 4194304) {
		return accountUnavailable
	}
	if err := k.current(); err != nil {
		return err
	}
	if !bytes.Equal(raw, k.raw) {
		if err := syncWrite(k.dir, k.file, k.raw, raw); err != nil {
			return err
		}
	}
	if k.kind == "plans" {
		if err := k.planFiles(before, after, values, true); err != nil {
			return err
		}
	}
	return k.current()
}

func (k *knowledgeStore) folders(rows []any, order syncMap) error {
	deleted, err := knowledgeMap(k.doc, "deletedFolderIds")
	if err != nil {
		return err
	}
	now := time.Now().UnixMilli()
	ids := map[string]bool{}
	names := map[string]bool{}
	for _, row := range rows {
		m := row.(syncMap)
		id := m["id"].(string)
		name := strings.ToLower(m["name"].(string))
		if deleted[id] != nil || names[name] {
			return accountUnavailable
		}
		names[name], ids[id] = true, true
	}
	for _, key := range k.keys {
		id := strings.TrimPrefix(key, k.prefix)
		if !ids[id] {
			deleted[id] = now
		}
	}
	orders, err := knowledgeMap(k.doc, "folderOrder")
	if err != nil {
		return err
	}
	if order != nil {
		ranks := map[string]int{}
		for i, id := range order["ids"].([]any) {
			ranks[id.(string)] = i + 1
		}
		sort.SliceStable(rows, func(i, j int) bool {
			a, b := ranks[rows[i].(syncMap)["id"].(string)], ranks[rows[j].(syncMap)["id"].(string)]
			return a != 0 && (b == 0 || a < b)
		})
		orders[k.p.root] = order["ids"]
	} else {
		delete(orders, k.p.root)
	}
	k.doc["foldersMap"].(syncMap)[k.p.root] = rows
	k.doc["updatedAt"] = now
	return nil
}

// Publish bodies before links and unlink only after the new context is
// durable. Recovery uses the encrypted Sync journal and compares exact bytes.
func (k *knowledgeStore) planFiles(before, after syncListing, values map[string]syncMap, cleanup bool) error {
	used := map[string]bool{}
	for key, m := range values {
		file := m["file"].(string)
		if used[file] || (before[key] != nil && before[key].Meta["file"] != file) {
			return accountUnavailable
		}
		used[file] = true
	}
	for key, item := range before {
		if item == nil || after[key] != nil {
			continue
		}
		file, _ := item.Meta["file"].(string)
		if !knowledgeFile.MatchString(file) || used[file] {
			return accountUnavailable
		}
		if !cleanup {
			sessions, err := knowledgeMap(k.doc, "planSessions")
			if err != nil {
				return err
			}
			delete(sessions, strings.TrimPrefix(key, k.prefix))
			continue
		}
		raw, err := syncRead(k.plans, file)
		if err != nil {
			return err
		}
		if raw == nil {
			continue
		}
		if !bytes.Equal(raw, item.Body) || k.current() != nil {
			return syncChanged
		}
		if err = plat.Unlinkat(int(k.plans.Fd()), file); err != nil {
			return err
		}
		if err = k.plans.Sync(); err != nil {
			return err
		}
	}
	if cleanup {
		return nil
	}
	for key, m := range values {
		file := m["file"].(string)
		raw, err := syncRead(k.plans, file)
		if err != nil {
			return err
		}
		body := after[key].Body
		if bytes.Equal(raw, body) {
			continue
		}
		if (before[key] == nil && raw != nil) || (before[key] != nil && !bytes.Equal(raw, before[key].Body)) || k.current() != nil {
			return syncChanged
		}
		if err = syncWrite(k.plans, file, raw, body); err != nil {
			return err
		}
	}
	return k.current()
}
