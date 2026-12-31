package transfer

import (
	"bytes"
	"crypto/sha1"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"syscall"
)

var linkError = errors.New("changes_blocked_by_link")

type intentState int

const (
	partial intentState = iota
	notStarted
	finished
)

func (j *job) patch(from, to string) ([]byte, error) {
	patch, err := j.git(j.Binding.Directory, nil, "diff-tree", "--no-commit-id", "-r", "-p", "--full-index", "--binary", "--no-renames",
		"--src-prefix=a/", "--dst-prefix=b/", "--no-ext-diff", "--no-textconv", "--no-color", from, to)
	if err != nil || len(patch) == 0 {
		return nil, invalid
	}
	return patch, nil
}

func (j *job) requireUnfiltered() error {
	_, err := j.git(j.Binding.Directory, nil, "config", "--get-regexp", `^filter\.`)
	var exit *exec.ExitError
	if !errors.As(err, &exit) || exit.ExitCode() != 1 {
		return invalid
	}
	return nil
}

// An unrelated edit can change the file hash without changing the hunks.
// Exact file matches veto a dry run in the opposite direction: repeated lines
// could otherwise make a partly written patch look safe to apply twice.
func (j *job) interrupted(from, to string) (intentState, error) {
	paths, _, err := j.diff(j.Binding.Directory, from, to)
	if err != nil || len(paths) == 0 {
		return partial, reconcile
	}
	old, after, err := j.sides(paths)
	if err != nil {
		return partial, err
	}
	if after == len(paths) {
		return finished, nil
	}
	if old == len(paths) {
		return notStarted, nil
	}
	if old > 0 && after > 0 {
		return partial, nil
	}
	patch, err := j.patch(from, to)
	if err != nil {
		return partial, err
	}
	for _, direction := range []intentState{notStarted, finished} {
		if direction == notStarted && after != 0 || direction == finished && old != 0 {
			continue
		}
		args := []string{"apply", "--check", "--whitespace=nowarn", "-p1"}
		if direction == finished {
			args = append(args, "--reverse")
		}
		if _, err = j.git(j.Binding.Directory, patch, append(args, "-")...); err == nil {
			return direction, nil
		}
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() != 1 {
			return partial, err
		}
	}
	return partial, nil
}

// A retry after losing the host process may settle a witnessed intent, but
// must never run the interrupted patch again on the strength of the lease.
func (j *job) recoverIntent() error {
	refs, err := j.refs()
	if err != nil || refs["start"] != j.Binding.Start || refs["result"] != j.result ||
		refs["applying"] != j.result || refs["applying-head"] == "" || refs["applying-from"] == "" || refs["changes-closed"] != "" {
		return reconcile
	}
	if err = j.requireUnfiltered(); err != nil {
		return err
	}
	state, err := j.interrupted(refs["applying-from"], j.result)
	if err != nil {
		return err
	}
	j.report.InterruptedApply = true
	if state == finished {
		j.report.Status = "applied"
		return j.finish(refs, true)
	}
	if state == notStarted {
		j.report.Status = "not_applied"
		return j.finish(refs, false)
	}
	return j.closeRoute(refs, "changes_partly_applied")
}

// Inspect parents before opening a file. Only ordinary files inside a trusted
// Linux working tree are supported by this executor.
func (j *job) sides(changes []delta) (int, int, error) {
	return j.compareSides(changes, nil)
}

func (j *job) compareSides(changes []delta, committed map[string]bool) (int, int, error) {
	before, after := 0, 0
	budget := maxBytes
	root, err := os.Open(j.Binding.Directory)
	if err != nil {
		return 0, 0, err
	}
	defer root.Close()
	for _, d := range changes {
		if err := j.ctx.Err(); err != nil {
			return 0, 0, err
		}
		id := strings.Repeat("0", len(j.result))
		executable := false
		file, err := openWorking(root, d.path)
		if errors.Is(err, syscall.ELOOP) || errors.Is(err, syscall.ENOTDIR) {
			return 0, 0, linkError
		}
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return 0, 0, err
		}
		if err == nil {
			fi, err := file.Stat()
			if err != nil || !fi.Mode().IsRegular() || fi.Size() > int64(budget) {
				file.Close()
				return 0, 0, linkError
			}
			budget -= int(fi.Size())
			executable = fi.Mode()&0100 != 0
			hash := sha1.New()
			if len(j.result) == 64 {
				hash = sha256.New()
			}
			fmt.Fprintf(hash, "blob %d\x00", fi.Size())
			n, err := io.Copy(hash, io.LimitReader(file, fi.Size()+1))
			file.Close()
			if err != nil || n != fi.Size() {
				return 0, 0, reconcile
			}
			id = fmt.Sprintf("%x", hash.Sum(nil))
		}
		if id == d.before && executable == d.beforeExec && !committed[d.path] {
			before++
		}
		if id == d.after && executable == d.afterExec {
			after++
		}
	}
	return before, after, nil
}

// A user's commit (including a revert) is an edit even when the file is
// byte-identical to the old side. An unrelated commit doesn't keep a round.
func (j *job) discarded(refs map[string]string, head string) (string, bool, error) {
	committed := map[string]bool{}
	if saved := refs["applied-head"]; saved != "" && saved != head {
		log, err := j.git(j.Binding.Directory, nil, "log", "--format=", "--name-only", "-z", "--no-renames", "--no-show-signature", head, "^"+saved, "--")
		if err != nil {
			return "", false, err
		}
		for _, name := range strings.Split(string(log), "\x00") {
			committed[name] = true
		}
	}
	for _, from := range []string{refs["start"], refs["applied-from"]} {
		paths, _, err := j.diff(j.Binding.Directory, from, refs["applied"])
		if err != nil {
			return "", false, err
		}
		old, _, err := j.compareSides(paths, committed)
		if err != nil {
			return "", false, err
		}
		if old > 0 && old == len(paths) {
			return from, false, nil
		}
		if from == refs["applied-from"] {
			return refs["applied"], old > 0, nil
		}
	}
	return refs["applied"], false, nil
}

func (j *job) closeRoute(refs map[string]string, code string) error {
	changes := map[string]string{"changes-closed": j.result}
	if refs["applying"] != "" {
		changes["changes-closed"] = refs["applying"]
		clearIntent(changes, len(j.result))
	}
	if err := j.update(refs, changes, ""); err != nil {
		return err
	}
	j.report.Status = code
	j.report.ChangesRoute = "closed"
	return nil
}

func clearIntent(refs map[string]string, n int) {
	for _, key := range []string{"applying", "applying-head", "applying-from"} {
		refs[key] = strings.Repeat("0", n)
	}
}

func (j *job) finish(refs map[string]string, complete bool) error {
	changes := map[string]string{}
	if complete {
		changes["applied"] = refs["applying"]
		changes["applied-from"] = refs["applying-from"]
		changes["applied-head"] = refs["applying-head"]
	}
	clearIntent(changes, len(j.result))
	return j.update(refs, changes, "")
}

func (j *job) apply(mode, branch string) error {
	dir := j.Binding.Directory
	refs, err := j.refs()
	if err != nil || refs["result"] != j.result || refs["start"] != j.Binding.Start {
		return reconcile
	}
	j.report.LastApplied = refs["applied"]
	if mode == "branch" {
		if strings.HasPrefix(branch, "-") || strings.ContainsAny(branch, "\x00\r\n") {
			j.report.Status = "invalid_branch_name"
			return nil
		}
		if name, e := j.git(dir, nil, "check-ref-format", "--branch", branch); e != nil || string(name) != branch+"\n" {
			j.report.Status = "invalid_branch_name"
			return nil
		}
		if err = j.update(refs, nil, branch); err != nil {
			if _, e := j.git(dir, nil, "show-ref", "--verify", "--quiet", "refs/heads/"+branch); e != nil {
				return err
			}
			j.report.Status = "branch_exists"
		} else {
			j.report.Status = "branch"
		}
		return nil
	}
	if refs["changes-closed"] != "" {
		j.report.ChangesRoute = "closed"
		if mode == "changes" {
			j.report.Status = "changes_route_closed"
		} else {
			from := refs["applied"]
			if from == "" {
				from = refs["start"]
			}
			paths, _, err := j.diff(dir, from, j.result)
			if err != nil {
				return err
			}
			j.report.NewPaths = len(paths)
		}
		return nil
	}
	// Any configured clean/smudge process makes byte-for-byte recovery ambiguous.
	if err = j.requireUnfiltered(); err != nil {
		return err
	}
	head, err := j.git(dir, nil, "rev-parse", "--verify", "HEAD")
	if err != nil {
		return err
	}
	base := refs["applied"]
	if base == "" {
		base = j.Binding.Start
	}
	if at := refs["applying"]; at != "" {
		j.report.InterruptedApply = true
		from := refs["applying-from"]
		if from == "" || refs["applying-head"] == "" {
			return reconcile
		}
		state, e := j.interrupted(from, at)
		if e != nil {
			return e
		}
		if state == finished {
			base = at
		}
		if mode == "changes" {
			if state == partial {
				return j.closeRoute(refs, "changes_partly_applied")
			}
			if e = j.finish(refs, state == finished); e != nil {
				return e
			}
			refs, err = j.refs()
			if err != nil || refs["result"] != j.result || refs["start"] != j.Binding.Start {
				return reconcile
			}
		}
	}
	if base == refs["applied"] && refs["applied-from"] != "" {
		var mixed bool
		base, mixed, err = j.discarded(refs, strings.TrimSpace(string(head)))
		if errors.Is(err, linkError) && mode == "changes" {
			return j.closeRoute(refs, linkError.Error())
		}
		if err != nil {
			return err
		}
		if mixed && mode == "changes" {
			return j.closeRoute(refs, "changes_do_not_apply")
		}
	}
	paths, _, err := j.diff(dir, base, j.result)
	if err != nil {
		return err
	}
	j.report.NewPaths = len(paths)
	if mode == "preview" {
		return nil
	}
	if len(paths) == 0 {
		j.report.Status = "nothing_to_apply"
		return nil
	}
	if _, _, err = j.sides(paths); err != nil {
		if errors.Is(err, linkError) {
			return j.closeRoute(refs, linkError.Error())
		}
		return err
	}
	patch, err := j.patch(base, j.result)
	if err != nil {
		return err
	}
	if _, err = j.git(dir, patch, "apply", "--check", "--whitespace=nowarn", "-p1", "-"); err != nil {
		if j.ctx.Err() != nil {
			return j.ctx.Err()
		}
		return j.closeRoute(refs, "changes_do_not_apply")
	}
	if _, err = j.inspect(); err != nil {
		return err
	}
	intent := map[string]string{"applying": j.result, "applying-from": base, "applying-head": strings.TrimSpace(string(head))}
	if err = j.update(refs, intent, ""); err != nil {
		return err
	}
	for k, v := range intent {
		refs[k] = v
	}
	if _, err = j.git(dir, patch, "apply", "--whitespace=nowarn", "-p1", "-"); err != nil {
		return j.closeRoute(refs, "changes_partly_applied")
	}
	if err = j.finish(refs, true); err != nil {
		return err
	}
	j.report.Status = "applied"
	// Paths admitted by diff() need no Git quoting. Only added lines in
	// hunks count, once per file, never the header of a deleted file.
	j.report.Conflicts = []string{}
	var file string
	header := false
	for line := range bytes.Lines(patch) {
		switch {
		case bytes.HasPrefix(line, []byte("diff --git ")):
			file, header = "", true
		case header && bytes.HasPrefix(line, []byte("+++ b/")):
			file = strings.TrimRight(string(line[6:]), "\t\n")
		case bytes.HasPrefix(line, []byte("@@ ")):
			header = false
		case !header && file != "" && bytes.HasPrefix(line, []byte("+<<<<<<< ")):
			j.report.ConflictCount++
			if len(j.report.Conflicts) < 100 {
				j.report.Conflicts = append(j.report.Conflicts, file)
			}
			file = ""
		}
	}
	return nil
}
