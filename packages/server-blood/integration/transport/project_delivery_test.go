package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"syscall"
	"testing"
)

func TestProjectDeliveryToLinkedCheckout(t *testing.T) {
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	profile, err := os.Open(t.TempDir())
	check(err)
	defer profile.Close()
	signer, signing := testPair(t)
	_, encryption := testPair(t)
	check(os.WriteFile(profile.Name()+"/"+pushIdentityFile, []byte(`{"signingKey":`+signing+`,"encryptionKey":`+encryption+`}`), 0600))
	call := func(op, path string, body syncMap) ([]byte, error) {
		return projectTransfer(int(profile.Fd()), relayFrame{ServerID: relayIdentity(signer), Op: op, Path: path, Body: syncJSON(body)})
	}
	proof, err := call("project-key", "", syncMap{})
	check(err)
	root := t.TempDir()
	git := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = root
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git: %v: %s", err, out)
		}
	}
	const origin = "https://example.invalid/project.git"
	git("init", "-b", "main")
	git("remote", "add", "origin", origin)
	check(os.WriteFile(root+"/.gitignore", []byte(".env\nprivate/\n"), 0600))
	git("add", ".gitignore")
	git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "initial")
	tree, admin := root+"/linked", root+"/.git/worktrees/linked"
	git("worktree", "add", "-b", "linked", tree)
	check(os.WriteFile(tree+"/.env", []byte("keep"), 0600))
	check(os.WriteFile(root+"/.env", []byte("new"), 0600))
	check(os.Mkdir(root+"/private", 0700))
	check(os.WriteFile(root+"/private/note", []byte("send"), 0600))
	stat := func(path string) *syscall.Stat_t {
		info, err := os.Stat(path)
		check(err)
		return info.Sys().(*syscall.Stat_t)
	}
	r, w, a := stat(root), stat(tree), stat(admin)
	src := syncMap{"dev": r.Dev, "inode": r.Ino, "origin": origin, "proof": json.RawMessage(proof), "directory": tree}
	list, err := call("project-candidates", root, src)
	check(err)
	if string(list) != `{"files":[{"path":".env","size":3,"suggested":true},{"path":"private/note","size":4,"suggested":false}],"truncated":false}` {
		t.Fatalf("wrong ignored files: %s", list)
	}
	check(os.Symlink("../.env", root+"/private/link"))
	src["files"] = []string{"private/link"}
	if _, err := call("project-seal", root, src); err == nil {
		t.Fatal("sent a symlink")
	}
	src["files"] = []string{"private/note", ".env"}
	wire, err := call("project-seal", root, src)
	check(err)
	dst := syncMap{"dev": r.Dev, "inode": r.Ino}
	check(json.Unmarshal(wire, &dst))
	folder := syncMap{"directory": tree, "dev": w.Dev, "inode": w.Ino, "admin": admin, "adminDev": a.Dev, "adminInode": a.Ino}
	for _, pins := range [][]syncMap{nil, {folder}} {
		dst["folders"] = pins
		if pins != nil {
			check(os.Rename(admin+"/gitdir", admin+"/detached"))
		}
		if _, err := call("project-copy", root, dst); err == nil {
			t.Fatal("wrote to an unconfirmed checkout")
		}
		if _, err := os.Stat(tree + "/private"); !os.IsNotExist(err) {
			t.Fatal("created a directory before validating the checkout")
		}
	}
	check(os.Rename(admin+"/detached", admin+"/gitdir"))
	receipt, err := call("project-copy", root, dst)
	check(err)
	if string(receipt) != `{"kept":[".env"],"written":["private/note"]}` {
		t.Fatalf("wrong receipt: %s", receipt)
	}
	for path, want := range map[string]string{"/.env": "keep", "/private/note": "send"} {
		data, err := os.ReadFile(tree + path)
		check(err)
		if string(data) != want {
			t.Fatalf("wrong file at %s", path)
		}
	}
}
