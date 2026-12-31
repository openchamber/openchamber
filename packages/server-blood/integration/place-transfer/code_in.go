package transfer

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"ocplace/plat"
)

var badIn = errors.New("code_in_failed")
var folderName = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$`)
var folderLetter = regexp.MustCompile(`[a-zA-Z0-9]`)

// Place owns the fresh volume exclusively until the acknowledgement. It
// discards the volume on failure, including a lost reply or a killed exec.
const codeInScript = `set -eu
PATH=/usr/bin:/bin
export PATH
umask 077
cd -P -- "${1%/*}"
[ "$(pwd -P)" = "${1%/*}" ]
[ ! -L "$1" ]
if [ -e "$1" ]; then
  [ -d "$1" ]
  entries=$(find "$1" -mindepth 1 -maxdepth 1 -print -quit)
  [ -z "$entries" ]
fi
stage=$(mktemp -d "${1%/*}/.code-in.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
cd -P -- "$stage"
[ "$(pwd -P)" = "$stage" ]
git() {
  /usr/bin/env -i PATH=/usr/bin:/bin GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ATTR_NOSYSTEM=1 GIT_ALLOW_PROTOCOL= /usr/bin/git -c core.hooksPath=/dev/null -c gc.auto=0 -c maintenance.auto=false "$@"
}
format=sha1
if [ "${#2}" = 64 ]; then format=sha256; fi
git init -q --template= --object-format="$format" .
printf '%s\n' "$3" > .git/shallow
git index-pack --stdin --threads=1 --max-input-size=268435456 >/dev/null
git update-ref refs/openchamber/base "$3"
git update-ref refs/openchamber/start-index "$4"
git update-ref refs/openchamber/start "$2"
if [ -n "$5" ]; then
  git checkout -q -b "$5" "$2"
else
  git checkout -q --detach "$2"
fi
[ "$(git rev-parse --verify HEAD)" = "$2" ]
cd -P -- "${1%/*}"
mv -T -- "$stage" "$1"
trap - EXIT
printf '%s\n' "$2"`

func inArgs(b Binding, start, base, staged, branch string) []string {
	return []string{"/usr/bin/timeout", "-s", "KILL", "305", "/bin/sh", "-c", codeInScript, "sh", b.Workspace, start, base, staged, branch}
}

func validSpace(b Binding) bool {
	folder := filepath.Base(b.Workspace)
	return b.Enabled && b.Owner != "" && b.Place != "" && len(b.Lease) >= 32 && spaceID.MatchString(b.ID) &&
		b.Timeout >= 1000 && b.Timeout <= 86400000 && folderName.MatchString(folder) && folderLetter.MatchString(folder) &&
		!strings.EqualFold(folder, "node_modules") && b.Workspace == "/spaces/"+b.ID+"/"+folder
}

func IsCodeInCommand(b Binding, argv []string) bool {
	if !validSpace(b) || b.Operation != "in" || b.Start != "" || len(argv) != 13 {
		return false
	}
	for _, id := range argv[9:12] {
		if !oid.MatchString(id) || len(id) != len(argv[9]) {
			return false
		}
	}
	branch := argv[12]
	return !strings.HasPrefix(branch, "-") && !strings.ContainsAny(branch, "\x00\r\n") &&
		slices.Equal(argv, inArgs(b, argv[9], argv[10], argv[11], branch))
}

// The manager pins and serializes the standalone repository. Never write
// objects, locks or reflogs via redirected Git metadata.
func inJob(ctx context.Context, b Binding) (*job, error) {
	dir := b.Directory
	if !validSpace(b) || !filepath.IsAbs(dir) || strings.ContainsAny(dir, "\r\n") {
		return nil, badIn
	}
	if real, err := filepath.EvalSymlinks(dir); err != nil || real != dir {
		return nil, badIn
	}
	meta := filepath.Join(dir, ".git")
	err := filepath.WalkDir(meta, func(path string, d fs.DirEntry, err error) error {
		if err != nil || (!d.IsDir() && !d.Type().IsRegular()) || path == meta && !d.IsDir() {
			return badIn
		}
		switch path {
		case meta + "/commondir", meta + "/objects/info/alternates", meta + "/info/grafts":
			return badIn
		case meta + "/index":
			info, e := d.Info()
			if e != nil || info.Size() > 64<<20 {
				return badIn
			}
		}
		if strings.HasPrefix(path, meta+"/refs/openchamber/spaces/"+b.ID+"/") && !d.IsDir() {
			raw, e := read(path)
			if e != nil || !oid.MatchString(strings.TrimSuffix(string(raw), "\n")) {
				return reconcile
			}
		}
		return ctx.Err()
	})
	if err != nil {
		return nil, err
	}
	j := &job{Host: Host{Binding: b}, ctx: ctx, prefix: "refs/openchamber/spaces/" + b.ID + "/"}
	top, err := j.git(dir, nil, "rev-parse", "--show-toplevel")
	if err != nil || string(top) != dir+"\n" {
		return nil, badIn
	}
	return j, nil
}

func (j *job) line(dir string, args ...string) (string, error) {
	raw, err := j.git(dir, nil, args...)
	if err != nil {
		return "", err
	}
	return strings.TrimSuffix(string(raw), "\n"), nil
}

// Open each component relative to its pinned parent. A directory replaced
// with a link after the Git listing cannot point this read outside the tree.
func openWorking(root *os.File, name string) (*os.File, error) {
	parent := root
	for {
		part, rest, more := strings.Cut(name, "/")
		flags := syscall.O_RDONLY | plat.Safe
		if more {
			flags |= plat.Directory
		}
		fd, err := plat.Openat(int(parent.Fd()), part, flags, 0)
		if parent != root {
			parent.Close()
		}
		if err != nil {
			return nil, err
		}
		parent = os.NewFile(uintptr(fd), part)
		if !more {
			return parent, nil
		}
		name = rest
	}
}

// The shared Git runner strips HOME and global settings. Recover just the
// user's ignore file, without activating global drivers, hooks or filters.
func (j *job) ignoreFiles() ([]string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	config, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	path := filepath.Join(config, "git", "ignore")
	for _, file := range []string{filepath.Join(config, "git", "config"), filepath.Join(home, ".gitconfig"), filepath.Join(j.Binding.Directory, ".git", "config")} {
		if _, e := os.Lstat(file); errors.Is(e, os.ErrNotExist) {
			continue
		}
		raw, e := j.git(j.Binding.Directory, nil, "config", "--includes", "--file", file, "-z", "--get", "core.excludesFile")
		if e != nil {
			var exit *exec.ExitError
			if errors.As(e, &exit) && exit.ExitCode() == 1 {
				continue
			}
			return nil, e
		}
		name := strings.TrimSuffix(string(raw), "\x00")
		if strings.HasPrefix(name, "~/") {
			name = filepath.Join(home, name[2:])
		}
		if !filepath.IsAbs(name) {
			return nil, badIn
		}
		path = name
	}
	args := []string{"ls-files", "-z", "--cached", "--others", "--exclude-standard"}
	info, e := os.Lstat(path)
	if errors.Is(e, os.ErrNotExist) || path == "/dev/null" {
		return args, nil
	}
	if e != nil || !info.Mode().IsRegular() {
		return nil, badIn
	}
	return append([]string{"-c", "core.excludesFile=" + path}, args...), nil
}

// ls-files supplies the host's ignore decisions. Only regular files can enter
// the private work tree. Its Git config has no host filters or hooks.
func (j *job) copyWorking() error {
	dir := j.Binding.Directory
	args, err := j.ignoreFiles()
	if err != nil {
		return err
	}
	files, err := j.git(dir, nil, args...)
	if err != nil || bytes.Count(files, []byte{0}) > maxEntries {
		return badIn
	}
	remaining := int64(maxBytes)
	root, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer root.Close()
	for _, name := range strings.Split(string(files), "\x00") {
		if name == "" || strings.HasSuffix(name, "/") {
			continue
		}
		if !filepath.IsLocal(name) || filepath.Clean(name) != name || strings.EqualFold(strings.SplitN(name, "/", 2)[0], ".git") {
			return badIn
		}
		if err := j.ctx.Err(); err != nil {
			return err
		}
		f, err := openWorking(root, name)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			return err
		}
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() > remaining {
			f.Close()
			return badIn
		}
		data, err := io.ReadAll(io.LimitReader(f, info.Size()+1))
		f.Close()
		if err != nil || int64(len(data)) != info.Size() {
			return badIn
		}
		remaining -= info.Size()
		dst := filepath.Join(j.scratch, name)
		if os.MkdirAll(filepath.Dir(dst), 0700) != nil || os.WriteFile(dst, data, 0600|info.Mode().Perm()&0100) != nil {
			return badIn
		}
	}
	return nil
}

func (j *job) workingCommit(parent, message string) (string, error) {
	tree, err := j.line(j.scratch, "write-tree")
	if err != nil || !oid.MatchString(tree) {
		return "", badIn
	}
	id, err := j.line(j.scratch, "-c", "user.name=OpenChamber", "-c", "user.email=spaces@openchamber.invalid", "commit-tree", "--no-gpg-sign", tree, "-p", parent, "-m", message)
	if err != nil || !oid.MatchString(id) {
		return "", badIn
	}
	return id, nil
}

func (j *job) prepareIn(base string, working bool) (string, string, []byte, error) {
	q, dir := j.scratch, j.Binding.Directory
	format := "sha1"
	if len(base) == 64 {
		format = "sha256"
	}
	if _, err := j.git(q, nil, "init", "--template=", "--object-format="+format); err != nil {
		return "", "", nil, err
	}
	meta := filepath.Join(q, ".git")
	if os.WriteFile(meta+"/objects/info/alternates", []byte(dir+"/.git/objects\n"), 0600) != nil || os.WriteFile(meta+"/shallow", []byte(base+"\n"), 0600) != nil {
		return "", "", nil, badIn
	}
	staged, start := base, base
	if working {
		index, err := os.ReadFile(dir + "/.git/index")
		if err == nil {
			if len(index) > 64<<20 || os.WriteFile(meta+"/index", index, 0600) != nil {
				return "", "", nil, badIn
			}
		} else if !errors.Is(err, os.ErrNotExist) {
			return "", "", nil, err
		}
		staged, err = j.workingCommit(base, "openchamber: staged snapshot")
		if err != nil {
			return "", "", nil, err
		}
		if err = j.copyWorking(); err != nil {
			return "", "", nil, err
		}
		// Invalidate cached stat data from the original index, including
		// assume-unchanged entries, before reading the private copy.
		if err = os.Remove(meta + "/index"); err != nil && !errors.Is(err, os.ErrNotExist) {
			return "", "", nil, err
		}
		if _, err = j.git(q, nil, "add", "-f", "--all"); err != nil {
			return "", "", nil, err
		}
		start, err = j.workingCommit(staged, "openchamber: working tree snapshot")
		if err != nil {
			return "", "", nil, err
		}
	}
	ids, err := j.git(q, nil, "rev-list", "--objects", "--no-object-names", start)
	if err != nil || bytes.Count(ids, []byte("\n")) > maxEntries {
		return "", "", nil, badIn
	}
	if _, err = j.sizes(q, ids, maxBytes); err != nil {
		return "", "", nil, err
	}
	tree, err := j.git(q, nil, "ls-tree", "-rlz", start)
	if err != nil || bytes.Count(tree, []byte{0}) > maxEntries {
		return "", "", nil, badIn
	}
	remaining := maxBytes
	for _, entry := range strings.Split(string(tree), "\x00") {
		if entry == "" {
			continue
		}
		header, _, ok := strings.Cut(entry, "\t")
		fields := strings.Fields(header)
		if !ok || len(fields) != 4 || fields[1] != "blob" || fields[0] != "100644" && fields[0] != "100755" {
			return "", "", nil, badIn
		}
		size, e := strconv.Atoi(fields[3])
		if e != nil || size < 0 || size > remaining {
			return "", "", nil, badIn
		}
		remaining -= size
	}
	pack, err := j.git(q, ids, "pack-objects", "--stdout", "--threads=1", "--no-reuse-delta")
	if err != nil {
		return "", "", nil, err
	}
	if working {
		delta, e := j.git(q, []byte(start+"\n^"+base+"\n"), "pack-objects", "--stdout", "--revs", "--threads=1")
		if e != nil {
			return "", "", nil, e
		}
		if _, e = j.git(dir, delta, "index-pack", "--stdin", "--strict", "--threads=1"); e != nil {
			return "", "", nil, e
		}
	}
	return start, staged, pack, nil
}

func CodeIn(ctx context.Context, b Binding, mode string, exec ExecInside) (string, error) {
	if mode != "clean" && mode != "working" && mode != "uncommitted" {
		return "", errors.New("invalid_snapshot_mode")
	}
	if !validSpace(b) || b.Operation != "in" || b.Start != "" || exec == nil {
		return "", badIn
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(b.Timeout)*time.Millisecond)
	defer cancel()
	j, err := inJob(ctx, b)
	if err != nil {
		return "", err
	}
	base, err := j.line(b.Directory, "rev-parse", "--verify", "HEAD^{commit}")
	if err != nil || !oid.MatchString(base) {
		return "", badIn
	}
	branch, err := j.line(b.Directory, "rev-parse", "--symbolic-full-name", "HEAD")
	if err != nil {
		return "", err
	}
	if branch == "HEAD" {
		branch = ""
	} else if strings.HasPrefix(branch, "refs/heads/") {
		branch = strings.TrimPrefix(branch, "refs/heads/")
	} else {
		return "", badIn
	}
	if raw, e := j.git(b.Directory, nil, "ls-files", "--unmerged"); e != nil || len(raw) != 0 {
		return "", badIn
	}
	j.scratch, err = os.MkdirTemp("", "space-in-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(j.scratch)
	start, staged, pack, err := j.prepareIn(base, mode != "clean")
	if err != nil {
		return "", err
	}
	args := inArgs(b, start, base, staged, branch)
	if !IsCodeInCommand(b, args) {
		return "", badIn
	}
	j.result = start
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	// A cancelled process can lose the success acknowledgement of update-ref.
	// Finish the short local CAS before acting on cancellation.
	mutate := *j
	mutate.ctx, cancel = context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	if err = mutate.update(nil, map[string]string{"start": start}, ""); err != nil {
		return "", errors.New("space_ref_exists")
	}
	var reply []byte
	if ctx.Err() == nil {
		reply, err = exec(ctx, b, args, pack, 65)
	}
	if err == nil && ctx.Err() == nil && string(reply) == start+"\n" {
		if refs, e := j.refs(); e == nil && refs["start"] == start {
			return start, nil
		}
	}
	mutate.ctx, cancel = context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	if _, e := mutate.git(b.Directory, nil, "update-ref", "--no-deref", "-d", j.prefix+"start", start); e != nil {
		return "", reconcile
	}
	if ctx.Err() != nil {
		return "", ctx.Err()
	}
	if err != nil {
		return "", err
	}
	return "", badIn
}

// Only a manager holding the recorded start can retire this generation.
func DropRefs(ctx context.Context, b Binding) error {
	if !oid.MatchString(b.Start) {
		return badIn
	}
	ctx, cancel := context.WithTimeout(ctx, time.Duration(b.Timeout)*time.Millisecond)
	defer cancel()
	j, err := inJob(ctx, b)
	if err != nil {
		return err
	}
	refs, err := j.refs()
	if err != nil {
		return err
	}
	if refs["start"] != "" && refs["start"] != b.Start {
		return reconcile
	}
	var tx strings.Builder
	for _, key := range []string{"start", "result", "applying", "applying-head", "applying-from", "applied", "applied-from", "applied-head", "changes-closed"} {
		if id := refs[key]; id != "" {
			if refs["start"] == "" {
				return reconcile
			}
			fmt.Fprintf(&tx, "delete %s%s %s\n", j.prefix, key, id)
		} else {
			fmt.Fprintf(&tx, "verify %s%s %s\n", j.prefix, key, strings.Repeat("0", len(b.Start)))
		}
	}
	if refs["start"] == "" {
		return nil
	}
	_, err = j.git(b.Directory, []byte(tx.String()), "update-ref", "--no-deref", "--stdin")
	return err
}
