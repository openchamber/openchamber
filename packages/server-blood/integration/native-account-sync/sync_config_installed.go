package main

import (
	"bytes"
	"cmp"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"syscall"
	"unicode/utf16"
	"unicode/utf8"

	"ocplace/plat"
)

// Skills installed from a catalog, in the format of web's installed-sources.ts
// and installed-skill-files.ts. The account gets the repository, folder and
// commit of such a skill, never its files or the local record.
const configInstalledFile = "skills-installed-sources.json"
const configInstalledMark = ".openchamber-installed"

// The reasons web shows for the same refusals.
const (
	configHeldOptions = "This plugin has machine-local options"
	configHeldName    = "This machine has an installed skill with that name"
	configHeldRecord  = "This installed skill has no portable commit record"
	configHeldEdits   = "Installed skill has local file edits"
	configHeldLocal   = "A local skill already has that name"
	configHeldInstall = "Could not install the synced skill commit"
	configHeldUnread  = "The store holding this item could not be read"
)

type configInstalledSkill struct{ folder, id, digest string }

type configInstalled struct {
	raw       []byte
	entries   []json.RawMessage
	from, to  int
	protected map[string]bool
	// Installed in the home folder, which this process cannot see.
	unread map[string]bool
	skills map[string]configInstalledSkill
}

type configInstalledEntry struct {
	name, id, digest string
	project          bool
	fields           syncMap
}

var configInstalledStage = regexp.MustCompile(`^\.skill-deleted-[a-f0-9-]{36}-(.+)$`)
var configRepository = regexp.MustCompile(`^(?:https://[A-Za-z0-9.-]+(?::[0-9]+)?/|git@[A-Za-z0-9.-]+:)?[A-Za-z0-9._-]+(?:/[A-Za-z0-9._-]+)+$`)
var configRevision = regexp.MustCompile(`^[A-Za-z0-9._/][A-Za-z0-9._/-]*$`)
var configCommit = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)

func configInstalledParse(raw []byte) (*configInstalled, []configInstalledEntry, error) {
	c := &configInstalled{raw: raw, protected: map[string]bool{}, unread: map[string]bool{}, skills: map[string]configInstalledSkill{}}
	if raw == nil {
		return c, nil, nil
	}
	if !json.Valid(raw) || !utf8.Valid(raw) {
		return nil, nil, accountUnavailable
	}
	root, err := configDecode(raw)
	if err != nil {
		return nil, nil, err
	}
	list := root.fields["entries"]
	if root.fields["version"] == nil || root.fields["version"].value != float64(1) || list == nil || json.Unmarshal(raw[list.start:list.end], &c.entries) != nil || c.entries == nil {
		return nil, nil, accountUnavailable
	}
	c.from, c.to = list.start, list.end
	entries := []configInstalledEntry{}
	for _, row := range c.entries {
		var fields syncMap
		if json.Unmarshal(row, &fields) != nil {
			return nil, nil, accountUnavailable
		}
		for _, name := range []string{"skillName", "sourceId", "skillDir"} {
			if s, ok := fields[name].(string); !ok || strings.TrimSpace(s) == "" {
				return nil, nil, accountUnavailable
			}
		}
		e := configInstalledEntry{name: strings.TrimSpace(fields["skillName"].(string)), project: fields["scope"] == "project", fields: fields}
		e.id, _ = fields["installationId"].(string)
		e.digest, _ = fields["contentDigest"].(string)
		entries = append(entries, e)
	}
	return c, entries, nil
}

// Nil when the record does not name a commit another machine can fetch.
func (e *configInstalledEntry) item() *syncItem {
	source, ok := e.fields["sourceRef"].(string)
	if _, digest := e.fields["contentDigest"].(string); !ok || !digest || e.id == "" {
		return nil
	}
	ref, revision, named := strings.Cut(source, "#")
	value := syncMap{"ref": ref, "sourceRef": nil, "skillDir": e.fields["skillDir"], "commit": e.fields["commit"]}
	if named {
		value["sourceRef"] = revision
	}
	item := &syncItem{syncJSON(value), "application/json", syncMap{}}
	if !configInstalledValid(e.name, item) {
		return nil
	}
	return item
}

func configInstalledValid(key string, item *syncItem) bool {
	if !configSkill.MatchString(key) {
		return false
	}
	if item == nil {
		return true
	}
	var v struct {
		Commit    string  `json:"commit"`
		Ref       string  `json:"ref"`
		SkillDir  string  `json:"skillDir"`
		SourceRef *string `json:"sourceRef"`
	}
	if item.ContentType != "application/json" || item.Meta == nil || len(item.Meta) != 0 || json.Unmarshal(item.Body, &v) != nil ||
		!bytes.Equal(item.Body, syncJSON(v)) || !configRepository.MatchString(v.Ref) || strings.Contains(v.Ref, "..") || !configCommit.MatchString(v.Commit) ||
		v.SourceRef != nil && (!configRevision.MatchString(*v.SourceRef) || strings.Contains(*v.SourceRef, "..")) {
		return false
	}
	parts := strings.Split(v.SkillDir, "/")
	for _, part := range parts {
		if part == "" || part[0] == '.' || part[0] == '-' || configBadPart.MatchString(part) {
			return false
		}
	}
	return parts[len(parts)-1] == key
}

func configInstalledID(dir *os.File) (string, error) {
	f, err := syncOpenAt(dir, configInstalledMark, syscall.O_RDONLY)
	if errors.Is(err, syscall.ENOENT) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Size() > 64 {
		return "", accountUnavailable
	}
	id, err := io.ReadAll(io.LimitReader(f, 65))
	return string(id), err
}

func (c *configSync) readInstalled() error {
	raw, _, err := configReadFile(c.p.t.profile, configInstalledFile, 0)
	if err != nil {
		return err
	}
	list, entries, err := configInstalledParse(raw)
	if err != nil {
		return err
	}
	c.installed = list
	active := map[string]bool{}
	for _, e := range entries {
		if e.id != "" {
			active[e.id] = true
		}
	}
	folders := map[string]string{}
	for _, base := range configTrees["skills"] {
		if err = c.installedFolders(base, active, folders); err != nil {
			return err
		}
	}
	for _, e := range entries {
		if e.project || !configSkill.MatchString(e.name) {
			continue
		}
		list.protected[e.name] = true
		item := e.item()
		folder := folders[e.id]
		if folder == "" {
			if item != nil && e.fields["source"] == "agents" {
				list.unread[e.name] = true
			}
			continue
		}
		if _, digest := e.fields["contentDigest"].(string); !digest {
			continue
		}
		if old, ok := list.skills[e.name]; ok && old.folder != folder {
			return accountUnavailable
		}
		if item != nil {
			list.skills[e.name] = configInstalledSkill{folder, e.id, e.digest}
			c.items[e.name] = item
		}
	}
	for name := range list.skills {
		delete(list.unread, name)
	}
	return nil
}

func (c *configSync) installedFolders(base string, active map[string]bool, folders map[string]string) error {
	root, err := c.child(c.dir, base, false)
	if errors.Is(err, syscall.ENOENT) {
		return nil
	}
	if err != nil {
		return err
	}
	defer root.Close()
	names, err := root.Readdirnames(c.entries + 1)
	if err != nil && err != io.EOF || len(names) > c.entries {
		return accountUnavailable
	}
	for _, name := range names {
		staged := configInstalledStage.FindStringSubmatch(name)
		if staged == nil && !configSkill.MatchString(name) {
			continue
		}
		dir, err := syncOpenAt(root, name, syscall.O_DIRECTORY)
		if err != nil {
			// The walk decides what a file or a link means here.
			continue
		}
		id, err := configInstalledID(dir)
		dir.Close()
		if staged != nil {
			// A delete stopped before its record was removed.
			if err != nil || !active[id] {
				continue
			}
			plain, e := base64.RawURLEncoding.DecodeString(staged[1])
			name = string(plain)
			if e != nil || !configSkill.MatchString(name) || c.check() != nil || configRename(root, staged[0], name) != nil {
				return accountUnavailable
			}
		}
		if err != nil {
			return err
		}
		if id == "" {
			continue
		}
		if folders[id] != "" {
			return accountUnavailable
		}
		folders[id] = base + "/" + name
		c.installed.protected[name] = true
	}
	return nil
}

// Never replaces: an occupied name means the folder is not ours to move.
func configRename(dir *os.File, from, to string) error {
	const path = 0x200000 // O_PATH, which also finds a link or an unreadable folder
	if f, err := syncOpenAt(dir, to, path); !errors.Is(err, syscall.ENOENT) {
		if err == nil {
			f.Close()
		}
		return syncChanged
	}
	if err := plat.Renameat(int(dir.Fd()), from, int(dir.Fd()), to); err != nil {
		return err
	}
	return dir.Sync()
}

// The digest web wrote when it installed the folder.
func configInstalledDigest(dir *os.File) (string, error) {
	hash := sha256.New()
	budget := 10000
	var walk func(*os.File, string, int) error
	walk = func(dir *os.File, prefix string, depth int) error {
		names, err := dir.Readdirnames(budget + 1)
		if err != nil && err != io.EOF {
			return err
		}
		if budget -= len(names); budget < 0 || depth > 64 {
			return accountUnavailable
		}
		slices.SortFunc(names, func(a, b string) int {
			return cmp.Or(slices.Compare(utf16.Encode([]rune(a)), utf16.Encode([]rune(b))), strings.Compare(a, b))
		})
		for _, name := range names {
			f, err := syncOpenAt(dir, name, syscall.O_RDONLY)
			if err != nil {
				return err
			}
			st, err := f.Stat()
			switch {
			case err != nil:
			case st.IsDir():
				err = walk(f, prefix+name+"/", depth+1)
			case st.Mode().IsRegular():
				body := sha256.New()
				if _, err = io.Copy(body, f); err == nil {
					hash.Write(syncJSON([]any{prefix + name, st.Mode() & 0111, hex.EncodeToString(body.Sum(nil))}))
				}
			default:
				err = accountUnavailable
			}
			f.Close()
			if err != nil {
				return err
			}
		}
		return nil
	}
	if err := walk(dir, "", 0); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func (c *configSync) installedClean(s configInstalledSkill) bool {
	base, name, _ := strings.Cut(s.folder, "/")
	root, err := c.child(c.dir, base, false)
	if err != nil {
		return false
	}
	defer root.Close()
	dir, err := syncOpenAt(root, name, syscall.O_DIRECTORY)
	if err != nil {
		return false
	}
	defer dir.Close()
	id, err := configInstalledID(dir)
	if err != nil || id != s.id {
		return false
	}
	digest, err := configInstalledDigest(dir)
	return err == nil && digest == s.digest
}

// What this machine will not do with a remote change. The round leaves such an
// item as it is on both sides and shows the reason.
func (c *configSync) holds(remote syncListing) (held, unread syncMap) {
	held, unread = syncMap{}, syncMap{}
	for key := range c.options {
		held[key] = configHeldOptions
	}
	if c.installed == nil {
		return
	}
	for name := range c.installed.unread {
		held[name], unread[name] = configHeldUnread, true
	}
	for key, next := range remote {
		name, _, file := strings.Cut(key, "/")
		local := c.items[key]
		if held[key] != nil || reflect.DeepEqual(local, next) {
			continue
		}
		if file {
			if c.installed.protected[name] {
				held[key] = configHeldName
			}
			continue
		}
		occupied := false
		for _, base := range configTrees["skills"] {
			if _, err := os.Lstat(filepath.Join(c.path, base, name)); !os.IsNotExist(err) {
				occupied = true
			}
		}
		switch {
		case local != nil && !c.installedClean(c.installed.skills[name]):
			held[key] = configHeldEdits
		case next == nil:
		case local == nil && occupied && c.installed.protected[name]:
			held[key] = configHeldRecord
		case local == nil && occupied:
			held[key] = configHeldLocal
		default:
			// The round itself downloads nothing. The managed server installs
			// the commit after it, see integration/sync-skill-install.
			held[key] = configHeldInstall
		}
	}
	return
}

// Moves the folder aside, drops its record, then deletes it, so that a crash
// leaves either the skill or nothing. Other records keep every byte.
func (c *configSync) removeInstalled(name string) error {
	s, ok := c.installed.skills[name]
	if !ok || !c.installedClean(s) {
		// Edited since the round looked. It stays and is uploaded again.
		return nil
	}
	kept := [][]byte{}
	_, entries, err := configInstalledParse(c.installed.raw)
	if err != nil {
		return err
	}
	for i, e := range entries {
		if e.name != name || e.project {
			kept = append(kept, c.installed.entries[i])
		}
	}
	var out bytes.Buffer
	out.Write(c.installed.raw[:c.installed.from])
	if len(kept) == 0 {
		out.WriteString("[]")
	} else {
		fmt.Fprintf(&out, "[\n    %s\n  ]", bytes.Join(kept, []byte(",\n    ")))
	}
	out.Write(c.installed.raw[c.installed.to:])
	base, folder, _ := strings.Cut(s.folder, "/")
	root, err := c.child(c.dir, base, false)
	if err != nil {
		return err
	}
	defer root.Close()
	var id [16]byte
	if _, err = rand.Read(id[:]); err != nil {
		return err
	}
	h := hex.EncodeToString(id[:])
	hidden := fmt.Sprintf(".skill-deleted-%s-%s-%s-%s-%s-%s", h[:8], h[8:12], h[12:16], h[16:20], h[20:], base64.RawURLEncoding.EncodeToString([]byte(folder)))
	if c.check() != nil {
		return accountUnavailable
	}
	if err = configRename(root, folder, hidden); err != nil {
		return err
	}
	_, mode, err := configReadFile(c.p.t.profile, configInstalledFile, 0)
	meta := syncMap{}
	if mode&0111 != 0 {
		meta["executable"] = true
	}
	if err == nil {
		err = c.store(c.p.t.profile, configInstalledFile, &syncItem{c.installed.raw, syncFileType, meta}, &syncItem{out.Bytes(), syncFileType, meta})
	}
	if err != nil {
		configRename(root, hidden, folder)
		return err
	}
	if c.check() == nil {
		os.RemoveAll(filepath.Join(c.path, base, hidden))
	}
	next, _, err := configInstalledParse(out.Bytes())
	if err != nil {
		return err
	}
	next.skills, next.protected = c.installed.skills, c.installed.protected
	delete(next.skills, name)
	c.installed = next
	return nil
}
