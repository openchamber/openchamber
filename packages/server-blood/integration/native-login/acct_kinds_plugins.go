package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// plugins.ts and skills.ts.

var (
	acctNpmRef      = regexp.MustCompile(`(?i)^(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*(?:@[a-z0-9*^~][a-z0-9.*^~+-]*)?$`)
	acctGitRef      = regexp.MustCompile(`(?i)^(?:github|gitlab|bitbucket|gist):[a-z0-9._-]+/[a-z0-9._-]+(?:#[a-z0-9._/-]+)?$`)
	acctPluginFile  = regexp.MustCompile(`^[^/\\\x00]+\.(js|ts|mjs|cjs)$`)
	acctSkillName   = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$`)
	acctCommitHash  = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)
	acctGitRevision = regexp.MustCompile(`^[A-Za-z0-9._/][A-Za-z0-9._/-]*$`)
	acctSkillStage  = regexp.MustCompile(`^\.skill-deleted-[a-f0-9-]{36}-(.+)$`)
)

func acctControl(spec string) bool {
	return strings.HasPrefix(spec, "-") && len(spec) > 1 || spec == "*" || strings.HasSuffix(spec, ".*") || strings.HasPrefix(spec, "opencode.")
}
func acctPortablePlugin(ref string) bool {
	return !acctControl(ref) && (acctNpmRef.MatchString(ref) || acctGitRef.MatchString(ref))
}
func acctPortableSwitch(name string) bool {
	ref, ok := strings.CutPrefix(name, "plugin:")
	return ok && acctPortablePlugin(ref)
}

type acctSwitches struct {
	names []string
	set   bool
}

func acctReadSwitches(file string) (out acctSwitches) {
	raw := acctOptional(file)
	if raw == nil {
		return out
	}
	v, ok := acctParse(raw)
	m, _ := v.(map[string]any)
	rows, list := m["disabled"].([]any)
	if !ok || !list {
		acctMissing("plugin switch state is not a list of plugin resources")
	}
	for _, row := range rows {
		name, _ := row.(string)
		if !strings.HasPrefix(name, "plugin:") || name == "plugin:" {
			acctMissing("plugin switch state contains a value that is not a plugin resource")
		}
		if !slices.Contains(out.names, name) {
			out.names = append(out.names, name)
		}
	}
	out.set = m["syncSet"] == true
	return out
}

func acctSwitchItem(names []string) *syncItem {
	names = append([]string{}, names...)
	slices.SortFunc(names, acctCollate)
	return acctJSONItem(map[string]any{"disabled": names})
}
func acctCollate(a, b string) int {
	if a == b {
		return 0
	}
	if acctBefore(a, b) {
		return -1
	}
	return 1
}
func (s acctSwitches) split() (portable, local []string) {
	for _, name := range s.names {
		if acctPortableSwitch(name) {
			portable = append(portable, name)
		} else {
			local = append(local, name)
		}
	}
	return portable, local
}
func (s acctSwitches) item() *syncItem {
	portable, _ := s.split()
	if len(portable) == 0 && !s.set {
		return nil
	}
	return acctSwitchItem(portable)
}

type acctPluginEntry struct {
	spec    string
	options map[string]any
}
type acctPluginSource struct {
	file    string
	doc     acctDocument
	entries []acctPluginEntry
}

// toPluginEntity.
func acctPluginOf(v any) (out acctPluginEntry) {
	switch v := v.(type) {
	case string:
		out.spec = v
	case []any:
		if len(v) > 0 {
			out.spec, _ = v[0].(string)
		}
		if len(v) > 1 {
			out.options, _ = v[1].(map[string]any)
		}
	case map[string]any:
		spec := v["package"]
		if spec == nil {
			spec = v["spec"]
		}
		out.spec, _ = spec.(string)
		out.options, _ = v["options"].(map[string]any)
	}
	out.spec = strings.TrimSpace(out.spec)
	return out
}

func (r *acctRuntime) pluginSources() (out []acctPluginSource) {
	for _, name := range []string{"opencode.json", "opencode.jsonc"} {
		source := acctPluginSource{file: filepath.Join(r.code, name)}
		stat := acctLstat(source.file)
		if stat == nil {
			continue
		}
		if !stat.Mode().IsRegular() {
			acctMissing("OpenCode configuration is not a regular file")
		}
		source.doc = acctOpen(source.file)
		for _, section := range []string{"plugin", "plugins"} {
			v, found := source.doc.value[section]
			rows, ok := v.([]any)
			if found && !ok {
				acctMissing("Invalid global plugin list")
			}
			for _, row := range rows {
				entry := acctPluginOf(row)
				if entry.spec == "" {
					acctMissing("Invalid global plugin entry")
				}
				source.entries = append(source.entries, entry)
			}
		}
		out = append(out, source)
	}
	return out
}

func (source *acctPluginSource) edit(edit func([]any) []any) {
	legacy, _ := source.doc.value["plugin"].([]any)
	native, _ := source.doc.value["plugins"].([]any)
	legacy = slices.Clone(legacy)
	for i, row := range legacy {
		entry := acctPluginOf(row)
		if legacy[i] = entry.spec; len(entry.options) > 0 {
			legacy[i] = map[string]any{"package": entry.spec, "options": entry.options}
		}
	}
	delete(source.doc.value, "plugin")
	source.doc.value["plugins"] = append([]any{}, edit(append(legacy, native...))...)
	acctSaveConfig(source.file, source.doc)
}

func (r *acctRuntime) pluginsKind() *acctAdapter {
	const key = "switches"
	file := filepath.Join(r.dir, "plugin-switches.json")
	files := acctTree{[]string{filepath.Join(r.code, "plugins"), filepath.Join(r.code, "plugin")}, nil, func(name string) bool {
		return !strings.HasPrefix(name, ".") && !strings.Contains(name, "..") && acctPluginFile.MatchString(name)
	}}
	items := func() (out acctItems) {
		if item := acctReadSwitches(file).item(); item != nil {
			out.set(key, item)
		}
		for _, source := range r.pluginSources() {
			for _, entry := range source.entries {
				if acctPortablePlugin(entry.spec) {
					out.set(acctKey("ref", entry.spec), acctJSONItem(map[string]any{"ref": entry.spec}))
				}
			}
		}
		return out
	}
	a := files.adapter("plugins")
	own := func(at string) bool { return at == key || strings.HasPrefix(at, "ref/") }
	a.titleOf = nil
	a.list = func() acctListing {
		tree, complete := files.scan()
		out := acctGlobal(items(), tree...)
		out.scopes["global"] = complete
		return out
	}
	a.read = func(at string) (*syncItem, string) {
		if own(at) {
			return acctLibraryRead(items(), at)
		}
		return files.read(at)
	}
	a.print = func() string { return fmt.Sprint(a.list(), acctStamp(file)) }
	a.snapshot = func(dir string) {
		files.snapshot(filepath.Join(dir, "files"))
		acctLibrarySnapshot(dir, items())
	}
	a.merge = func(m acctMerge) acctMerged {
		if m.key == key {
			return acctMergeLibrary(m, "disabled")
		}
		if m.local.item == nil || m.remote.item != nil && !m.localWins() {
			return acctMerged{take: "remote"}
		}
		return acctMerged{take: "local"}
	}
	switches := func(op acctOp) acctResult {
		var next []string
		if op.item != nil {
			list, ok := acctItemObject(op.item)["disabled"].([]any)
			for _, v := range list {
				name, _ := v.(string)
				if !acctPortableSwitch(name) || len(next) > 0 && !acctBefore(next[len(next)-1], name) {
					ok = false
				}
				next = append(next, name)
			}
			if !ok || len(acctItemObject(op.item)) != 1 {
				acctMissing("Invalid synced plugin switches")
			}
		}
		current := acctReadSwitches(file)
		if !acctSame(acctItemRevision(current.item()), op.expected) {
			return acctResultOf(op.key, "changed", "")
		}
		_, names := current.split()
		names = append(names, next...)
		slices.SortFunc(names, acctCollate)
		acctReplace(file, acctPretty(struct {
			Version  int      `json:"version"`
			Disabled []string `json:"disabled"`
			SyncSet  bool     `json:"syncSet,omitempty"`
		}{1, append([]string{}, names...), op.item != nil && len(next) == 0}), 0644)
		r.consult("plugin-switches", nil)
		if op.item == nil {
			return acctApplied(op.key, nil)
		}
		return acctApplied(op.key, acctItemRevision(acctSwitchItem(next)))
	}
	reference := func(op acctOp) acctResult {
		parts := acctExact(op.key)
		ok := len(parts) == 2 && acctPortablePlugin(parts[1])
		if ok && op.item != nil {
			m := acctItemObject(op.item)
			ok = m["ref"] == parts[1] && len(m) == 1
		}
		if !ok {
			return acctResultOf(op.key, "rejected", "Invalid or machine-bound plugin ref")
		}
		ref := parts[1]
		revision := acctItemRevision(acctJSONItem(map[string]any{"ref": ref}))
		sources := r.pluginSources()
		found, options := false, false
		for _, source := range sources {
			for _, entry := range source.entries {
				if entry.spec == ref {
					found, options = true, options || len(entry.options) > 0
				}
			}
		}
		if found != (op.expected != nil) || found && *op.expected != *revision {
			return acctResultOf(op.key, "changed", "")
		}
		if op.item == nil {
			if options {
				return acctResultOf(op.key, "deferred", "This plugin has machine-local options")
			}
			for i := range sources {
				if slices.ContainsFunc(sources[i].entries, func(e acctPluginEntry) bool { return e.spec == ref }) {
					sources[i].edit(func(rows []any) []any {
						return slices.DeleteFunc(rows, func(v any) bool { return acctPluginOf(v).spec == ref })
					})
				}
			}
			return acctApplied(op.key, nil)
		}
		if !found {
			target := acctPluginSource{file: filepath.Join(r.code, "opencode.json"), doc: acctDocument{value: map[string]any{}}}
			if len(sources) > 0 {
				target = sources[0]
			}
			if i := slices.IndexFunc(sources, func(s acctPluginSource) bool { return len(s.entries) > 0 }); i > 0 {
				target = sources[i]
			}
			target.edit(func(rows []any) []any { return append(rows, ref) })
		}
		return acctApplied(op.key, revision)
	}
	a.apply = func(ops []acctOp) (out []acctResult) {
		rest := []acctOp{}
		for _, op := range ops {
			switch {
			case op.scope != "global":
				out = append(out, acctResultOf(op.key, "rejected", "Invalid plugin scope"))
			case op.key == key:
				out = append(out, switches(op))
			case own(op.key):
				out = append(out, reference(op))
			default:
				rest = append(rest, op)
			}
		}
		for _, op := range rest {
			out = append(out, files.put(op))
		}
		return out
	}
	return a
}

// installed-sources.ts and installed-skill-files.ts.
type acctInstalled struct {
	folder, id, digest, source string
}
type acctSkills struct {
	items     acctItems
	protected map[string]bool
	targets   map[string]acctInstalled
}

func (r *acctRuntime) skillRecords() (rows []any) {
	raw := acctOptional(filepath.Join(r.dir, configInstalledFile))
	if raw == nil {
		return []any{}
	}
	v, _ := acctParse(raw)
	m, _ := v.(map[string]any)
	rows, ok := m["entries"].([]any)
	if !ok || m["version"] != float64(1) {
		acctMissing("Invalid installed skill provenance")
	}
	for _, row := range rows {
		for _, name := range []string{"skillName", "sourceId", "skillDir"} {
			if v, _ := acctOwn(row, name); !acctFilled(v) {
				acctMissing("Invalid installed skill provenance entry")
			}
		}
	}
	return rows
}

func (r *acctRuntime) saveSkillRecords(rows []any) {
	acctWrite(filepath.Join(r.dir, configInstalledFile), acctIndented(struct {
		Version int   `json:"version"`
		Entries []any `json:"entries"`
	}{1, append([]any{}, rows...)}))
}

func acctSkillID(folder string) string {
	file := filepath.Join(folder, configInstalledMark)
	stat := acctLstat(file)
	if stat == nil {
		return ""
	}
	if !stat.Mode().IsRegular() || stat.Size() > 64 {
		acctMissing("Invalid installed skill marker")
	}
	return string(acctMust(os.ReadFile(file)))
}

func acctSkillDigest(folder string) string {
	dir := acctMust(os.Open(folder))
	defer dir.Close()
	return acctMust(configInstalledDigest(dir))
}

func (r *acctRuntime) restoreSkill(root, entry string, active map[string]bool) bool {
	found := acctSkillStage.FindStringSubmatch(entry)
	if found == nil {
		return false
	}
	if id := acctSkillID(filepath.Join(root, entry)); id == "" || !active[id] {
		return false
	}
	raw, err := base64.RawURLEncoding.DecodeString(found[1])
	name := string(raw)
	if err != nil || name == "" || name[0] == '.' || strings.ContainsAny(name, "\\/\x00:") {
		acctMissing("Invalid staged skill directory name")
	}
	if acctLstat(filepath.Join(root, name)) != nil {
		acctMissing("Could not restore a staged skill because the original folder is occupied")
	}
	if err := os.Rename(filepath.Join(root, entry), filepath.Join(root, name)); err != nil {
		panic(err)
	}
	return true
}

func acctSkillRef(v any, name string) *syncItem {
	m, ok := v.(map[string]any)
	text := func(key string) string { s, _ := m[key].(string); return s }
	if !ok || len(m) != 4 || strings.Contains(text("ref"), "#") || !acctPortableRepo(text("ref")) || !acctCommitHash.MatchString(text("commit")) {
		return nil
	}
	if ref, found := m["sourceRef"]; !found || ref != nil && (!acctGitRevision.MatchString(text("sourceRef")) || strings.Contains(text("sourceRef"), "..")) {
		return nil
	}
	parts := strings.Split(text("skillDir"), "/")
	for _, part := range parts {
		if !acctSafeName(part) || part[0] == '-' {
			return nil
		}
	}
	if parts[len(parts)-1] != name {
		return nil
	}
	return acctJSONItem(m)
}

func (r *acctRuntime) installedSkills(roots []string) acctSkills {
	out := acctSkills{protected: map[string]bool{}, targets: map[string]acctInstalled{}}
	rows := r.skillRecords()
	text := func(row any, key string) string { v, _ := acctOwn(row, key); s, _ := v.(string); return s }
	active, folders := map[string]bool{}, map[string]string{}
	for _, row := range rows {
		if id := text(row, "installationId"); id != "" {
			active[id] = true
		}
	}
	for _, root := range roots {
		stat := acctLstat(root)
		if stat == nil {
			continue
		}
		if !stat.IsDir() {
			acctMissing("Skill root is not a directory")
		}
		for _, entry := range acctMust(os.ReadDir(root)) {
			if entry.IsDir() {
				r.restoreSkill(root, entry.Name(), active)
			}
		}
		for _, entry := range acctMust(os.ReadDir(root)) {
			if !entry.IsDir() || !acctSkillName.MatchString(entry.Name()) {
				continue
			}
			folder := filepath.Join(root, entry.Name())
			id := acctSkillID(folder)
			if id == "" {
				continue
			}
			out.protected[entry.Name()] = true
			if folders[id] != "" {
				acctMissing("Two skill folders have the same installation marker")
			}
			folders[id] = folder
		}
	}
	for _, row := range rows {
		name := strings.TrimSpace(text(row, "skillName"))
		if !acctSkillName.MatchString(name) || text(row, "scope") == "project" {
			continue
		}
		out.protected[name] = true
		id := text(row, "installationId")
		digest, known := acctOwn(row, "contentDigest")
		source, sourced := acctOwn(row, "sourceRef")
		_, hashed := digest.(string)
		from, ok := source.(string)
		if folders[id] == "" || id == "" || !known || !hashed {
			continue
		}
		if held, found := out.targets[name]; found && held.folder != folders[id] {
			acctMissing("Ambiguous installed skill directory")
		}
		if !sourced || !ok || strings.Count(from, "#") > 1 {
			continue
		}
		ref, revision, pinned := strings.Cut(from, "#")
		value := map[string]any{"ref": ref, "sourceRef": nil, "skillDir": text(row, "skillDir"), "commit": text(row, "commit")}
		if pinned {
			value["sourceRef"] = revision
		}
		if item := acctSkillRef(value, name); item != nil {
			out.items.set(acctKey(name), item)
			out.targets[name] = acctInstalled{folders[id], id, digest.(string), text(row, "sourceId")}
		}
	}
	return out
}

func (r *acctRuntime) skillsKind() *acctAdapter {
	agents := filepath.Join(r.home, ".agents", "skills")
	roots := []string{filepath.Join(r.code, "skills"), filepath.Join(r.code, "skill"), agents}
	files := acctTree{roots, nil, func(name string) bool {
		first, rest, _ := strings.Cut(name, "/")
		return rest != "" && acctSkillName.MatchString(first)
	}}
	nameOf := func(key string) (name string, file bool) {
		parts := acctParts(key)
		return parts[0], len(parts) > 1
	}
	a := files.adapter("skills")
	a.titleOf = nil
	loose := func(protected map[string]bool) (out []acctLocal, complete bool) {
		tree, complete := files.scan()
		for _, item := range tree {
			if name, _ := nameOf(item.key); !protected[name] {
				out = append(out, item)
			}
		}
		return out, complete
	}
	a.list = func() acctListing {
		now := r.installedSkills(roots)
		tree, complete := loose(now.protected)
		out := acctGlobal(now.items, tree...)
		out.scopes["global"] = complete
		return out
	}
	a.read = func(key string) (*syncItem, string) {
		now := r.installedSkills(roots)
		name, file := nameOf(key)
		if !file {
			return acctLibraryRead(now.items, key)
		}
		if now.protected[name] {
			acctMissing("Installed skill files do not sync")
		}
		return files.read(key)
	}
	a.print = func() string {
		return files.print() + acctStamp(filepath.Join(r.dir, configInstalledFile))
	}
	a.snapshot = func(dir string) {
		now := r.installedSkills(roots)
		tree, _ := loose(now.protected)
		for _, row := range tree {
			item, _ := files.read(row.key)
			now.items.set(row.key, item)
		}
		acctLibrarySnapshot(dir, now.items)
	}
	apply := func(op acctOp) acctResult {
		name, file := nameOf(op.key)
		if !acctSkillName.MatchString(name) || op.scope != "global" {
			return acctResultOf(op.key, "rejected", "Invalid skill key")
		}
		now := r.installedSkills(roots)
		if file {
			if now.protected[name] {
				return acctResultOf(op.key, "deferred", "This machine has an installed skill with that name")
			}
			return files.put(op)
		}
		current := now.items.m[op.key]
		target, held := now.targets[name]
		occupied := 0
		for _, root := range roots {
			if acctLstat(filepath.Join(root, name)) != nil {
				occupied++
			}
		}
		if now.protected[name] && current == nil && occupied > 0 {
			return acctResultOf(op.key, "deferred", configHeldRecord)
		}
		if !acctSame(acctItemRevision(current), op.expected) {
			return acctResultOf(op.key, "changed", "")
		}
		unchanged := func(folder string) (same bool) {
			if !held {
				return acctLstat(folder) == nil
			}
			if folder != target.folder || filepath.Base(folder) != name {
				return false
			}
			acctTry(func() { same = acctSkillID(folder) == target.id && acctSkillDigest(folder) == target.digest })
			return same
		}
		if held && !unchanged(target.folder) {
			return acctResultOf(op.key, "deferred", configHeldEdits)
		}
		if op.item == nil {
			if held {
				r.removeSkill(name, target.folder)
			}
			return acctApplied(op.key, nil)
		}
		v := acctItemObject(op.item)
		if acctSkillRef(v, path.Base(fmt.Sprint(v["skillDir"]))) == nil {
			acctMissing("Invalid synced skill")
		}
		if acctSkillRef(v, name) == nil || acctKey(name) != op.key {
			return acctResultOf(op.key, "rejected", "Skill source does not match its key")
		}
		if spare := occupied; spare > 0 && (current == nil || spare > 1) {
			return acctResultOf(op.key, "deferred", configHeldLocal)
		}
		folder, kind := filepath.Join(roots[0], name), "opencode"
		if held {
			folder = target.folder
			if filepath.Dir(folder) == agents {
				kind = "agents"
			}
		}
		source := "direct"
		if held {
			source = target.source
		}
		if f := acctTry(func() { r.installSkill(name, folder, kind, source, v, unchanged) }); f != nil {
			return acctResultOf(op.key, "deferred", configHeldInstall)
		}
		return acctApplied(op.key, acctItemRevision(op.item))
	}
	a.apply = func(ops []acctOp) (out []acctResult) {
		for _, op := range ops {
			out = append(out, apply(op))
		}
		return out
	}
	return a
}

func acctUUID() string {
	raw := pageRandom(16)
	raw[6], raw[8] = raw[6]&0x0f|0x40, raw[8]&0x3f|0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", raw[:4], raw[4:6], raw[6:8], raw[8:10], raw[10:])
}

// Aside first, then the record, then the files: a crash leaves the whole skill or none.
func (r *acctRuntime) removeSkill(name, folder string) {
	hidden := filepath.Join(filepath.Dir(folder), ".skill-deleted-"+acctUUID()+"-"+page64([]byte(filepath.Base(folder))))
	if err := os.Rename(folder, hidden); err != nil {
		panic(err)
	}
	if f := acctTry(func() {
		r.saveSkillRecords(slices.DeleteFunc(r.skillRecords(), func(row any) bool {
			held, _ := acctOwn(row, "skillName")
			scope, _ := acctOwn(row, "scope")
			return strings.TrimSpace(held.(string)) == name && scope != "project"
		}))
	}); f != nil {
		os.Rename(hidden, folder)
		panic(f)
	}
	os.RemoveAll(hidden)
}

// runGit without a terminal to ask at.
func (r *acctRuntime) git(dir string, limit time.Duration, args ...string) (out string) {
	r.await(func() {
		ctx, cancel := context.WithTimeout(context.Background(), limit)
		defer cancel()
		cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
		cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "LC_ALL=C")
		raw, err := cmd.Output()
		if out = string(raw); err != nil {
			panic(err)
		}
	})
	return out
}

var acctGlob = regexp.MustCompile(`[\\*?\[]`)

// install.ts with a commit: one folder of one commit, whole or not at all.
func (r *acctRuntime) installSkill(name, folder, kind, source string, ref map[string]any, unchanged func(string) bool) {
	repo, dir, commit := ref["ref"].(string), ref["skillDir"].(string), ref["commit"].(string)
	url := "https://github.com/" + strings.TrimSuffix(repo, ".git") + ".git"
	if at, ok := strings.CutPrefix(repo, "https://"); ok {
		url = "https://" + strings.TrimSuffix(at, ".git") + ".git"
	} else if at, ok := strings.CutPrefix(repo, "git@"); ok {
		url = "https://" + strings.TrimSuffix(strings.Replace(at, ":", "/", 1), ".git") + ".git"
	}
	temp := acctMust(os.MkdirTemp("", "openchamber-skills-install-"))
	defer os.RemoveAll(temp)
	format := []string{"init"}
	if len(commit) == 64 {
		format = append(format, "--object-format=sha256")
	}
	r.git(temp, 15*time.Second, format...)
	r.git(temp, 90*time.Second, "fetch", "--depth=1", "--", url, commit)
	r.git(temp, 15*time.Second, "sparse-checkout", "init", "--no-cone")
	r.git(temp, 30*time.Second, "sparse-checkout", "set", "/"+acctGlob.ReplaceAllString(dir, `\$0`)+"/")
	r.git(temp, 60*time.Second, "checkout", "--force", commit)
	if strings.TrimSpace(r.git(temp, 15*time.Second, "rev-parse", "HEAD")) != commit {
		acctMissing("Could not verify the skill commit")
	}
	from := temp
	for _, part := range strings.Split(dir, "/") {
		if from = filepath.Join(from, part); !acctMust(os.Lstat(from)).IsDir() {
			acctMissing("Selected skill path is not a plain directory")
		}
	}
	if stat := acctLstat(filepath.Join(from, "SKILL.md")); stat == nil || !stat.Mode().IsRegular() {
		acctMissing("SKILL.md not found in selected directory")
	}
	if err := os.MkdirAll(filepath.Dir(folder), 0777); err != nil {
		panic(err)
	}
	staging := acctMust(os.MkdirTemp(filepath.Dir(folder), ".skill-install-"))
	next, saved := filepath.Join(staging, "next"), filepath.Join(staging, "previous")
	keep := false
	defer func() {
		if !keep {
			os.RemoveAll(staging)
		}
	}()
	acctCopyPlain(from, next, true)
	id := acctUUID()
	if err := os.WriteFile(filepath.Join(next, configInstalledMark), []byte(id), 0600); err != nil {
		panic(err)
	}
	digest := acctSkillDigest(next)
	if !unchanged(folder) {
		acctMissing("Installed skill changed during checkout")
	}
	replaced := acctLstat(folder) != nil
	if replaced {
		if err := os.Rename(folder, saved); err != nil {
			panic(err)
		}
	}
	published := false
	if f := acctTry(func() {
		if err := os.Rename(next, folder); err != nil {
			panic(err)
		}
		published = true
		from := repo
		if pinned, ok := ref["sourceRef"].(string); ok {
			from += "#" + pinned
		}
		entry := map[string]any{"skillName": name, "skillDir": dir, "scope": "user", "source": kind, "commit": commit,
			"installationId": id, "contentDigest": digest, "sourceId": source, "sourceRef": from}
		rows := r.skillRecords()
		at := slices.IndexFunc(rows, func(row any) bool {
			m := row.(map[string]any)
			return strings.TrimSpace(m["skillName"].(string)) == name && m["scope"] == "user" && m["source"] == kind
		})
		if at < 0 {
			rows = append(rows, entry)
		} else {
			rows[at] = entry
		}
		r.saveSkillRecords(rows)
	}); f != nil {
		if published {
			keep = os.Rename(folder, next) != nil
		}
		if replaced && os.Rename(saved, folder) != nil {
			keep = true
		}
		panic(f)
	}
}

func acctCopyPlain(from, to string, top bool) {
	if err := os.Mkdir(to, 0777); err != nil {
		panic(err)
	}
	for _, entry := range acctMust(os.ReadDir(from)) {
		if top && entry.Name() == configInstalledMark {
			continue
		}
		a, b := filepath.Join(from, entry.Name()), filepath.Join(to, entry.Name())
		switch {
		case entry.Type()&os.ModeSymlink != 0:
			acctMissing("Symlinks are not supported in skills")
		case entry.IsDir():
			acctCopyPlain(a, b, false)
		case entry.Type().IsRegular():
			in := acctMust(os.Open(a))
			mode := acctMust(in.Stat()).Mode().Perm()
			out, err := os.OpenFile(b, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
			if err == nil {
				_, err = io.Copy(out, in)
				err = errors.Join(err, out.Chmod(mode), out.Close())
			}
			in.Close()
			if err != nil {
				panic(err)
			}
		}
	}
}

// What only the rest of the server can do or knows. It answers through the
// internal call "answer"; no answer in time counts as none.
func (r *acctRuntime) consult(op string, value any) any {
	return r.consultFor(30*time.Second, op, value)
}

func (r *acctRuntime) consultFor(wait time.Duration, op string, value any) (out any) {
	r.asked++
	id := r.asked
	done := make(chan any, 1)
	if r.asks == nil {
		r.asks = map[int]chan any{}
	}
	r.asks[id] = done
	r.tell("ask", map[string]any{"id": id, "op": op, "value": value})
	r.await(func() {
		select {
		case out = <-done:
		case <-time.After(wait):
		}
	})
	delete(r.asks, id)
	return out
}

func (r *acctRuntime) answered(raw []byte) {
	var q struct {
		ID    int `json:"id"`
		Value any `json:"value"`
	}
	if json.Unmarshal(raw, &q) == nil && r.asks[q.ID] != nil {
		r.asks[q.ID] <- q.Value
		delete(r.asks, q.ID)
	}
}
