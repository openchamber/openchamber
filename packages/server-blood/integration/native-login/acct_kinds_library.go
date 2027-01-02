package main

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"time"
)

// profile.ts, themes.ts, magic-prompts.ts and skill-catalogs.ts.

// The lock of ocsettings/save.blood: the profile folder, then its lock file.
func (r *acctRuntime) settingsLocked(run func()) {
	dir := acctMust(os.Open(r.dir))
	defer dir.Close()
	name := filepath.Join(r.dir, "settings.json.lock")
	for until := parityNow().Add(5 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		err := syscall.Flock(int(dir.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			break
		}
		if parityNow().After(until) {
			panic(err)
		}
	}
	// Writers of a single setting take only the lock file, for the moment of a save.
	lock, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
	for until := parityNow().Add(2 * time.Second); os.IsExist(err) && parityNow().Before(until); {
		time.Sleep(10 * time.Millisecond)
		lock, err = os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL|syscall.O_NOFOLLOW, 0600)
	}
	acctMust(lock, err)
	defer os.Remove(name)
	defer lock.Close()
	run()
}

func acctObjectFile(file string) map[string]any {
	raw := acctOptional(file)
	if len(bytes.Trim(raw, " \t\r\n\x00")) == 0 {
		return map[string]any{}
	}
	v, ok := acctParse(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")))
	m, object := v.(map[string]any)
	if !ok || !object {
		acctMissing(filepath.Base(file) + " cannot be read")
	}
	return m
}

// JSON.stringify(value, null, 2), which ends without a newline.
func acctIndented(v any) []byte { return bytes.TrimSuffix(acctPretty(v), []byte("\n")) }

var (
	acctSurfaces   = []string{"web", "desktop", "vscode", "mobile"}
	acctProfileKey = map[string]bool{} // true for the keys that sync
)

func init() {
	for _, name := range strings.Fields(acctProfileKeys) {
		key, local := strings.CutPrefix(name, "-")
		acctProfileKey[key] = !local
	}
}

// parsePreferencesDocument.
func (r *acctRuntime) preferences() map[string]any {
	document := acctObjectFile(filepath.Join(r.dir, "preferences.json"))
	out := map[string]any{}
	if len(document) == 0 {
		return out
	}
	fields, ok := document["fields"].(map[string]any)
	if !ok || document["version"] != float64(1) {
		acctMissing("preferences.json cannot be read")
	}
	for key, v := range fields {
		entry, object := v.(map[string]any)
		_, value := entry["value"]
		surfaces, more := entry["surfaces"]
		if object && !value && !more {
			continue
		}
		rows, listed := surfaces.(map[string]any)
		if !object || !value && !listed {
			acctMissing("preferences.json cannot be read")
		}
		for surface, row := range rows {
			if _, found := acctOwn(row, "value"); !found || !slices.Contains(acctSurfaces, surface) {
				acctMissing("preferences.json cannot be read")
			}
		}
		out[key] = entry
	}
	return out
}

func acctUnits(fields map[string]any) map[string]any {
	units := map[string]any{}
	for key, v := range fields {
		if !acctProfileKey[key] {
			continue
		}
		if value, found := acctOwn(v, "value"); found {
			units[key] = value
		}
		surfaces, _ := acctOwn(v, "surfaces")
		for _, surface := range acctSurfaces {
			if own, found := acctOwn(surfaces, surface); found {
				units[key+"@"+surface], _ = acctOwn(own, "value")
			}
		}
	}
	return units
}

// applyProfileUnits.
func acctWithUnits(previous, units map[string]any, now float64) (fields map[string]any, changed bool) {
	fields = map[string]any{}
	keys := map[string]bool{}
	for key, v := range previous {
		if acctProfileKey[key] {
			keys[key] = true
		} else {
			fields[key] = v
		}
	}
	for unit := range units {
		key := unit
		if name, surface, found := strings.Cut(unit, "@"); found && slices.Contains(acctSurfaces, surface) {
			key = name
		}
		if acctProfileKey[key] {
			keys[key] = true
		}
	}
	for key := range keys {
		stamp, found := acctOwn(previous[key], "updatedAt")
		if _, number := stamp.(float64); !found || !number {
			if stamp = now; previous[key] != nil {
				stamp = float64(0)
			}
		}
		next := map[string]any{"updatedAt": stamp}
		old, had := acctOwn(previous[key], "value")
		if value, found := units[key]; found {
			next["value"] = value
			if !had || !acctAlikeCanonical(old, value) {
				next["updatedAt"] = now
				changed = true
			}
		} else if had {
			changed = true
		}
		before, _ := acctOwn(previous[key], "surfaces")
		surfaces := map[string]any{}
		for _, surface := range acctSurfaces {
			own, had := acctOwn(before, surface)
			value, found := units[key+"@"+surface]
			if !found {
				changed = changed || had
				continue
			}
			if saved, _ := acctOwn(own, "value"); had && acctAlikeCanonical(saved, value) {
				surfaces[surface] = own
			} else {
				surfaces[surface] = map[string]any{"value": value, "updatedAt": now}
				changed = true
			}
		}
		if len(surfaces) > 0 {
			next["surfaces"] = surfaces
		}
		if _, valued := next["value"]; valued || len(surfaces) > 0 {
			fields[key] = next
		}
	}
	return fields, changed
}

// legacySettingsDocumentOf: settings.json keeps a copy an older version reads.
func acctLegacySettings(document, fields map[string]any) map[string]any {
	out := map[string]any{}
	for key, v := range document {
		if _, profile := acctProfileKey[key]; !profile && key != "savePastedImagesAsFiles" {
			out[key] = v
		}
	}
	for key, v := range fields {
		if _, profile := acctProfileKey[key]; !profile || key == "attachmentSaveMode" {
			continue
		}
		if value, found := acctOwn(v, "value"); found {
			out[key] = value
		}
	}
	mode, found := acctOwn(fields["attachmentSaveMode"], "value")
	if _, listed := fields["attachmentSaveMode"]; !listed {
		if pasted, _ := acctOwn(fields["savePastedImagesAsFiles"], "value"); pasted != nil {
			if on, ok := pasted.(bool); ok {
				out["savePastedImagesAsFiles"] = on
			}
		}
	} else if text, _ := mode.(string); found && slices.Contains([]string{"none", "pasted-images", "all"}, text) {
		out["savePastedImagesAsFiles"] = text != "none"
	}
	return out
}

var acctQuietSwitches = map[string]any{
	"lightThemeId": "openchamber-light", "darkThemeId": "openchamber-dark",
	"notifyOnSubtasks": true, "notifyOnCompletion": true, "notifyOnPullRequests": true, "notifyOnError": true,
	"notifyOnSubagentErrors": false, "notifyOnQuestion": true, "notifyOnWorkDone": false, "notifyOnWaitingOnYou": false,
}

// What a fresh profile holds before its person chose anything.
func acctStartupOnly(units map[string]any) bool {
	for key, v := range units {
		if key != "notificationTemplates" {
			if value, found := acctQuietSwitches[key]; !found || value != v {
				return false
			}
			continue
		}
		templates, ok := v.(map[string]any)
		if !ok {
			return false
		}
		for event, template := range templates {
			if !slices.Contains([]string{"completion", "error", "question", "subtask", "workDone", "waitingOnYou"}, event) ||
				!acctAlikeCanonical(template, map[string]any{"title": "", "message": ""}) {
				return false
			}
		}
	}
	return true
}

func (r *acctRuntime) profileKind() *acctAdapter {
	const key = "preferences"
	revision := func(units map[string]any) string { return acctRevision(acctCanonical(units)) }
	units := func() map[string]any { return acctUnits(r.preferences()) }
	save := func(op acctOp) (res acctResult) {
		next := map[string]any{}
		if op.item != nil {
			next = acctItemObject(op.item)
		}
		var checked []byte
		for {
			again := false
			r.settingsLocked(func() {
				previous := r.preferences()
				present := acctUnits(previous)
				if op.expected == nil && len(present) > 0 || op.expected != nil && revision(present) != *op.expected {
					res = acctResultOf(op.key, "changed", "")
					return
				}
				fields, changed := acctWithUnits(previous, next, acctNow())
				if changed {
					// The server itself knows which values it can read.
					if asked := acctCanonical(acctUnits(fields)); !bytes.Equal(asked, checked) {
						checked, again = asked, true
						return
					}
					settings := acctObjectFile(filepath.Join(r.dir, "settings.json"))
					acctWrite(filepath.Join(r.dir, "settings.json"), acctIndented(acctLegacySettings(settings, fields)))
					acctWrite(filepath.Join(r.dir, key+".json"), acctIndented(struct {
						Version int            `json:"version"`
						Fields  map[string]any `json:"fields"`
					}{1, fields}))
				}
				res = acctApplied(op.key, acctText(revision(acctUnits(fields))))
			})
			if !again {
				return res
			}
			if r.consult("profile", acctItemValue(&syncItem{Body: checked})) != true {
				return acctResultOf(op.key, "rejected", "This version cannot read a profile value")
			}
		}
	}
	return &acctAdapter{ns: "profile", delay: 2 * time.Second,
		scopeOf:   func(string) string { return "global" },
		titleOf:   func(string) string { return "Profile settings" },
		isDefault: func(item *syncItem) bool { return acctStartupOnly(acctItemObject(item)) },
		list: func() acctListing {
			out := acctListing{scopes: map[string]bool{"global": true}}
			if now := units(); len(now) > 0 {
				out.items = []acctLocal{{key, "global", revision(now)}}
			}
			return out
		},
		read: func(at string) (*syncItem, string) {
			if at != key {
				acctMissing("The profile has no item " + at)
			}
			now := units()
			return acctJSONItem(now), revision(now)
		},
		apply: func(ops []acctOp) (out []acctResult) {
			for _, op := range ops {
				if op.key != key {
					out = append(out, acctResultOf(op.key, "rejected", "The profile has a single item"))
				} else {
					out = append(out, save(op))
				}
			}
			return out
		},
		merge: func(m acctMerge) acctMerged {
			if m.local.item == nil || m.remote.item == nil {
				return acctMerged{take: "remote"}
			}
			return acctMerged{take: "merged", item: acctJSONItem(m.fields(acctItemObject))}
		},
		print:    func() string { return revision(units()) },
		snapshot: func(dir string) { acctDurable(filepath.Join(dir, "profile.json"), acctIndented(units())) },
	}
}

// theme-runtime.ts.
var acctImageName = regexp.MustCompile(`(?i)^[^./\\][^/\\]*\.(?:png|jpe?g|webp)$`)

const acctImageLimit = 16 << 20

type acctTheme struct {
	name, image, stamp string
	document           map[string]any
	bytes              []byte
}

func acctFilled(v any) bool { text, ok := v.(string); return ok && strings.TrimSpace(text) != "" }

func acctThemeID(document map[string]any) string {
	at := func(parts ...string) any {
		var v any = document
		for _, part := range parts {
			v, _ = acctOwn(v, part)
		}
		return v
	}
	variant := at("metadata", "variant")
	if !acctFilled(at("metadata", "id")) || !acctFilled(at("metadata", "name")) || variant != "light" && variant != "dark" {
		return ""
	}
	for _, path := range strings.Fields("primary.base surface.background surface.foreground surface.muted surface.mutedForeground surface.elevated interactive.border " +
		"status.error status.warning status.success status.info syntax.base.keyword syntax.base.string syntax.base.number syntax.base.function syntax.base.variable " +
		"syntax.base.type syntax.base.comment syntax.base.operator") {
		if !acctFilled(at(append([]string{"colors"}, strings.Split(path, ".")...)...)) {
			return ""
		}
	}
	return strings.TrimSpace(at("metadata", "id").(string))
}

func acctThemeImage(document map[string]any) string {
	image, _ := acctOwn(document["background"], "image")
	name, _ := image.(string)
	return name
}

func acctImageBytes(raw []byte) bool {
	return len(raw) <= acctImageLimit && (bytes.HasPrefix(raw, []byte("\x89PNG\r\n\x1a\n")) || bytes.HasPrefix(raw, []byte{0xff, 0xd8, 0xff}) ||
		len(raw) >= 12 && string(raw[:4]) == "RIFF" && string(raw[8:12]) == "WEBP")
}

func acctPortableImage(name string) bool {
	return acctSafeName(name) && acctImageName.MatchString(name)
}

func (r *acctRuntime) themes(picture string) (out acctMap[*acctTheme]) {
	root := filepath.Join(r.dir, "themes")
	entries, err := os.ReadDir(root)
	if errors.Is(err, os.ErrNotExist) {
		return out
	}
	for _, entry := range acctMust(entries, err) {
		if !strings.HasSuffix(strings.ToLower(entry.Name()), ".json") {
			continue
		}
		if !entry.Type().IsRegular() {
			acctMissing("Custom theme is not a regular file")
		}
		v, _ := acctParse(acctMust(os.ReadFile(filepath.Join(root, entry.Name()))))
		document, _ := v.(map[string]any)
		id := acctThemeID(document)
		if id == "" || out.has(id) {
			acctMissing("Invalid or duplicate custom theme")
		}
		theme := &acctTheme{name: entry.Name(), document: document, image: acctThemeImage(document)}
		if acctImageName.MatchString(theme.image) && !strings.Contains(theme.image, ":") {
			file := filepath.Join(root, theme.image)
			if stat := acctLstat(file); stat != nil {
				if !stat.Mode().IsRegular() || stat.Size() > acctImageLimit {
					acctMissing("Invalid theme background file")
				}
				theme.stamp = fmt.Sprintf("%s:%d:%d", theme.image, stat.Size(), stat.ModTime().UnixNano())
				if picture == id {
					if theme.bytes = acctMust(os.ReadFile(file)); !acctImageBytes(theme.bytes) {
						acctMissing("Invalid or unreadable theme background")
					}
				}
			}
		}
		out.set(id, theme)
	}
	return out
}

func acctPortableTheme(document map[string]any) map[string]any {
	out := map[string]any{}
	for key, v := range document {
		if key != "fontFiles" && key != "fontFileRevisions" && key != "backgroundImageRevision" {
			out[key] = v
		}
	}
	if background, ok := out["background"].(map[string]any); ok {
		if image, found := background["image"]; found {
			if name, _ := image.(string); !acctPortableImage(name) {
				background = acctClone(background).(map[string]any)
				delete(background, "image")
				out["background"] = background
			}
		}
	}
	return out
}

// Themes, prompts and plugin switches reach pages through files this server
// reads for each request, so nothing else has to hear of a change.
func (r *acctRuntime) writeTheme(name string, raw []byte) {
	acctDurable(filepath.Join(r.dir, "themes", name), raw)
}

func (r *acctRuntime) themesKind() *acctAdapter {
	revision := func(item *syncItem) string {
		if name, _ := item.Meta["name"].(string); name != "" {
			return acctRevision([]byte(name + ":" + acctRevision(item.Body)))
		}
		return acctRevision(item.Body)
	}
	itemOf := func(theme *acctTheme, background bool) *syncItem {
		if theme == nil {
			return nil
		}
		if !background {
			return acctJSONItem(acctPortableTheme(theme.document))
		}
		if theme.bytes == nil || !acctPortableImage(theme.image) {
			return nil
		}
		return acctFileItem(theme.bytes, map[string]any{"name": theme.image})
	}
	list := func() acctListing {
		out := acctListing{scopes: map[string]bool{"global": true}}
		themes := r.themes("")
		for _, id := range themes.keys {
			if !acctSafeName(id) {
				continue
			}
			theme := themes.m[id]
			out.items = append(out.items, acctLocal{acctKey(id), "global", revision(itemOf(theme, false))})
			if theme.stamp != "" && acctPortableImage(theme.image) {
				out.items = append(out.items, acctLocal{acctKey(id, "background"), "global", theme.stamp})
			}
		}
		return out
	}
	read := func(key string) (*syncItem, string) {
		parts := acctParts(key)
		background := len(parts) > 1 && parts[1] == "background"
		picture := ""
		if background {
			picture = parts[0]
		}
		themes := r.themes(picture)
		item := itemOf(themes.m[parts[0]], background)
		if item == nil {
			acctMissing("Custom theme or background disappeared")
		}
		return item, revision(item)
	}
	type group struct{ theme, image *acctOp }
	save := func(id string, g group) (out []acctResult) {
		batch := []*acctOp{}
		for _, op := range []*acctOp{g.theme, g.image} {
			if op != nil {
				batch = append(batch, op)
			}
		}
		all := func(result, reason string) []acctResult {
			out := []acctResult{}
			for _, op := range batch {
				out = append(out, acctResultOf(op.key, result, reason))
			}
			return out
		}
		taken := all("deferred", "A local theme or image already uses this file")
		themes := r.themes(id)
		current := themes.m[id]
		changed := map[*acctOp]bool{}
		for _, op := range batch {
			var now *string
			if item := itemOf(current, op == g.image); item != nil {
				now = acctText(revision(item))
			}
			if !acctSame(now, op.expected) {
				changed[op] = true
			}
		}
		if len(changed) > 0 {
			out = all("deferred", "The other part of the theme changed locally")
			for i, op := range batch {
				if changed[op] {
					out[i] = acctResultOf(op.key, "changed", "")
				}
			}
			return out
		}
		for _, op := range batch {
			if op.item == nil {
				out = append(out, acctApplied(op.key, nil))
			} else {
				out = append(out, acctApplied(op.key, acctText(revision(op.item))))
			}
		}
		var document map[string]any
		removes := g.theme != nil && g.theme.item == nil
		held, file := "", id+".json"
		if current != nil {
			held, file = current.image, current.name
		}
		nextImage := held
		if g.theme != nil && !removes {
			document = acctPortableTheme(acctItemObject(g.theme.item))
			if current != nil && current.document["fontFiles"] != nil {
				document["fontFiles"] = current.document["fontFiles"]
			}
			nextImage = acctThemeImage(document)
		}
		picture, drops := []byte(nil), false
		if g.image != nil {
			if g.image.item != nil {
				name, _ := g.image.item.Meta["name"].(string)
				if !acctPortableImage(name) || name != nextImage || removes {
					return all("deferred", "Theme refers to a different background file")
				}
				picture = g.image.item.Body
			} else {
				drops = held != "" && held == nextImage && !removes
			}
		}
		shared := func(name string) bool {
			for _, other := range themes.keys {
				if other != id && strings.EqualFold(themes.m[other].image, name) {
					return true
				}
			}
			return false
		}
		root := filepath.Join(r.dir, "themes")
		if document != nil {
			if acctThemeID(document) != id {
				acctMissing("invalid")
			}
			for _, other := range themes.keys {
				if current == nil && strings.EqualFold(themes.m[other].name, file) {
					return taken
				}
			}
			if current != nil && current.bytes != nil && nextImage != "" && held != nextImage && picture == nil {
				if stat, err := os.Lstat(filepath.Join(root, nextImage)); err != nil || !stat.Mode().IsRegular() {
					return all("deferred", "The replacement background has not arrived")
				}
			}
		}
		if drops && shared(held) {
			return taken
		}
		var replaced []byte
		if picture != nil {
			if !acctImageBytes(picture) {
				acctMissing("invalid")
			}
			if stat := acctLstat(filepath.Join(root, nextImage)); stat != nil {
				if !stat.Mode().IsRegular() || stat.Size() > acctImageLimit {
					return taken
				}
				replaced = acctMust(os.ReadFile(filepath.Join(root, nextImage)))
				if (shared(nextImage) || held != nextImage) && !bytes.Equal(replaced, picture) {
					return taken
				}
			}
			r.writeTheme(nextImage, picture)
		}
		if f := acctTry(func() {
			if removes && current != nil {
				if err := os.Remove(filepath.Join(root, file)); err != nil {
					panic(err)
				}
			} else if document != nil {
				r.writeTheme(file, acctIndented(document))
			}
		}); f != nil {
			if picture != nil && replaced != nil {
				r.writeTheme(nextImage, replaced)
			} else if picture != nil {
				os.Remove(filepath.Join(root, nextImage))
			}
			panic(f)
		}
		if drops && current.bytes != nil {
			os.Remove(filepath.Join(root, held))
		}
		return out
	}
	a := acctLibrary("themes", nil)
	a.list, a.read = list, read
	a.print = func() string { return fmt.Sprint(list().items) }
	a.apply = func(ops []acctOp) (out []acctResult) {
		var groups acctMap[group]
		for i := range ops {
			op := &ops[i]
			parts := acctExact(op.key)
			if len(parts) == 0 || len(parts) > 2 || len(parts) == 2 && parts[1] != "background" || !acctSafeName(parts[0]) || op.scope != "global" {
				out = append(out, acctResultOf(op.key, "rejected", "Invalid theme key"))
				continue
			}
			g := groups.m[parts[0]]
			if len(parts) == 2 {
				g.image = op
			} else {
				g.theme = op
			}
			groups.set(parts[0], g)
		}
		for _, id := range groups.keys {
			out = append(out, save(id, groups.m[id])...)
		}
		return out
	}
	a.snapshot = func(dir string) {
		var items acctItems
		for _, row := range list().items {
			item, _ := read(row.key)
			items.set(row.key, item)
		}
		acctLibrarySnapshot(dir, items)
	}
	return a
}

// magic-prompts/runtime.ts.
var acctPromptID = regexp.MustCompile(`^[A-Za-z0-9._-]{1,160}$`)

func acctPrompts(v any) map[string]any {
	m, ok := v.(map[string]any)
	if !ok {
		acctMissing("magicPrompts must be an object")
	}
	for key, v := range m {
		if text, ok := v.(string); !ok || !acctPromptID.MatchString(key) || acctLength(text) > 200000 {
			acctMissing("magicPrompts has an invalid prompt")
		}
	}
	return m
}

func (r *acctRuntime) promptsKind() *acctAdapter {
	const key = "overrides"
	file := filepath.Join(r.dir, "magic-prompts.json")
	current := func(document map[string]any) *syncItem {
		if document[key] == nil {
			return nil
		}
		prompts := acctPrompts(document[key])
		if len(prompts) == 0 && document["syncEmptyOverrides"] != true {
			return nil
		}
		return acctJSONItem(prompts)
	}
	items := func() (out acctItems) {
		if item := current(acctObjectFile(file)); item != nil {
			out.set(key, item)
		}
		return out
	}
	a := acctLibrary("magic-prompts", items)
	a.print = func() string { return fmt.Sprint(a.list().items) }
	a.merge = func(m acctMerge) acctMerged { return acctMergeLibrary(m) }
	a.apply = func(ops []acctOp) (out []acctResult) {
		for _, op := range ops {
			if op.key != key || op.scope != "global" {
				out = append(out, acctResultOf(op.key, "rejected", "Invalid magic prompts key"))
				continue
			}
			var next map[string]any
			if op.item != nil {
				next = acctPrompts(acctItemValue(op.item))
			}
			document := acctObjectFile(file)
			before := current(document)
			if !acctSame(acctItemRevision(before), op.expected) {
				out = append(out, acctResultOf(op.key, "changed", ""))
				continue
			}
			if before != nil || next != nil {
				delete(document, "syncEmptyOverrides")
				if next != nil && len(next) == 0 {
					document["syncEmptyOverrides"] = true
				}
				document["version"], document[key] = 1, next
				if next == nil {
					document[key] = map[string]any{}
				}
				acctDurable(file, acctIndented(document))
			}
			if next == nil {
				out = append(out, acctApplied(op.key, nil))
			} else {
				out = append(out, acctApplied(op.key, acctItemRevision(acctJSONItem(next))))
			}
		}
		return out
	}
	return a
}

// library-source.ts.
var acctRepository = regexp.MustCompile(`^(?:https://[A-Za-z0-9.-]+(?::[0-9]+)?/|git@[A-Za-z0-9.-]+:)?[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)+(?:#[A-Za-z0-9._/-]+)?$`)

func acctPortableRepo(source string) bool {
	return acctRepository.MatchString(source) && !strings.Contains(source, "..")
}

func (r *acctRuntime) catalogsKind() *acctAdapter {
	file := filepath.Join(r.dir, "settings.json")
	check := func(v any, identity bool) map[string]any {
		row, ok := v.(map[string]any)
		for key, v := range row {
			text, _ := v.(string)
			known := key == "id" || key == "label" || key == "source" || key == "subpath" || identity && key == "gitIdentityId"
			if !known || text == "" || key != "subpath" && strings.TrimSpace(text) != text {
				ok = false
			}
		}
		if !ok || row["id"] == nil || row["label"] == nil || row["source"] == nil {
			acctMissing("Invalid skill catalog")
		}
		return row
	}
	portable := func(row map[string]any) bool {
		if !acctPortableRepo(row["source"].(string)) {
			return false
		}
		if path, found := row["subpath"].(string); found {
			for _, part := range strings.Split(path, "/") {
				if part == "" || part == "." || part == ".." || strings.ContainsAny(part, "\\:\x00") {
					return false
				}
			}
		}
		return true
	}
	project := func(row map[string]any) *syncItem {
		out := map[string]any{}
		for key, v := range row {
			if key != "gitIdentityId" {
				out[key] = v
			}
		}
		return acctJSONItem(out)
	}
	rows := func(document map[string]any) []any {
		list, ok := document["skillCatalogs"].([]any)
		if !ok && document["skillCatalogs"] != nil {
			acctMissing("Invalid skill catalogs")
		}
		for _, row := range list {
			check(row, true)
		}
		return slices.Clone(list)
	}
	items := func() (out acctItems) {
		for _, v := range rows(acctObjectFile(file)) {
			row := v.(map[string]any)
			if !portable(row) {
				continue
			}
			key := acctKey(row["id"].(string))
			if out.has(key) {
				acctMissing("Duplicate skill catalog identity")
			}
			out.set(key, project(row))
		}
		return out
	}
	a := acctLibrary("skill-catalogs", items)
	a.print = func() string { return fmt.Sprint(a.list().items) }
	a.apply = func(ops []acctOp) (out []acctResult) {
		r.settingsLocked(func() {
			document := acctObjectFile(file)
			list, written := rows(document), false
			for _, op := range ops {
				var incoming map[string]any
				if op.item != nil {
					incoming = check(acctItemValue(op.item), false)
				}
				if parts := acctExact(op.key); len(parts) != 1 || op.scope != "global" ||
					incoming != nil && (acctKey(incoming["id"].(string)) != op.key || !portable(incoming)) {
					out = append(out, acctResultOf(op.key, "rejected", "Invalid or machine-bound skill catalog"))
					continue
				}
				at := slices.IndexFunc(list, func(v any) bool { return acctKey(v.(map[string]any)["id"].(string)) == op.key })
				var now *string
				var current map[string]any
				if at >= 0 {
					if current = list[at].(map[string]any); !portable(current) {
						out = append(out, acctResultOf(op.key, "deferred", "This machine has a local catalog with that ID"))
						continue
					}
					now = acctItemRevision(project(current))
				}
				if !acctSame(now, op.expected) {
					out = append(out, acctResultOf(op.key, "changed", ""))
					continue
				}
				written = true
				if incoming == nil {
					if at >= 0 {
						list = slices.Delete(list, at, at+1)
					}
					out = append(out, acctApplied(op.key, nil))
					continue
				}
				revision := acctItemRevision(project(incoming))
				if identity := current["gitIdentityId"]; identity != nil {
					incoming["gitIdentityId"] = identity
				}
				if at >= 0 {
					list[at] = incoming
				} else {
					list = append(list, incoming)
				}
				out = append(out, acctApplied(op.key, revision))
			}
			if written {
				document["skillCatalogs"] = append([]any{}, list...)
				acctWrite(file, acctIndented(document))
			}
		})
		return out
	}
	return a
}
