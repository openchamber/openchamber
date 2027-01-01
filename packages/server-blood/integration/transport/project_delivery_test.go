package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestProjectFilesSealedForAnotherMachine(t *testing.T) {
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
	call := func(op, path string, body syncMap) string {
		t.Helper()
		out, err := projectTransfer(int(profile.Fd()), relayFrame{ServerID: relayIdentity(signer), Op: op, Path: path, Body: syncJSON(body)})
		check(err)
		return string(out)
	}
	proof := call("project-key", "", syncMap{})
	root, there, git := t.TempDir(), t.TempDir(), t.TempDir()
	for name, text := range map[string]string{"/.env": "new", "/private/note": "send", "/meta/HEAD": "ref"} {
		check(os.MkdirAll(root+name[:strings.LastIndex(name, "/")], 0700))
		check(os.WriteFile(root+name, []byte(text), 0600))
	}
	check(os.Symlink("../.env", root+"/private/link"))
	check(os.Link(root+"/.env", root+"/private/twin"))
	check(os.Symlink("private", root+"/away"))
	check(os.WriteFile(root+"/big", make([]byte, 1<<20+1), 0600))
	for name, reason := range map[string]string{"private/link": "path", "away/note": "path", "../x": "path", "meta/HEAD": "path",
		"gone": "missing", "no/such": "missing", "private": "missing", "private/twin": "missing", "big": "missing"} {
		got := call("project-take", root, syncMap{"files": []string{"private/note", name}, "excluded": []string{root + "/meta"}})
		if got != `{"failed":1,"reason":"`+reason+`"}` {
			t.Fatalf("%s: %s", name, got)
		}
	}
	check(os.Remove(root + "/private/twin"))
	files := []string{"private/note", ".env"}
	if got := call("project-take", root, syncMap{"files": files}); got != `{}` {
		t.Fatalf("refused files that can go: %s", got)
	}
	var wire struct{ Sealed string }
	check(json.Unmarshal([]byte(call("project-take", root, syncMap{"files": files, "directory": there, "proof": json.RawMessage(proof)})), &wire))
	plain := call("project-unseal", "", syncMap{"sealed": wire.Sealed})
	if !strings.Contains(plain, there) || strings.Contains(wire.Sealed, there) {
		t.Fatal("the envelope does not hold the files")
	}
	wire.Sealed = wire.Sealed[:len(wire.Sealed)-4] + "AAAA"
	if _, err := projectTransfer(int(profile.Fd()), relayFrame{ServerID: relayIdentity(signer), Op: "project-unseal", Body: syncJSON(syncMap{"sealed": wire.Sealed})}); err == nil {
		t.Fatal("opened a changed envelope")
	}
	var payload syncMap
	check(json.Unmarshal([]byte(plain), &payload))
	payload["git"] = syncMap{"dir": git, "common": git, "prefix": "apps/web"}
	check(os.WriteFile(there+"/.env", []byte("keep"), 0600))
	if got := call("project-write", there, payload); got != `{"written":["private/note"],"kept":[".env"]}` {
		t.Fatalf("wrong receipt: %s", got)
	}
	for name, want := range map[string]string{there + "/.env": "keep", there + "/private/note": "send",
		git + "/openchamber-carried-files.json": `["apps/web/.env","apps/web/private/note"]`} {
		data, err := os.ReadFile(name)
		check(err)
		if string(data) != want {
			t.Fatalf("wrong file %s: %s", name, data)
		}
	}
	payload["git"] = syncMap{"dir": git, "common": git, "refused": ".env"}
	if got := call("project-write", there, payload); !strings.Contains(got, "path_not_ignored") {
		t.Fatalf("wrote a file Git keeps: %s", got)
	}
}
