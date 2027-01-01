package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"syscall"
	"time"

	"golang.org/x/text/unicode/norm"
)

// What every kind of synced data is built from: adapters/support.ts,
// records.ts, library-store.ts and object-id.ts of account-core.
type acctPlace struct {
	device     string
	earlier    []string
	space, inc string
	staging    []byte
}

const acctJSONType = "application/json"

// How long most kinds wait for more changes before an upload.
const acctUsual = 5 * time.Second

func acctKey(parts ...string) string {
	out := []string{}
	for i, part := range parts {
		if part == "" {
			acctThrow(failCore, "invalid-input", "Logical key components are not empty")
		}
		part = strings.ReplaceAll(strings.ReplaceAll(norm.NFC.String(part), "%", "%25"), "/", "%2F")
		if i == 0 && strings.HasPrefix(part, "$") {
			part = "%24" + part[1:]
		}
		out = append(out, part)
	}
	return strings.Join(out, "/")
}

var acctEscapes = regexp.MustCompile(`^(?:[^%]|%2[45F])*$`)

func acctParts(key string) []string {
	out := strings.Split(key, "/")
	for i, part := range out {
		if !acctEscapes.MatchString(part) {
			acctThrow(failCore, "invalid-input", "Bad escape in a logical key")
		}
		out[i] = strings.NewReplacer("%24", "$", "%25", "%", "%2F", "/").Replace(part)
	}
	return out
}

// The parts of a key written the one right way, or none.
func acctExact(key string) (parts []string) {
	if acctTry(func() {
		if split := acctParts(key); acctKey(split...) == key {
			parts = split
		}
	}) != nil {
		return nil
	}
	return parts
}

func acctFileItem(raw []byte, meta map[string]any) *syncItem {
	if meta == nil {
		meta = map[string]any{}
	}
	if raw == nil {
		raw = []byte{}
	}
	return &syncItem{Body: raw, ContentType: syncFileType, Meta: meta}
}

func acctText(text string) *string { return &text }
func acctResultOf(key, result, reason string) acctResult {
	return acctResult{key: key, result: result, reason: reason}
}
func acctApplied(key string, revision *string) acctResult {
	return acctResult{key: key, result: "applied", revision: revision}
}

func acctMissing(what string) { panic(errors.New(what)) }
func acctMust[T any](v T, err error) T {
	if err != nil {
		panic(err)
	}
	return v
}

// merge/fields.ts.
func acctAlike(a, b any) bool { return bytes.Equal(acctJSON(a), acctJSON(b)) }

func acctMergeFields(base map[string]any, local map[string]any, remote map[string]any, localWins bool, sets ...string) map[string]any {
	merged, keys := map[string]any{}, map[string]bool{}
	for _, side := range []map[string]any{base, local, remote} {
		for key := range side {
			keys[key] = true
		}
	}
	same := func(a any, hasA bool, b any, hasB bool) bool { return hasA == hasB && acctAlike(a, b) }
	for key := range keys {
		b, hasB := base[key]
		l, hasL := local[key]
		v, hasV := remote[key]
		take, has := v, hasV
		switch {
		case same(l, hasL, v, hasV) || same(v, hasV, b, hasB):
			take, has = l, hasL
		case same(l, hasL, b, hasB):
		default:
			if set := ([]any)(nil); slices.Contains(sets, key) {
				if set = acctMergeSet(b, hasB, l, hasL, v, hasV); set != nil {
					take, has = set, true
					break
				}
			}
			if localWins {
				take, has = l, hasL
			}
		}
		if has {
			merged[key] = take
		}
	}
	return merged
}

func acctMergeSet(b any, hasB bool, l any, hasL bool, v any, hasV bool) []any {
	list := func(v any, has bool) ([]any, map[string]bool, bool) {
		out, ok := v.([]any)
		names := map[string]bool{}
		for _, item := range out {
			names[string(acctJSON(item))] = true
		}
		return out, names, ok || !has
	}
	_, before, okB := list(b, hasB)
	here, names, okL := list(l, hasL)
	there, others, okV := list(v, hasV)
	if !okB || !okL || !okV {
		return nil
	}
	out, seen := []any{}, map[string]bool{}
	for _, item := range append(slices.Clone(here), there...) {
		name := string(acctJSON(item))
		if before[name] && (!names[name] || !others[name]) || seen[name] {
			continue
		}
		seen[name] = true
		out = append(out, item)
	}
	return out
}

func (m acctMerge) localWins() bool {
	return acctLater(m.local.t, m.local.device, m.remote.t, m.remote.device)
}

func (m acctMerge) fields(valueOf func(*syncItem) map[string]any, sets ...string) map[string]any {
	var base map[string]any
	if m.base != nil {
		base = valueOf(m.base)
	}
	return acctMergeFields(base, valueOf(m.local.item), valueOf(m.remote.item), m.localWins(), sets...)
}

// library-store.ts: kinds that keep a few JSON documents.
func acctMergeLibrary(m acctMerge, sets ...string) acctMerged {
	if m.local.item == nil {
		return acctMerged{take: "remote"}
	}
	if m.remote.item == nil {
		return acctMerged{take: "local"}
	}
	merged := m.fields(acctItemObject, sets...)
	for _, key := range sets {
		if values, ok := merged[key].([]any); ok {
			sort.SliceStable(values, func(i, j int) bool { return acctBefore(fmt.Sprint(values[i]), fmt.Sprint(values[j])) })
		}
	}
	return acctMerged{take: "merged", item: acctJSONItem(merged)}
}

type acctItems = acctMap[*syncItem]

func acctItemRevision(item *syncItem) *string {
	if item == nil {
		return nil
	}
	return acctText(acctRevision(item.Body))
}

func acctGlobal(items acctItems, rest ...acctLocal) acctListing {
	out := acctListing{scopes: map[string]bool{"global": true}}
	for _, key := range items.keys {
		out.items = append(out.items, acctLocal{key, "global", *acctItemRevision(items.m[key])})
	}
	out.items = append(out.items, rest...)
	return out
}

func acctLibraryRead(items acctItems, key string) (*syncItem, string) {
	item := items.m[key]
	if item == nil {
		acctMissing(key + " is missing")
	}
	return item, *acctItemRevision(item)
}

func acctLibrarySnapshot(dir string, items acctItems) {
	for _, key := range items.keys {
		acctDurable(filepath.Join(dir, page64([]byte(key))+".bin"), items.m[key].Body)
	}
}

func acctLibrary(ns string, items func() acctItems) *acctAdapter {
	return &acctAdapter{ns: ns, delay: 5 * time.Second,
		scopeOf:  func(string) string { return "global" },
		list:     func() acctListing { return acctGlobal(items()) },
		read:     func(key string) (*syncItem, string) { return acctLibraryRead(items(), key) },
		snapshot: func(dir string) { acctLibrarySnapshot(dir, items()) },
	}
}

// records.ts: a revision another process cannot guess a secret from.
var acctRevisionKey = pageRandom(32)

func acctPrivate(item *syncItem) string {
	mac := hmac.New(sha256.New, acctRevisionKey)
	mac.Write(item.Body)
	return page64(mac.Sum(nil))
}

func acctRecord(v any) (*syncItem, string) {
	item := acctJSONItem(v)
	return item, acctPrivate(item)
}

func acctListedAs(key, scope string, v any) acctLocal {
	_, revision := acctRecord(v)
	return acctLocal{key, scope, revision}
}

// checkedChange. parse returns nil for a value this kind does not take. proceed
// is false when the answer is already final; a nil next then means a delete.
func (op acctOp) checked(current any, parse func(any) any) (res acctResult, next any, proceed bool) {
	var before *string
	if current != nil {
		_, revision := acctRecord(current)
		before = &revision
	}
	if !acctSame(before, op.expected) {
		return acctResultOf(op.key, "changed", ""), nil, false
	}
	if op.item == nil {
		return acctApplied(op.key, nil), nil, true
	}
	invalid := acctResultOf(op.key, "rejected", "Invalid synced item")
	if op.item.ContentType != acctJSONType || len(op.item.Meta) > 0 {
		return invalid, nil, false
	}
	v, ok := acctParse(op.item.Body)
	if !ok || parse == nil {
		return invalid, nil, false
	}
	if next = parse(v); next == nil {
		return invalid, nil, false
	}
	item, revision := acctRecord(next)
	if !bytes.Equal(item.Body, op.item.Body) {
		return invalid, nil, false
	}
	return acctApplied(op.key, &revision), next, true
}

// One failed item never stops the others.
func acctEach(ops []acctOp, reason string, apply func(acctOp) acctResult) []acctResult {
	out := []acctResult{}
	for _, op := range ops {
		var res acctResult
		if f := acctTry(func() { res = apply(op) }); f != nil {
			res = acctResultOf(op.key, "deferred", reason)
		}
		out = append(out, res)
	}
	return out
}

func acctStamp(file string) string {
	stat, err := os.Stat(file)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%d:%d:%d", stat.ModTime().UnixNano(), stat.Size(), stat.Mode())
}
func acctStamps(files ...string) string {
	out := ""
	for _, file := range files {
		out += acctStamp(file) + "\n"
	}
	return out
}

// writeFileAtomic of main without privateFile: the mode of the file stays.
func acctReplace(file string, raw []byte, mode os.FileMode) {
	target := file
	if real, err := filepath.EvalSymlinks(file); err == nil {
		target = real
	}
	// A file keeps its mode. A new one gets what the umask leaves.
	stat, err := os.Stat(target)
	if err == nil {
		mode = stat.Mode().Perm()
	}
	acctWriteFile(target, raw, mode, err == nil)
}

func acctWriteUser(file string, raw []byte, mode os.FileMode) { acctWriteFile(file, raw, mode, false) }

func acctWriteFile(file string, raw []byte, mode os.FileMode, exact bool) {
	if err := os.MkdirAll(filepath.Dir(file), 0777); err != nil {
		panic(err)
	}
	temp := file + ".tmp-" + page64(pageRandom(12))
	out, err := os.OpenFile(temp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		panic(err)
	}
	defer os.Remove(temp)
	_, err = out.Write(raw)
	if exact {
		err = errors.Join(err, out.Chmod(mode))
	}
	err = errors.Join(err, out.Sync(), out.Close())
	if err == nil {
		err = os.Rename(temp, file)
	}
	if err != nil {
		panic(err)
	}
}

// createFileTreeAdapter: a folder whose files are the items.
type acctTree struct {
	roots   []string // the first one takes new files
	prefix  []string
	include func(string) bool
}

var acctReservedName = regexp.MustCompile(`(?i)^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)`)

func acctSafeName(part string) bool {
	return part != "" && part[0] != '.' && !strings.ContainsAny(part, "\\/\x00:<>\"|?*") && !strings.HasSuffix(part, ".") && !strings.HasSuffix(part, " ") &&
		!acctReservedName.MatchString(part)
}

func (t acctTree) relative(key string) string {
	parts := acctExact(key)
	if len(parts) <= len(t.prefix) || !slices.Equal(parts[:len(t.prefix)], t.prefix) {
		return ""
	}
	files := parts[len(t.prefix):]
	for _, part := range files {
		if !acctSafeName(part) {
			return ""
		}
	}
	if name := strings.Join(files, "/"); t.include(name) {
		return name
	}
	return ""
}

type acctTarget struct {
	file string
	stat os.FileInfo
}

func acctLstat(file string) os.FileInfo {
	stat, err := os.Lstat(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return acctMust(stat, err)
}

func (t acctTree) targets(relative string) (out []acctTarget) {
	for _, file := range t.roots {
		for _, part := range strings.Split(relative, "/") {
			stat := acctLstat(file)
			if stat != nil && !stat.IsDir() {
				acctMissing("Sync path is not a directory")
			}
			next := filepath.Join(file, part)
			if stat != nil && !norm.NFC.IsNormalString(part) || stat != nil && len(part) != len([]rune(part)) && acctLstat(next) == nil {
				names := []string{}
				for _, entry := range acctMust(os.ReadDir(file)) {
					if norm.NFC.String(entry.Name()) == part {
						names = append(names, entry.Name())
					}
				}
				if len(names) > 1 {
					acctMissing("Several files share a normalized sync name")
				}
				if len(names) == 1 {
					next = filepath.Join(file, names[0])
				}
			}
			file = next
		}
		stat := acctLstat(file)
		if stat == nil {
			continue
		}
		if !stat.Mode().IsRegular() {
			acctMissing("Sync path is not a regular file")
		}
		out = append(out, acctTarget{file, stat})
	}
	return out
}

func acctWalk(root, relative string, visit func(name string, link bool)) {
	for _, entry := range acctMust(os.ReadDir(filepath.Join(root, relative))) {
		if !acctSafeName(entry.Name()) || strings.Contains(entry.Name(), ".tmp-") {
			continue
		}
		child := entry.Name()
		if relative != "" {
			child = relative + "/" + child
		}
		if entry.IsDir() {
			acctWalk(root, child, visit)
		} else {
			visit(child, !entry.Type().IsRegular())
		}
	}
}

func (t acctTree) scan() (items []acctLocal, complete bool) {
	complete = true
	seen := map[string]bool{}
	for _, root := range t.roots {
		stat := acctLstat(root)
		if stat == nil {
			continue
		}
		if !stat.IsDir() {
			acctMissing("Sync folder is not a directory")
		}
		acctWalk(root, "", func(name string, link bool) {
			if link {
				complete = false
				return
			}
			if !t.include(name) {
				return
			}
			key := acctKey(append(slices.Clone(t.prefix), strings.Split(name, "/")...)...)
			if seen[key] {
				return
			}
			seen[key] = true
			stat := acctLstat(filepath.Join(root, name))
			if stat == nil || !stat.Mode().IsRegular() {
				acctMissing("Sync file changed during listing")
			}
			items = append(items, acctLocal{key, "global", fmt.Sprintf("%s:%d:%d:%d", root, stat.ModTime().UnixNano(), stat.Size(), stat.Mode())})
		})
	}
	return items, complete
}

func acctFileSnapshot(target acctTarget) (*syncItem, string) {
	file := acctMust(os.OpenFile(target.file, os.O_RDONLY|syscall.O_NOFOLLOW, 0))
	defer file.Close()
	raw := acctMust(io.ReadAll(io.LimitReader(file, acctItemLimit+1)))
	meta := map[string]any{}
	if target.stat.Mode()&0111 != 0 {
		meta["executable"] = true
	}
	return acctFileItem(raw, meta), acctFileRevision(raw, target.stat.Mode()&0111 != 0)
}
func acctFileRevision(raw []byte, executable bool) string {
	return acctRevision([]byte(fmt.Sprintf("%s:%v", acctRevision(raw), executable)))
}

func (t acctTree) read(key string) (*syncItem, string) {
	if name := t.relative(key); name != "" {
		if targets := t.targets(name); len(targets) > 0 {
			return acctFileSnapshot(targets[0])
		}
	}
	acctMissing(key + " disappeared")
	return nil, ""
}

func (t acctTree) put(op acctOp) acctResult {
	name := t.relative(op.key)
	if name == "" || op.scope != "global" {
		return acctResultOf(op.key, "rejected", "not a file this kind syncs")
	}
	targets := t.targets(name)
	var revision *string
	if len(targets) > 0 {
		if targets[0].stat.Size() > acctItemLimit {
			return acctResultOf(op.key, "deferred", "Local file exceeds the sync size limit")
		}
		_, now := acctFileSnapshot(targets[0])
		revision = &now
	}
	if !acctSame(revision, op.expected) {
		return acctResultOf(op.key, "changed", "")
	}
	if op.item == nil {
		if len(targets) > 1 {
			return acctResultOf(op.key, "deferred", "A second local file has the same logical key")
		}
		if len(targets) == 1 {
			if err := os.Remove(targets[0].file); err != nil {
				panic(err)
			}
		}
		return acctApplied(op.key, nil)
	}
	executable := op.item.Meta["executable"] == true
	file, mode := filepath.Join(t.roots[0], name), os.FileMode(0644)
	if executable {
		mode = 0755
	}
	if len(targets) > 0 {
		file, mode = targets[0].file, targets[0].stat.Mode()&0666
		if executable {
			mode = targets[0].stat.Mode()&0777 | 0100
		}
	}
	acctWriteFile(file, op.item.Body, mode, len(targets) > 0)
	return acctApplied(op.key, acctText(acctFileRevision(op.item.Body, executable)))
}

func (t acctTree) snapshot(dir string) {
	items, _ := t.scan()
	for _, item := range items {
		name := t.relative(item.key)
		targets := t.targets(name)
		if len(targets) == 0 {
			acctMissing("Sync file disappeared during backup")
		}
		if targets[0].stat.Size() <= acctItemLimit {
			acctDurable(filepath.Join(dir, name), acctMust(os.ReadFile(targets[0].file)))
		}
	}
}

func (t acctTree) print() string { items, whole := t.scan(); return fmt.Sprint(items, whole) }

func (t acctTree) adapter(ns string) *acctAdapter {
	return &acctAdapter{ns: ns, delay: 5 * time.Second,
		scopeOf: func(string) string { return "global" },
		titleOf: func(key string) string {
			if name := t.relative(key); name != "" {
				return name
			}
			return key
		},
		list: func() acctListing {
			items, complete := t.scan()
			return acctListing{scopes: map[string]bool{"global": complete}, items: items}
		},
		read: t.read, snapshot: t.snapshot, print: t.print,
		apply: func(ops []acctOp) []acctResult {
			out := []acctResult{}
			for _, op := range ops {
				out = append(out, t.put(op))
			}
			return out
		},
	}
}
