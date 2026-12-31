package transfer

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"ocplace/plat"
)

const (
	maxPack    = 256 << 20
	maxBytes   = 128 << 20
	maxEntries = 100000
)

type bounded struct {
	buffer bytes.Buffer
	limit  int
}

func (b *bounded) Write(p []byte) (int, error) {
	if len(p) > b.limit-b.buffer.Len() {
		return 0, errors.New("output_limit")
	}
	return b.buffer.Write(p)
}

func (j *job) git(dir string, input []byte, args ...string) ([]byte, error) {
	options := []string{"--no-pager", "--no-replace-objects", "--literal-pathspecs"}
	for _, setting := range []string{"core.hooksPath=/dev/null", "core.fsmonitor=false", "core.untrackedCache=false",
		"gc.auto=0", "maintenance.auto=false", "gc.autoDetach=false", "fetch.writeCommitGraph=false",
		"protocol.allow=never", "core.commitGraph=false", "core.useReplaceRefs=false", "core.attributesFile=/dev/null",
		"apply.ignoreWhitespace=no", "apply.whitespace=nowarn", "apply.allowOverlap=false", "core.quotePath=true"} {
		options = append(options, "-c", setting)
	}
	cmd := plat.Command(j.ctx, plat.Git, append(options, args...)...)
	cmd.Dir = dir
	// Older Git rejects --no-lazy-fetch and ignores its environment equivalent.
	// The empty protocol allowlist blocks even promisor fetches on those versions.
	cmd.Env = []string{"PATH=/usr/bin:/bin", "LANG=C", "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null",
		"GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0", "GIT_ATTR_NOSYSTEM=1", "GIT_ALLOW_PROTOCOL=",
		"GIT_NO_LAZY_FETCH=1", "GIT_CEILING_DIRECTORIES=" + filepath.Dir(dir)}
	cmd.WaitDelay = time.Second
	cmd.Stdin = bytes.NewReader(input)
	out := &bounded{limit: 64 << 20}
	if args[0] == "pack-objects" {
		out.limit = maxPack
	}
	cmd.Stdout = out
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	return out.buffer.Bytes(), nil
}

func (j *job) refs() (map[string]string, error) {
	out, err := j.git(j.Binding.Directory, nil, "for-each-ref", "--format=%(refname) %(objectname) %(symref)", j.prefix)
	if err != nil {
		return nil, err
	}
	refs := map[string]string{}
	for _, line := range strings.Split(string(out), "\n") {
		if line == "" {
			continue
		}
		fields := strings.Split(line, " ")
		if len(fields) != 3 || fields[2] != "" || !strings.HasPrefix(fields[0], j.prefix) || !oid.MatchString(fields[1]) {
			return nil, reconcile
		}
		refs[strings.TrimPrefix(fields[0], j.prefix)] = fields[1]
	}
	return refs, nil
}

// Verify the read set and mutate refs atomically. Never follow symbolic refs.
func (j *job) update(refs, changes map[string]string, branch string) error {
	var tx strings.Builder
	zero := strings.Repeat("0", len(j.result))
	for _, key := range []string{"start", "result", "applying", "applying-head", "applying-from", "applied", "applied-from", "applied-head", "changes-closed"} {
		old := refs[key]
		if old == "" {
			old = zero
		}
		name := j.prefix + key
		if next, ok := changes[key]; ok {
			fmt.Fprintf(&tx, "update %s %s %s\n", name, next, old)
		} else {
			fmt.Fprintf(&tx, "verify %s %s\n", name, old)
		}
	}
	if branch != "" {
		fmt.Fprintf(&tx, "create refs/heads/%s %s\n", branch, j.result)
	}
	_, err := j.git(j.Binding.Directory, []byte(tx.String()), "update-ref", "--no-deref", "--stdin")
	return err
}

func (j *job) receive() error {
	b := j.Binding
	format := "sha1"
	if len(b.Start) == 64 {
		format = "sha256"
	}
	top, err := j.git(b.Directory, nil, "rev-parse", "--show-toplevel")
	if err != nil || string(top) != b.Directory+"\n" {
		return invalid
	}
	objects := filepath.Join(b.Directory, ".git", "objects")
	if path, e := filepath.EvalSymlinks(objects); e != nil || path != objects {
		return invalid
	}
	if _, err = j.git(j.scratch, nil, "init", "--bare", "--template=", "--object-format="+format); err != nil {
		return err
	}
	if err = os.WriteFile(filepath.Join(j.scratch, "objects/info/alternates"), []byte(objects+"\n"), 0600); err != nil {
		return err
	}
	result, pack, err := j.Snapshot(j.ctx, b, maxPack)
	if err != nil || !oid.MatchString(result) || len(result) != len(b.Start) || len(pack) < 12 || len(pack) > maxPack || !bytes.HasPrefix(pack, []byte("PACK")) || binary.BigEndian.Uint32(pack[8:12]) > maxEntries {
		return invalid
	}
	j.result = result
	_, err = j.git(j.scratch, pack, "index-pack", "--stdin", "--strict", "--max-input-size=268435456", "--threads=1")
	if err != nil {
		return invalid
	}
	return nil
}

// An alternate can satisfy cat-file even when the sender omitted the result.
// Require the entire delta in this pack and reject unrelated objects.
func (j *job) verifyDelta(ids []byte) error {
	indexes, err := os.ReadDir(filepath.Join(j.scratch, "objects/pack"))
	if err != nil {
		return invalid
	}
	index := ""
	for _, entry := range indexes {
		if strings.HasSuffix(entry.Name(), ".idx") {
			if index != "" || !entry.Type().IsRegular() {
				return invalid
			}
			index = entry.Name()
		}
	}
	if index == "" {
		return invalid
	}
	data, err := os.ReadFile(filepath.Join(j.scratch, "objects/pack", index))
	if err != nil {
		return invalid
	}
	list, err := j.git(j.scratch, data, "show-index")
	if err != nil {
		return invalid
	}
	want := map[string]bool{}
	for _, id := range strings.Fields(string(ids)) {
		want[id] = true
	}
	for _, line := range strings.Split(strings.TrimSuffix(string(list), "\n"), "\n") {
		if line == "" {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 || !want[fields[1]] {
			return invalid
		}
		delete(want, fields[1])
	}
	if len(want) != 0 {
		return invalid
	}
	return nil
}

func (j *job) check() error {
	q := j.scratch
	kind, err := j.git(q, nil, "cat-file", "-t", j.result)
	if err != nil || string(kind) != "commit\n" {
		return invalid
	}
	if _, err = j.git(q, nil, "merge-base", "--is-ancestor", j.Binding.Start, j.result); err != nil {
		return invalid
	}
	ids, err := j.git(q, nil, "rev-list", "--objects", "--no-object-names", j.result, "--not", j.Binding.Start)
	if err != nil || bytes.Count(ids, []byte("\n")) > maxEntries {
		return invalid
	}
	if err = j.verifyDelta(ids); err != nil {
		return err
	}
	newBytes, err := j.sizes(q, ids, maxBytes)
	if err != nil {
		return err
	}
	if _, err = j.git(q, nil, "fsck", "--strict", "--no-reflogs", "--no-dangling", j.result); err != nil {
		return invalid
	}
	paths, size, err := j.diff(q, j.Binding.Start, j.result)
	if err != nil {
		return err
	}
	j.report = Report{Result: j.result, ChangedPaths: len(paths), ChangedBytes: size, NewBytes: newBytes, ChangesRoute: "open", Status: "preview"}
	return nil
}

func (j *job) sizes(dir string, ids []byte, limit int) (int, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	lines, err := j.git(dir, ids, "cat-file", "--batch-check=%(objecttype) %(objectsize)")
	if err != nil || bytes.Count(ids, []byte("\n")) != bytes.Count(lines, []byte("\n")) {
		return 0, invalid
	}
	total := 0
	for _, line := range strings.Split(strings.TrimSuffix(string(lines), "\n"), "\n") {
		kind, raw, ok := strings.Cut(line, " ")
		n, e := strconv.Atoi(raw)
		if !ok || e != nil || n < 0 || n > limit-total || (kind != "blob" && n > 4<<20) {
			return 0, errors.New("result_too_large")
		}
		total += n
	}
	return total, nil
}

type delta struct {
	path, before, after   string
	beforeExec, afterExec bool
}

var safeName = regexp.MustCompile(`^[a-zA-Z0-9._ -]+$`)

func (j *job) diff(dir, from, to string) ([]delta, int, error) {
	raw, err := j.git(dir, nil, "diff-tree", "--no-commit-id", "-r", "--raw", "--no-abbrev", "--no-renames", "-z", from, to)
	if err != nil || bytes.Count(raw, []byte{0}) > 2*maxEntries {
		return nil, 0, invalid
	}
	fields := strings.Split(string(raw), "\x00")
	var changes []delta
	var ids strings.Builder
	names := map[string]string{}
	if len(fields)%2 != 1 || fields[len(fields)-1] != "" {
		return nil, 0, invalid
	}
	for i := 0; i+1 < len(fields); i += 2 {
		info := strings.Fields(fields[i])
		path := fields[i+1]
		if len(info) != 5 || len(path) > 2048 || strings.Count(path, "/") > 31 || !oid.MatchString(info[2]) || !oid.MatchString(info[3]) {
			return nil, 0, invalid
		}
		for _, mode := range []string{strings.TrimPrefix(info[0], ":"), info[1]} {
			if mode != "100644" && mode != "100755" && mode != "000000" {
				return nil, 0, invalid
			}
		}
		prefix := ""
		for _, part := range strings.Split(path, "/") {
			lower := strings.ToLower(part)
			if !safeName.MatchString(part) || len(part) > 255 || strings.TrimRight(part, " .") != part ||
				lower == ".git" || lower == ".gitattributes" || lower == ".gitmodules" || lower == ".lfsconfig" {
				return nil, 0, invalid
			}
			prefix += "/" + part
			key := strings.ToLower(prefix)
			if prev := names[key]; prev != "" && prev != prefix {
				return nil, 0, invalid
			}
			names[key] = prefix
			if len(names) > maxEntries {
				return nil, 0, invalid
			}
		}
		for _, id := range info[2:4] {
			if strings.Trim(id, "0") != "" {
				ids.WriteString(id + "\n")
			}
		}
		changes = append(changes, delta{path, info[2], info[3], info[0] == ":100755", info[1] == "100755"})
	}
	total, err := j.sizes(dir, []byte(ids.String()), maxBytes)
	return changes, total, err
}

func (j *job) promote() error {
	// Repack only the checked reachable delta. Never copy a sender's pack wholesale.
	data, err := j.git(j.scratch, []byte(j.result+"\n^"+j.Binding.Start+"\n"), "pack-objects", "--stdout", "--revs", "--threads=1")
	if err != nil {
		return err
	}
	if _, err = j.inspect(); err != nil {
		return err
	}
	refs, err := j.refs()
	if err != nil || refs["start"] != j.Binding.Start || refs["result"] != j.old {
		return reconcile
	}
	if _, err = j.git(j.Binding.Directory, data, "index-pack", "--strict", "--stdin", "--threads=1"); err != nil {
		return err
	}
	return j.update(refs, map[string]string{"result": j.result}, "")
}
