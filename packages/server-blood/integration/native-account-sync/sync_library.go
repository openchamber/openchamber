package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"ocplace/plat"
)

var libraryID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$`)
var promptID = regexp.MustCompile(`^[a-zA-Z0-9._-]{1,160}$`)
var catalogSource = regexp.MustCompile(`^(https://[a-zA-Z0-9.-]+(:[0-9]+)?/|git@[a-zA-Z0-9.-]+:)?[a-zA-Z0-9._-]+(/[a-zA-Z0-9._-]+)+(#[a-zA-Z0-9._/-]+)?$`)
var libraryFiles = map[string]string{"profile": "preferences.json", "skill-catalogs": "settings.json", "magic-prompts": "magic-prompts.json", "themes": ""}

func init() {
	for kind := range libraryFiles {
		ns := kind
		syncRegister(ns, syncAdapter{
			List: func(ctx context.Context, p *syncAccount) (syncListing, []string, error) {
				l := libraryStore{p: p, ns: ns}
				defer l.close()
				err := l.load(false)
				return l.rows, nil, err
			},
			Apply: func(ctx context.Context, p *syncAccount, before, after syncListing) error {
				l := libraryStore{p: p, ns: ns}
				defer l.close()
				if err := l.load(true); err != nil {
					return err
				}
				return l.apply(ctx, before, after)
			},
		})
	}
}

type libraryStore struct {
	p    *syncAccount
	ns   string
	dir  *os.File
	raw  map[string][]byte
	doc  syncMap
	rows syncListing
}

func (l *libraryStore) close() {
	if l.dir != nil && l.dir != l.p.t.profile {
		l.dir.Close()
	}
}

// Use the config owner's duplicate-key and depth checks, but reject JSONC.
func libraryObject(data []byte) syncMap {
	if !utf8.Valid(data) || !json.Valid(data) {
		return nil
	}
	d := json.NewDecoder(bytes.NewReader(data))
	d.UseNumber()
	n, err := configParse(d, data, 0)
	if err != nil {
		return nil
	}
	m, _ := n.value.(syncMap)
	return m
}
func libraryString(m syncMap, k string) string { s, _ := m[k].(string); return s }
func libraryMap(m syncMap, k string) syncMap   { v, _ := m[k].(syncMap); return v }

// Never expose instance settings or machine-bound fields. Unrecognised
// preferences stay in their owner's file, outside this projection.
func libraryPreference(k string) bool {
	switch k {
	case "locale", "themeId", "lightThemeId", "darkThemeId", "fontSize", "chatFontSize", "padding":
		return true
	}
	return false
}
func libraryUnit(key string, v any) bool {
	field, surface, has := strings.Cut(key, "@")
	if has && surface != "web" && surface != "desktop" && surface != "mobile" && surface != "vscode" {
		return false
	}
	if !libraryPreference(field) {
		return false
	}
	s, _ := v.(string)
	switch field {
	case "locale":
		return s != "" && !strings.Contains(s, " ") && strings.Contains(" en de fr nl zh-CN zh-TW uk es pt-BR ko pl ja tr ar he it gl ", " "+s+" ")
	case "fontSize", "chatFontSize", "padding":
		n, ok := v.(json.Number)
		i, e := n.Int64()
		return ok && e == nil && i >= 50 && i <= 200
	default:
		return libraryID.MatchString(s)
	}
}

func libraryValid(ns, key string, item *syncItem) bool {
	if _, ok := libraryFiles[ns]; !ok {
		return true
	}
	if !libraryID.MatchString(key) || ns == "profile" && key != "preferences" || ns == "magic-prompts" && key != "overrides" {
		return false
	}
	if item == nil {
		return true
	}
	m := libraryObject(item.Body)
	if m == nil || item.ContentType != "application/json" || len(item.Meta) != 0 {
		return false
	}
	switch ns {
	case "profile":
		for k, v := range m {
			if !libraryUnit(k, v) {
				return false
			}
		}
		return len(m) > 0
	case "magic-prompts":
		for k, v := range m {
			text, ok := v.(string)
			if !ok || !promptID.MatchString(k) || len(text) > 200000 {
				return false
			}
		}
	case "skill-catalogs":
		for k, v := range m {
			s, ok := v.(string)
			if !ok || s == "" || strings.TrimSpace(s) != s {
				return false
			}
			switch k {
			case "id", "label", "source":
			case "subpath":
				for _, part := range strings.Split(s, "/") {
					if part == "." || part == ".." || part == "" || strings.ContainsAny(part, "\\:\x00") {
						return false
					}
				}
			default:
				return false
			}
		}
		source := libraryString(m, "source")
		return m["id"] == key && libraryString(m, "label") != "" && catalogSource.MatchString(source) && !strings.Contains(source, "..")
	case "themes":
		// Asset-bearing themes need the theme owner's separate asset transaction.
		for _, k := range []string{"fontFiles", "fontFileRevisions", "backgroundImageRevision"} {
			if _, ok := m[k]; ok {
				return false
			}
		}
		if _, ok := libraryMap(m, "background")["image"]; ok {
			return false
		}
		meta := libraryMap(m, "metadata")
		if meta["id"] != key || strings.TrimSpace(libraryString(meta, "name")) == "" || meta["variant"] != "dark" && meta["variant"] != "light" {
			return false
		}
		colors := libraryMap(m, "colors")
		for group, keys := range map[string]string{"primary": "base", "surface": "background foreground muted mutedForeground elevated", "interactive": "border", "status": "error warning success info", "syntax": "keyword string number function variable type comment operator"} {
			g := libraryMap(colors, group)
			if group == "syntax" {
				g = libraryMap(g, "base")
			}
			for _, k := range strings.Fields(keys) {
				if strings.TrimSpace(libraryString(g, k)) == "" {
					return false
				}
			}
		}
	}
	return true
}

func (l *libraryStore) add(key string, m syncMap) error {
	item := &syncItem{syncJSON(m), "application/json", syncMap{}}
	if l.rows[key] != nil || !libraryValid(l.ns, key, item) {
		return accountUnavailable
	}
	l.rows[key] = item
	return nil
}

func (l *libraryStore) load(create bool) error {
	l.raw = map[string][]byte{}
	l.rows = syncListing{}
	l.dir = l.p.t.profile
	if l.ns == "themes" {
		if create {
			if !l.p.t.current() {
				return accountUnavailable
			}
			if e := plat.Mkdirat(int(l.dir.Fd()), "themes", 0700); e == nil {
				if e = l.dir.Sync(); e != nil {
					return e
				}
			} else if !errors.Is(e, syscall.EEXIST) {
				return e
			}
		}
		dir, e := syncOpenAt(l.dir, "themes", syscall.O_DIRECTORY)
		if errors.Is(e, syscall.ENOENT) && !create {
			return nil
		}
		if e != nil {
			return e
		}
		l.dir = dir
		if !syncPrivate(dir, os.ModeDir|0700) {
			return accountUnavailable
		}
		names, e := dir.Readdirnames(-1)
		if e != nil || len(names) > 10000 {
			return accountUnavailable
		}
		total := 0
		for _, name := range names {
			if !strings.HasSuffix(strings.ToLower(name), ".json") {
				continue
			}
			key, ok := strings.CutSuffix(name, ".json")
			if !ok || !libraryID.MatchString(key) {
				return accountUnavailable
			}
			data, e := syncRead(dir, name)
			total += len(data)
			if e != nil || total > 32<<20 || l.add(key, libraryObject(data)) != nil {
				return accountUnavailable
			}
			l.raw[name] = data
		}
		return nil
	}
	file := libraryFiles[l.ns]
	data, err := syncRead(l.dir, file)
	if err != nil || len(data) > 8<<20 {
		return accountUnavailable
	}
	l.raw[file] = data
	l.doc = syncMap{}
	if data == nil {
		return nil
	}
	l.doc = libraryObject(data)
	if l.doc == nil {
		return accountUnavailable
	}
	switch l.ns {
	case "profile":
		fields := libraryMap(l.doc, "fields")
		if fields == nil || l.doc["version"] != json.Number("1") {
			return accountUnavailable
		}
		units := syncMap{}
		for k := range fields {
			if !libraryPreference(k) {
				continue
			}
			field := libraryMap(fields, k)
			if field == nil {
				return accountUnavailable
			}
			if v, ok := field["value"]; ok {
				units[k] = v
			}
			if _, ok := field["surfaces"]; ok && libraryMap(field, "surfaces") == nil {
				return accountUnavailable
			}
			for surface, v := range libraryMap(field, "surfaces") {
				row, _ := v.(syncMap)
				units[k+"@"+surface] = row["value"]
			}
		}
		if len(units) > 0 {
			return l.add("preferences", units)
		}
	case "magic-prompts":
		overrides := libraryMap(l.doc, "overrides")
		if overrides == nil {
			return accountUnavailable
		}
		if len(overrides) > 0 || l.doc["syncEmptyOverrides"] == true {
			return l.add("overrides", overrides)
		}
	case "skill-catalogs":
		if _, ok := l.doc["skillCatalogs"]; !ok {
			return nil
		}
		rows, ok := l.doc["skillCatalogs"].([]any)
		if !ok {
			return accountUnavailable
		}
		for _, v := range rows {
			row, _ := v.(syncMap)
			if row == nil || row["gitIdentityId"] != nil || l.add(libraryString(row, "id"), row) != nil {
				return accountUnavailable
			}
		}
	}
	return nil
}

func (l *libraryStore) apply(ctx context.Context, before, after syncListing) error {
	live := func() bool {
		if ctx.Err() != nil || !l.p.t.current() {
			return false
		}
		if l.ns != "themes" {
			return true
		}
		now, e := syncOpenAt(l.p.t.profile, "themes", syscall.O_DIRECTORY)
		if e != nil {
			return false
		}
		defer now.Close()
		a, e := now.Stat()
		b, f := l.dir.Stat()
		return e == nil && f == nil && os.SameFile(a, b) && syncPrivate(now, os.ModeDir|0700)
	}
	changed := map[string]syncMap{}
	for k, item := range after {
		current := syncJSON(l.rows[k])
		if bytes.Equal(current, syncJSON(item)) {
			continue
		}
		if !bytes.Equal(current, syncJSON(before[k])) {
			return syncChanged
		}
		if item == nil {
			changed[k] = nil
		} else {
			changed[k] = libraryObject(item.Body)
		}
	}
	if len(changed) == 0 {
		return nil
	}
	if !live() {
		return accountUnavailable
	}
	switch l.ns {
	case "themes":
		for k, row := range changed {
			name := k + ".json"
			raw := l.raw[name]
			if row != nil {
				if err := syncWriteChecked(l.dir, name, raw, syncJSON(row), live); err != nil {
					return err
				}
			} else {
				now, e := syncRead(l.dir, name)
				if e != nil || !bytes.Equal(raw, now) || !live() {
					return syncChanged
				}
				if e = plat.Unlinkat(int(l.dir.Fd()), name); e != nil {
					return e
				}
				if e = l.dir.Sync(); e != nil {
					return e
				}
			}
		}
		return nil
	case "profile":
		fields := libraryMap(l.doc, "fields")
		if fields == nil {
			fields = syncMap{}
		}
		for k := range fields {
			if libraryPreference(k) {
				delete(fields, k)
			}
		}
		stamp := time.Now().UnixMilli()
		for k, v := range changed["preferences"] {
			name, surface, has := strings.Cut(k, "@")
			if fields[name] == nil {
				fields[name] = syncMap{"updatedAt": stamp}
			}
			field := libraryMap(fields, name)
			if has {
				if field["surfaces"] == nil {
					field["surfaces"] = syncMap{}
				}
				libraryMap(field, "surfaces")[surface] = syncMap{"value": v, "updatedAt": stamp}
			} else {
				field["value"] = v
			}
		}
		l.doc["version"], l.doc["fields"] = 1, fields
	case "magic-prompts":
		values := changed["overrides"]
		delete(l.doc, "syncEmptyOverrides")
		if values == nil {
			values = syncMap{}
		} else if len(values) == 0 {
			l.doc["syncEmptyOverrides"] = true
		}
		l.doc["version"], l.doc["overrides"] = 1, values
	case "skill-catalogs":
		rows, _ := l.doc["skillCatalogs"].([]any)
		next := []any{}
		for _, v := range rows {
			id := libraryString(v.(syncMap), "id")
			if row, ok := changed[id]; ok {
				if row != nil {
					next = append(next, row)
				}
				delete(changed, id)
			} else {
				next = append(next, v)
			}
		}
		for _, row := range changed {
			if row != nil {
				next = append(next, row)
			}
		}
		l.doc["skillCatalogs"] = next
	}
	file := libraryFiles[l.ns]
	data := syncJSON(l.doc)
	if len(data) > 8<<20 {
		return accountUnavailable
	}
	return syncWriteChecked(l.dir, file, l.raw[file], data, live)
}
