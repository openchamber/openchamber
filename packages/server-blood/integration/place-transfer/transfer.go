// Host side of code out. Only a trusted, live Place can supply the callbacks.
package transfer

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"ocplace/plat"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type Binding struct {
	Enabled   bool   `json:"enabled"`
	Lease     string `json:"lease"`
	Owner     string `json:"owner"`
	Place     string `json:"place"`
	Directory string `json:"directory"`
	ID        string `json:"id"`
	Operation string `json:"operation"`
	Workspace string `json:"workspace"`
	Timeout   int    `json:"timeout_ms"`
	Start     string `json:"start"`
}

type Decision struct {
	Checkpoint, Ticket, Action, Result, Code string
}

type Receipt struct {
	Ticket    string `json:"ticket"`
	Outcome   string `json:"outcome"`
	Marker    string `json:"marker"`
	Owner     string `json:"owner"`
	ID        string `json:"id"`
	Project   string `json:"project"`
	Role      string `json:"role"`
	Place     string `json:"place"`
	Workspace string `json:"workspace"`
	Start     string `json:"start"`
	Result    string `json:"result"`
}

type Report struct {
	Result, LastApplied, ChangesRoute, Status      string
	NewPaths, ChangedPaths, ChangedBytes, NewBytes int
	ConflictCount                                  int
	Conflicts                                      []string
	InterruptedApply                               bool
}

type Host struct {
	Profile string
	Binding Binding
	// Advance runs ocspaces.advance with the current local access context.
	Advance func(context.Context, Binding, *string, *Receipt) (Decision, error)
	// Inspect rechecks access, incarnation, hardening, repository identity and consent.
	Inspect func(context.Context, Binding) (Receipt, error)
	// Snapshot returns the pinned commit and a bounded pack from the verified exec channel.
	Snapshot func(context.Context, Binding, int) (string, []byte, error)
}

type job struct {
	Host
	ctx                          context.Context
	scratch, prefix, old, result string
	report                       Report
	promoted                     bool
}

var reconcile = errors.New("reconcile")
var invalid = errors.New("code_out_failed")
var oid = regexp.MustCompile(`^([0-9a-f]{40}|[0-9a-f]{64})$`)
var spaceID = regexp.MustCompile(`^[0-9a-f]{12}$`)

func (j *job) inspect() (Receipt, error) {
	b := j.Binding
	r, err := j.Inspect(j.ctx, b)
	if err != nil || r.ID != b.ID || r.Owner != b.Owner || r.Role != "space" || r.Marker != "true" ||
		r.Workspace != b.Workspace || r.Place != b.Place || r.Project != fmt.Sprintf("%.8x", sha256.Sum256([]byte(b.Directory))) {
		return Receipt{}, errors.New("space_not_ours")
	}
	refs, err := j.refs()
	if err != nil || refs["start"] != b.Start || j.promoted && refs["result"] != j.result {
		return Receipt{}, reconcile
	}
	r.Start = b.Start
	return r, nil
}

// The lock covers both the per-space CAS and writes to the shared work tree.
// Never infer absence from a failed read or a dangling link.
func read(path string) ([]byte, error) {
	fi, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil || !fi.Mode().IsRegular() || fi.Size() > 65536 {
		return nil, reconcile
	}
	return os.ReadFile(path)
}

func cas(path string, old []byte, next any) ([]byte, error) {
	got, err := read(path)
	if err != nil || (got == nil) != (old == nil) || !bytes.Equal(got, old) {
		return nil, reconcile
	}
	raw, err := json.Marshal(next)
	if err != nil || len(raw) > 65536 {
		return nil, reconcile
	}
	dir := filepath.Dir(path)
	f, err := os.CreateTemp(dir, ".writer-")
	if err != nil {
		return nil, err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(raw)
	if err == nil {
		err = plat.Sync(int(f.Fd()))
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return nil, err
	}
	if err = os.Rename(f.Name(), path); err != nil {
		return nil, err
	}
	d, err := os.Open(dir)
	if err != nil {
		return nil, err
	}
	defer d.Close()
	return raw, plat.Sync(int(d.Fd()))
}

type record struct {
	Request string
	Step    Decision
	Answer  Report
}

// Run needs a fresh lease per user request, retained for retries. A lost
// acknowledgement of a completed lease never fetches a newer result.
func (h Host) Run(ctx context.Context, mode, branch string) (Report, error) {
	b := h.Binding
	if !b.Enabled || b.Operation != "out" || !spaceID.MatchString(b.ID) || !oid.MatchString(b.Start) ||
		b.Timeout < 1000 || b.Timeout > 86400000 || len(b.Lease) < 32 || h.Inspect == nil || h.Advance == nil || h.Snapshot == nil ||
		(mode != "preview" && mode != "changes" && mode != "branch") || (mode == "branch") != (branch != "") {
		return Report{}, invalid
	}
	for _, path := range []string{h.Profile, b.Directory, filepath.Join(b.Directory, ".git")} {
		canonical, err := filepath.EvalSymlinks(path)
		if err != nil || !filepath.IsAbs(path) || path != canonical || strings.ContainsAny(path, "\r\n") {
			return Report{}, invalid
		}
	}
	f, err := os.Open(h.Profile)
	if err != nil {
		return Report{}, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.IsDir() || !plat.PushPrivate(int(f.Fd()), true) {
		return Report{}, invalid
	}
	lock, err := plat.Lock(int(f.Fd()))
	if err != nil {
		return Report{}, errors.New("space_busy")
	}
	defer lock.Close()
	ctx, cancel := context.WithTimeout(ctx, time.Duration(b.Timeout)*time.Millisecond)
	defer cancel()
	j := job{Host: h, ctx: ctx, prefix: "refs/openchamber/spaces/" + b.ID + "/"}
	if _, err = j.inspect(); err != nil {
		return Report{}, err
	}
	req, _ := json.Marshal([]any{b, mode, branch})
	entry := record{Request: fmt.Sprintf("%x", sha256.Sum256(req))}
	done := filepath.Join(h.Profile, fmt.Sprintf("done-%x", sha256.Sum256([]byte(b.Lease))))
	active := filepath.Join(h.Profile, "pending-"+b.ID)
	raw, err := read(done)
	if err != nil {
		return Report{}, err
	}
	if raw != nil {
		var saved record
		if json.Unmarshal(raw, &saved) != nil || saved.Request != entry.Request || saved.Step.Action != "done" || saved.Answer.Status == "" {
			return Report{}, reconcile
		}
		// A crash can leave both the durable answer and its final checkpoint.
		if left, e := read(active); e != nil {
			return Report{}, e
		} else if left != nil {
			var last record
			if json.Unmarshal(left, &last) != nil {
				return Report{}, reconcile
			}
			if last.Request == saved.Request && last.Step == saved.Step {
				if e = os.Remove(active); e != nil {
					return Report{}, e
				}
				if e = plat.Sync(int(f.Fd())); e != nil {
					return Report{}, e
				}
			}
		}
		return saved.Answer, nil
	}
	pending, err := read(active)
	if err != nil {
		return Report{}, reconcile
	}
	if pending != nil {
		var saved record
		if mode != "changes" || json.Unmarshal(pending, &saved) != nil || saved.Request != entry.Request ||
			saved.Step.Action != "done" || saved.Step.Code != "" || saved.Step.Result != saved.Answer.Result || !oid.MatchString(saved.Step.Result) {
			return Report{}, reconcile
		}
		confirmed, e := h.Advance(ctx, b, &saved.Step.Checkpoint, nil)
		if e != nil || confirmed != saved.Step {
			return Report{}, reconcile
		}
		j.result, j.report = saved.Step.Result, saved.Answer
		if e = j.recoverIntent(); e != nil {
			return Report{}, e
		}
		return j.commit(f, active, done, pending, saved)
	}
	j.scratch, err = os.MkdirTemp(h.Profile, "quarantine-")
	if err != nil {
		return Report{}, err
	}
	defer os.RemoveAll(j.scratch)
	refs, err := j.refs()
	if err != nil {
		return Report{}, err
	}
	j.old = refs["result"]
	step, err := h.Advance(ctx, b, nil, nil)
	if err != nil {
		return Report{}, err
	}
	for _, action := range []string{"inspect", "verify_transfer", "quarantine", "fsck", "promote", "cleanup"} {
		if step.Action != action || step.Code != "" || step.Result != j.result {
			return Report{}, reconcile
		}
		entry.Step = step
		pending, err = cas(active, pending, entry)
		if err != nil {
			return Report{}, err
		}
		if _, err = j.inspect(); err != nil {
			return Report{}, err
		}
		switch action {
		case "quarantine":
			err = j.receive()
		case "fsck":
			err = j.check()
		case "promote":
			err = j.promote()
			j.promoted = err == nil
		case "cleanup":
			err = os.RemoveAll(j.scratch)
		}
		if err != nil {
			// A refused pack has no host effects. Unknown promotion needs readback.
			if (action == "quarantine" || action == "fsck") && os.RemoveAll(j.scratch) == nil {
				if e := os.Remove(active); e != nil {
					return Report{}, reconcile
				}
			}
			return Report{}, err
		}
		r, e := j.inspect()
		if e != nil {
			return Report{}, e
		}
		r.Ticket, r.Outcome, r.Result = step.Ticket, "ok", j.result
		step, err = h.Advance(ctx, b, &step.Checkpoint, &r)
		if err != nil {
			return Report{}, err
		}
	}
	if step.Action != "done" || step.Code != "" || step.Result != j.result {
		return Report{}, reconcile
	}
	entry.Step = step
	entry.Answer = j.report
	pending, err = cas(active, pending, entry)
	if err != nil {
		return Report{}, err
	}
	if _, err = j.inspect(); err != nil {
		return Report{}, err
	}
	if err = j.apply(mode, branch); err != nil {
		return Report{}, err
	}
	return j.commit(f, active, done, pending, entry)
}

func (j *job) commit(f *os.File, active, done string, pending []byte, entry record) (Report, error) {
	entry.Answer = j.report
	if _, err := cas(done, nil, entry); err != nil {
		return Report{}, err
	}
	if got, e := read(active); e != nil || !bytes.Equal(got, pending) {
		return Report{}, reconcile
	}
	if err := os.Remove(active); err != nil {
		return Report{}, err
	}
	return j.report, plat.Sync(int(f.Fd()))
}
