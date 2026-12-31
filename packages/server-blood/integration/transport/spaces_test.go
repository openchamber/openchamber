package main

import (
	"bytes"
	"context"
	"errors"
	"ocplace/transfer"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestSpaceReopen(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("OPENCHAMBER_SPACE_PROJECT", "/work/app")
	t.Setenv("OPENCHAMBER_SPACE_OWNER", "local")
	t.Setenv("OPENCHAMBER_SPACE_TOOLS", "0123456789abcdef")
	var st syscall.Stat_t
	if err := syscall.Stat(dir, &st); err != nil {
		t.Fatal(err)
	}
	call := placeCall{Op: "create", Path: dir, Dev: uint64(st.Dev), Inode: st.Ino, Project: "/work/app", Name: "demo", Pin: "checkout"}
	if _, err := beginPlace(call); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if placeLease != nil {
			placeLease.close()
		}
	}()
	h := placeLease
	h.Space, h.Gate = strings.Repeat("a", 64), strings.Repeat("b", 64)
	h.UserTitle = "Saved task"
	h.Windows = []placeWindow{{ID: "open-123456abcdef", Upstream: "https://example.invalid"}}
	if err := h.save("running"); err != nil {
		t.Fatal(err)
	}
	if err := setupRemember(h.dir, h.Space, setupObject{"setup": setupObject{"state": "running", "total": 2}}); err != nil {
		t.Fatal(err)
	}
	h.close()
	call.Op, call.ID, call.Pin = "read", h.ID, "replacement"
	if _, err := beginPlace(call); err == nil {
		t.Fatal("a replacement checkout inherited the place")
	}
	call.Pin = "checkout"
	if _, err := beginPlace(call); err != nil {
		t.Fatal(err)
	}
	if placeLease.UserTitle != h.UserTitle || len(placeLease.Windows) != 1 || placeLease.Windows[0] != h.Windows[0] ||
		placeLease.describePolicy(false)["access"] != nil {
		t.Fatal("lost the title or grant, or inferred live access from disk")
	}
	record, err := setupRead(placeLease)
	if err != nil || record.(setupObject)["setup"].(setupObject)["state"] != "interrupted" {
		t.Fatalf("interrupted setup still running: %v %v", record, err)
	}
}

func TestSpaceImportRollback(t *testing.T) {
	dir := peerCheckout(t).Directory
	binding := transfer.Binding{Enabled: true, ID: "123456abcdef", Lease: strings.Repeat("a", 32), Owner: "local",
		Place: "here", Operation: "in", Directory: dir, Workspace: "/spaces/123456abcdef/app", Timeout: 5000}
	lost := errors.New("lost acknowledgement")
	_, err := transfer.CodeIn(t.Context(), binding, "clean", func(_ context.Context, _ transfer.Binding, _ []string, pack []byte, _ int) ([]byte, error) {
		if !bytes.HasPrefix(pack, []byte("PACK")) {
			t.Fatal("no code sent")
		}
		return nil, lost
	})
	if !errors.Is(err, lost) {
		t.Fatalf("expected a lost acknowledgement, got %v", err)
	}
	refs, err := exec.Command("git", "-C", dir, "for-each-ref", "refs/openchamber/spaces").Output()
	if err != nil || len(refs) != 0 {
		t.Fatalf("interrupted import left refs behind: %s %v", refs, err)
	}
}

func TestSpaceSnapshot(t *testing.T) {
	dir := peerCheckout(t).Directory
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %s", args, out)
		}
		return strings.TrimSpace(string(out))
	}
	git("config", "core.trustctime", "false")
	git("config", "core.checkStat", "minimal")
	// A staged file and its newer working copy look identical to a copied
	// index on a filesystem with coarse timestamps.
	stamp := time.Unix(1700000000, 0)
	note := dir + "/note"
	write := func(name, text string) {
		if err := os.WriteFile(name, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(name, stamp, stamp); err != nil {
			t.Fatal(err)
		}
	}
	write(dir+"/.gitignore", "note*\n")
	write(dir+"/note.local", "excluded")
	write(note, "staged")
	git("add", "-f", ".gitignore", "note")
	index := dir + "/.git/index"
	if err := os.Chtimes(index, stamp, stamp); err != nil {
		t.Fatal(err)
	}
	write(note, "edited")
	start := git("rev-parse", "HEAD")
	snapshot := transfer.SnapshotFromExec(func(ctx context.Context, _ transfer.Binding, argv []string, in []byte, _ int) ([]byte, error) {
		cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
		cmd.Stdin = bytes.NewReader(in)
		return cmd.Output()
	})
	id, pack, err := snapshot(t.Context(), transfer.Binding{Workspace: dir, Start: start, Timeout: 5000}, 1<<20)
	if err != nil || !bytes.HasPrefix(pack, []byte("PACK")) {
		t.Fatalf("missing space snapshot: %v", err)
	}
	if git("show", id+":note") != "edited" || git("ls-tree", id, "--", "note.local") != "" {
		t.Fatal("snapshot lost a tracked edit or included an ignored file")
	}
	if git("show", ":note") != "staged" || git("rev-parse", "HEAD") != start {
		t.Fatal("snapshot altered the original checkout")
	}
}

func TestSpaceArchive(t *testing.T) {
	const chat = `{"data":{"info":{"id":"ses_child","parentID":"ses_parent","projectID":"p","cost":1,"location":{"directory":"/guest"},"permissions":[{"effect":"allow"}],"time":{"created":1,"updated":2},"tokens":{"input":1,"output":2,"reasoning":0,"cache":{"read":0,"write":0}}},"messages":[{"id":"m","type":"user","extra":9007199254740993}]}}`
	data, parent, err := archiveExport([]byte(chat), "ses_child", "/host", 10)
	if err != nil || parent != "ses_parent" {
		t.Fatalf("lost parent: %s %v", parent, err)
	}
	text := string(data)
	if strings.Contains(text, "/guest") || strings.Contains(text, "allow") || !strings.Contains(text, `"effect":"deny"`) ||
		!strings.Contains(text, `"directory":"/host"`) || !strings.Contains(text, `"extra":9007199254740993`) {
		t.Fatal(text)
	}
	if _, _, err := archiveExport([]byte(chat), "ses_other", "/host", 10); err == nil {
		t.Fatal("archived a different session")
	}
}
