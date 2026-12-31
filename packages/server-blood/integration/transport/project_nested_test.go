package main

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
)

// A satellite keeps the same folder of a repository, or its root. Only files
// Git ignores leave the selected folder, under the receiver's own names.
func TestProjectDeliveryFromSubfolder(t *testing.T) {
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
	const origin = "git@example.invalid:team/project.git"
	app := root + "/apps/web"
	check(os.MkdirAll(app, 0700))
	git("init", "-b", "main")
	git("remote", "add", "upstream", origin)
	check(os.WriteFile(root+"/.gitignore", []byte("/apps/web/.env\n/.env\n"), 0600))
	check(os.WriteFile(app+"/page", []byte("tracked"), 0600))
	git("add", ".")
	git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "initial")
	check(os.WriteFile(root+"/.env", []byte("outside"), 0600))
	check(os.WriteFile(app+"/.env", []byte("inside"), 0600))
	info, err := os.Stat(app)
	check(err)
	st := info.Sys().(*syscall.Stat_t)
	src := syncMap{"dev": st.Dev, "inode": st.Ino, "nested": true}
	found, err := call("project-origin", app, src)
	check(err)
	if string(found) != `{"prefix":"apps/web","remote":"upstream","url":"`+origin+`"}` {
		t.Fatalf("wrong source: %s", found)
	}
	src["origin"], src["directory"], src["proof"] = origin, "/srv/project", json.RawMessage(proof)
	src["files"], src["to"] = []string{".env"}, []string{"apps/web/.env"}
	first, err := call("project-check", app, src)
	check(err)
	if !strings.Contains(string(first), `"refused":[]`) || strings.Contains(string(first), base64.StdEncoding.EncodeToString([]byte("inside"))) {
		t.Fatalf("wrong check: %s", first)
	}
	sealed, err := call("project-seal", app, src)
	check(err)
	var wire struct{ Sealed string }
	check(json.Unmarshal(sealed, &wire))
	_, key, err := projectKeys(int(profile.Fd()), relayIdentity(signer))
	check(err)
	aad, _ := json.Marshal([]string{relayIdentity(signer), "project-files"})
	plain, err := projectOpen(key, wire.Sealed, aad)
	check(err)
	var sent projectPayload
	check(json.Unmarshal(plain, &sent))
	if len(sent.Files) != 1 || sent.Files[0].Path != "apps/web/.env" || *sent.Files[0].Content != base64.StdEncoding.EncodeToString([]byte("inside")) {
		t.Fatalf("wrong payload: %s", plain)
	}
	check(os.WriteFile(app+"/.env", []byte("changed"), 0600))
	second, err := call("project-check", app, src)
	check(err)
	if string(second) == string(first) {
		t.Fatal("a changed file kept its digest")
	}
	src["files"], src["to"] = []string{"page", "missing"}, []string{"page", "missing"}
	src["origin"] = "git@example.invalid:team/other.git"
	if _, err := call("project-check", app, src); err == nil {
		t.Fatal("accepted another repository")
	}
	src["origin"] = origin
	refused, err := call("project-check", app, src)
	check(err)
	if string(refused) != `{"digest":"","refused":[{"path":"page","reason":"tracked"},{"path":"missing","reason":"tracked"}]}` {
		t.Fatalf("wrong refusals: %s", refused)
	}
	for _, names := range [][]string{{"page"}, {"../../.env"}} {
		src["files"], src["to"] = names, nil
		if _, err := call("project-seal", app, src); err == nil {
			t.Fatalf("sealed %v", names)
		}
	}
	src["files"], src["to"] = []string{".env"}, []string{"../.env"}
	if _, err := call("project-seal", app, src); err == nil {
		t.Fatal("sealed a file for a place outside the project")
	}
	delete(src, "nested")
	if _, err := call("project-origin", app, src); err == nil {
		t.Fatal("a one-time copy borrowed the parent checkout")
	}
}
