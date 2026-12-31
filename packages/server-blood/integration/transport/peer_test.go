package main

import (
	"bytes"
	"compress/zlib"
	"crypto/sha1"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"syscall"
	"testing"
)

// An empty checkout with a single commit. No repository command or network.
func peerCheckout(t *testing.T) moveContext {
	t.Helper()
	root := t.TempDir()
	ctx := moveContext{Directory: root, Origin: "https://example.invalid/team/demo.git", Identity: "example.invalid/team/demo"}
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	git := root + "/.git/"
	for _, path := range []string{"objects", "refs/heads", "refs/remotes/origin"} {
		check(os.MkdirAll(git+path, 0700))
	}
	object := func(kind, value string) string {
		data := []byte(fmt.Sprintf("%s %d\x00%s", kind, len(value), value))
		id := fmt.Sprintf("%x", sha1.Sum(data))
		var out bytes.Buffer
		z := zlib.NewWriter(&out)
		_, err := z.Write(data)
		check(err)
		check(z.Close())
		check(os.MkdirAll(git+"objects/"+id[:2], 0700))
		check(os.WriteFile(git+"objects/"+id[:2]+"/"+id[2:], out.Bytes(), 0600))
		return id
	}
	person := "Fixture <test@example.invalid> 1700000000 +0000\n"
	head := object("commit", "tree "+object("tree", "")+"\nauthor "+person+"committer "+person+"\nfixture\n")
	for path, data := range map[string]string{
		"config": "[remote \"origin\"]\nurl = " + ctx.Origin + "\n", "HEAD": "ref: refs/heads/main\n",
		"refs/heads/main": head + "\n", "refs/remotes/origin/main": head + "\n",
	} {
		check(os.WriteFile(git+path, []byte(data), 0600))
	}
	info, err := os.Stat(root)
	check(err)
	st := info.Sys().(*syscall.Stat_t)
	ctx.Dev, ctx.Inode = uint64(st.Dev), st.Ino
	return ctx
}

func TestMovePeer(t *testing.T) {
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	identity := func() (string, string) {
		dir := t.TempDir()
		key, signing := testPair(t)
		_, encryption := testPair(t)
		check(os.WriteFile(dir+"/"+pushIdentityFile, []byte(`{"signingKey":`+signing+`,"encryptionKey":`+encryption+`}`), 0600))
		return dir, relayIdentity(key)
	}
	ctx := peerCheckout(t)
	peer, server := identity()
	hub, owner := identity()
	ctx.Owner, ctx.Server, ctx.SessionID = owner, server, "ses_12345678"
	local, err := os.Open(hub)
	check(err)
	defer local.Close()
	dir, err := os.Open(peer)
	check(err)
	defer func() { dir.Close() }()
	fd := func() int { return int(dir.Fd()) }
	request := moveJSON(map[string]string{"action": "plan", "sessionId": ctx.SessionID})
	wire, err := moveSign(int(local.Fd()), owner, server, "request", request)
	check(err)
	verified, err := moveVerify(owner, server, "request", wire)
	check(err)
	for _, tuple := range [][3]string{{server, server, "request"}, {owner, owner, "request"}, {owner, server, "reply"}} {
		if _, err := moveVerify(tuple[0], tuple[1], tuple[2], wire); err == nil {
			t.Fatal("wrong envelope binding")
		}
	}
	plan, err := moveParticipant(fd(), ctx, verified)
	check(err)
	var state struct {
		Commit, Branch string
		OnRemote       bool
	}
	check(json.Unmarshal(plan, &state))
	if len(state.Commit) != 40 || state.Branch != "main" || !state.OnRemote {
		t.Fatalf("plan: %s", plan)
	}
	if _, err := os.Stat(peer + "/machine-work"); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("plan created a journal")
	}
	check(os.WriteFile(ctx.Directory+"/pending.txt", []byte("pending"), 0600))
	if _, err := moveParticipant(fd(), ctx, verified); err == nil {
		t.Fatal("dirty checkout reported clean")
	}
	check(os.Remove(ctx.Directory + "/pending.txt"))
	const op = "e8722ad6-0d14-4763-8f83-d9892634fb21"
	key, err := projectTransfer(fd(), relayFrame{Op: "project-key", ServerID: server, Body: json.RawMessage(`{}`)})
	check(err)
	var proof projectProof
	check(json.Unmarshal(key, &proof))
	checkout := map[string]any{"commit": state.Commit, "branch": "main", "directory": ctx.Directory, "patch": nil, "untracked": []string{}}
	prepare := func(identity string) json.RawMessage {
		sealed, err := moveSeal(proof, "session-move-v2:prepare:"+op, moveJSON(map[string]any{"identity": identity, "checkout": checkout}))
		check(err)
		return moveJSON(map[string]string{"action": "prepare", "sealed": sealed, "operation": op, "sessionId": "ses_87654321"})
	}
	if _, err := moveParticipant(fd(), ctx, prepare("other")); err != moveWrongProject {
		t.Fatal("wrong origin accepted", err)
	}
	body := prepare(ctx.Identity)
	reply, err := moveParticipant(fd(), ctx, body)
	check(err)
	check(dir.Close())
	dir, err = os.Open(peer)
	check(err)
	again, err := moveParticipant(fd(), ctx, body)
	check(err)
	if !bytes.Equal(again, reply) {
		t.Fatal("changed checkout on retry")
	}
	for _, action := range []string{"stage", "delete-source", "publish-target"} {
		if _, err := moveParticipant(fd(), ctx, moveJSON(map[string]string{"operation": op, "sessionId": "ses_87654321", "action": action})); err != moveUnavailable {
			t.Fatal("unwitnessed mutation", err)
		}
	}
	discard := moveJSON(map[string]string{"action": "discard-target", "sessionId": "ses_87654321", "operation": op})
	other := ctx
	other.Owner = server
	if _, err := moveParticipant(fd(), other, discard); err != moveConflict {
		t.Fatal("changed owner")
	}
	for i := 0; i < 2; i++ {
		_, err := moveParticipant(fd(), ctx, discard)
		check(err)
	}
	if _, err := moveParticipant(fd(), ctx, body); err != moveConflict {
		t.Fatal("late prepare revived cancelled operation", err)
	}
	file := peer + "/machine-work/session-moves.json"
	data, err := os.ReadFile(file)
	check(err)
	if !bytes.Contains(data, []byte(`"discarded"`)) || bytes.Contains(data, []byte("sealed")) {
		t.Fatal("invalid persisted receipt")
	}
	for _, invalid := range [][]byte{[]byte("{"), bytes.Replace(data, []byte(`"discarded"`), []byte(`"unknown"`), 1)} {
		check(os.WriteFile(file, invalid, 0600))
		if _, err := moveParticipant(fd(), ctx, discard); !errors.Is(err, errMoveJournal) {
			t.Fatal("damaged journal ignored")
		}
	}
	check(os.WriteFile(file, data, 0600))
	check(os.Rename(file, file+".held"))
	check(os.Symlink("session-moves.json.held", file))
	if _, err := moveParticipant(fd(), ctx, discard); !errors.Is(err, errMoveJournal) {
		t.Fatal("followed a journal symlink")
	}
}
