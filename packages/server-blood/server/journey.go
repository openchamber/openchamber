package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"ocplace/transfer"

	"ocplace/plat"
)

func placeWorkspace(id, project string) string {
	folder := strings.TrimLeft(regexp.MustCompile(`[^a-zA-Z0-9._-]+`).ReplaceAllString(filepath.Base(project), "-"), ".-")
	if len(folder) > 64 {
		folder = folder[:64]
	}
	if !regexp.MustCompile(`[a-zA-Z0-9]`).MatchString(folder) || strings.EqualFold(folder, "node_modules") {
		folder = "project"
	}
	return "/spaces/" + id + "/" + folder
}

// Each handoff waits for a decision from the same Blood worker. No HTTP
// input supplies an inspect result, a checkpoint, an exec command or an OID.
type placeTransfer struct {
	ctx     context.Context
	cancel  context.CancelFunc
	done    chan struct{}
	events  chan any
	replies chan string
}

func (t *placeTransfer) ask(event any) (string, error) {
	select {
	case t.events <- event:
	case <-t.ctx.Done():
		return "", t.ctx.Err()
	}
	select {
	case s := <-t.replies:
		if s != "" {
			return s, nil
		}
		return "", placeDenied
	case <-t.ctx.Done():
		return "", t.ctx.Err()
	}
}
func (h *placeHandle) exchange(c placeCall) (any, error) {
	if c.Op == "transfer" {
		if h.transfer != nil || h.ID == "" || (c.Mode != "drop" && h.State != "running" && h.State != "pending") {
			return nil, placeDenied
		}
		ctx, cancel := context.WithTimeout(context.Background(), 300*time.Second)
		t := &placeTransfer{ctx, cancel, make(chan struct{}), make(chan any), make(chan string)}
		h.transfer = t
		go func() {
			defer close(t.done)
			result, err := h.execute(t, c)
			if err != nil {
				result = map[string]any{"error": true}
			}
			select {
			case t.events <- result:
			case <-ctx.Done():
			}
		}()
	} else {
		if h.transfer == nil {
			return nil, placeDenied
		}
		select {
		case h.transfer.replies <- c.Reply:
		case <-h.transfer.ctx.Done():
			return nil, placeDenied
		}
	}
	select {
	case v := <-h.transfer.events:
		return v, nil
	case <-h.transfer.ctx.Done():
		return nil, placeDenied
	}
}

type placeBounded struct {
	buf       bytes.Buffer
	remaining int
	cancel    context.CancelFunc
}

func (w *placeBounded) Write(p []byte) (int, error) {
	if len(p) > w.remaining {
		w.cancel()
		return 0, placeDenied
	}
	w.remaining -= len(p)
	return w.buf.Write(p)
}

func (h *placeHandle) execute(t *placeTransfer, c placeCall) (any, error) {
	var random [32]byte
	if _, err := rand.Read(random[:]); err != nil {
		return nil, err
	}
	b := transfer.Binding{Enabled: true, Lease: hex.EncodeToString(random[:]), Owner: h.Owner, Place: "docker", Directory: h.directory, ID: h.ID, Operation: "out", Workspace: h.Workspace, Timeout: 300000, Start: h.Start}
	if c.Mode == "drop" {
		if b.Start != "" {
			if err := transfer.DropRefs(t.ctx, b); err != nil {
				return nil, err
			}
		}
		return map[string]any{"done": true}, nil
	}
	inspect := func(ctx context.Context, bound transfer.Binding) (transfer.Receipt, error) {
		if ctx.Err() != nil || b != bound {
			return transfer.Receipt{}, placeDenied
		}
		pair, e := h.inspectPair()
		if e != nil {
			return transfer.Receipt{}, e
		}
		if reply, e := t.ask(map[string]any{"inspect": pair}); e != nil || reply != "verified" {
			return transfer.Receipt{}, placeDenied
		}
		return transfer.Receipt{Marker: "true", Owner: h.Owner, ID: h.ID, Project: h.Project, Role: "space", Place: b.Place, Workspace: h.Workspace, Start: h.Start}, nil
	}
	inside := func(ctx context.Context, bound transfer.Binding, argv []string, input []byte, limit int) ([]byte, error) {
		if b.Operation == "in" && !transfer.IsCodeInCommand(bound, argv) {
			return nil, placeDenied
		}
		if limit < 1 || limit > 256<<20 || len(input) > 256<<20 {
			return nil, placeDenied
		}
		if _, e := inspect(ctx, bound); e != nil {
			return nil, e
		}
		ctx, cancel := context.WithCancel(ctx)
		defer cancel()
		cmd := plat.Command(ctx, placeCLI, append([]string{"--host", placeDaemon, "exec", "--interactive", "--user", "1000:1000", h.Space}, argv...)...)
		plat.DockerEnv(cmd)
		cmd.WaitDelay = time.Second
		out := &placeBounded{remaining: limit, cancel: cancel}
		cmd.Stdin, cmd.Stdout = bytes.NewReader(input), out
		if err := cmd.Run(); err != nil {
			return nil, err
		}
		return out.buf.Bytes(), nil
	}
	if c.Mode == "clean" || c.Mode == "uncommitted" {
		if h.Start != "" || h.State != "pending" {
			return nil, placeDenied
		}
		b.Operation = "in"
		start, err := transfer.CodeIn(t.ctx, b, c.Mode, inside)
		if err != nil {
			return nil, err
		}
		h.Start = start
		if err = h.save("pending"); err != nil {
			b.Start = start
			_ = transfer.DropRefs(t.ctx, b)
			return nil, err
		}
		return map[string]any{"done": true}, nil
	}
	if h.State != "running" || b.Start == "" {
		return nil, placeDenied
	}
	profile := filepath.Join(h.profile, "place-transfer")
	if err := os.Mkdir(profile, 0700); err != nil && !errors.Is(err, os.ErrExist) {
		return nil, err
	}
	host := transfer.Host{Profile: profile, Binding: b, Inspect: inspect, Snapshot: transfer.SnapshotFromExec(inside)}
	host.Advance = func(ctx context.Context, bound transfer.Binding, saved *string, receipt *transfer.Receipt) (transfer.Decision, error) {
		var d transfer.Decision
		if ctx.Err() != nil || bound != b {
			return d, placeDenied
		}
		reply, err := t.ask(map[string]any{"advance": map[string]any{"binding": bound, "saved": saved, "receipt": receipt}})
		if err != nil || json.Unmarshal([]byte(reply), &d) != nil || d.Action == "" {
			return d, placeDenied
		}
		return d, nil
	}
	report, err := host.Run(t.ctx, c.Mode, c.Branch)
	if err != nil {
		return nil, err
	}
	empty := map[string]any{"count": 0, "paths": []string{}}
	brought := map[string]any{"result": report.Result, "changedPaths": report.ChangedPaths, "changedBytes": report.ChangedBytes,
		"newBytes": report.NewBytes, "nestedRepositories": empty, "unmerged": empty}
	if c.Mode == "preview" {
		brought["changesRoute"] = report.ChangesRoute
		brought["newPaths"] = report.NewPaths
		brought["newPathsOverLimit"] = false
		brought["newPathsUndecided"] = false
		brought["interruptedApply"] = report.InterruptedApply
		brought["lastApplied"] = nil
		if report.LastApplied != "" {
			brought["lastApplied"] = report.LastApplied
		}
		return map[string]any{"answer": brought}, nil
	}
	applied := map[string]any{"status": report.Status}
	switch report.Status {
	case "branch":
		applied["status"] = "applied"
		applied["branch"] = c.Branch
		applied["commit"] = report.Result
	case "applied":
		applied["appliedPaths"] = report.NewPaths
		applied["remembered"] = true
		applied["nestedRepositories"] = empty
		applied["conflicted"] = map[string]any{"count": report.ConflictCount, "paths": report.Conflicts}
	case "nothing_to_apply":
	case "invalid_branch_name", "branch_exists", "changes_do_not_apply", "changes_route_closed", "changes_blocked_by_link", "changes_partly_applied":
		return map[string]any{"answer": map[string]any{"refusal": report.Status}}, nil
	default:
		return nil, placeDenied
	}
	return map[string]any{"answer": map[string]any{"brought": brought, "applied": applied, "removal": nil, "kept": nil}}, nil
}
