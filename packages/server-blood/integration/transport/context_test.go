package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestPersonalContext(t *testing.T) {
	root := t.TempDir()
	if err := os.Chmod(root, 0700); err != nil {
		t.Fatal(err)
	}
	var st syscall.Stat_t
	if err := syscall.Stat(root, &st); err != nil {
		t.Fatal(err)
	}
	c := pcCall{Dev: st.Dev, Inode: st.Ino, Profile: root, Scope: "git_0123456789abcdef0123456789abcdef"}
	do := func(route int, item string, b pcObject, want int) pcObject {
		t.Helper()
		c.Route, c.Item, c.Body = route, item, ""
		if b != nil {
			data, _ := json.Marshal(b)
			c.Body = string(data)
		}
		status, body := pcExecute(c)
		if status != want {
			t.Fatalf("route %d: status %d, want %d", route, status, want)
		}
		if want >= 400 {
			return nil
		}
		m := pcDecode(body)
		if m == nil {
			t.Fatal("missing response")
		}
		return m
	}
	view := do(1250, "", nil, 200)
	if len(view["plans"].([]any)) != 0 {
		t.Fatal("bad initial state")
	}
	note := do(1255, "", pcObject{"body": "First"}, 201)["note"].(pcObject)
	n := pcString(note["id"])
	do(1256, n, pcObject{"body": "Second", "expectedBody": "First"}, 200)
	do(1256, n, pcObject{"body": "Rejected", "expectedBody": "First"}, 409)
	plan := do(1258, "", pcObject{"title": "Test", "body": "Plan"}, 201)["plan"].(pcObject)
	p := pcString(plan["id"])
	if do(1259, p, nil, 200)["raw"] != "# Test\n\nPlan" {
		t.Fatal("markdown mismatch")
	}
	do(1260, p, pcObject{"raw": "Changed", "expectedRaw": "Wrong"}, 409)
	do(1260, p, pcObject{"raw": "# Updated\n\nNew", "expectedRaw": "# Test\n\nPlan"}, 200)
	if do(1261, p, pcObject{"pinned": true}, 200)["plan"].(pcObject)["pinned"] != true {
		t.Fatal("pin not saved")
	}
	do(1252, "", pcObject{"id": "a", "text": "First", "planId": p}, 201)
	do(1252, "", pcObject{"id": "b", "text": "Second", "dependsOn": []string{"a"}}, 201)
	do(1253, "a", pcObject{"dependsOn": []string{"b"}}, 400)
	view = do(1253, "a", pcObject{"completed": true}, 200)
	if view["todos"].([]any)[1].(pcObject)["id"] != "a" {
		t.Fatal("completed order")
	}
	do(1251, "", pcObject{"todos": []any{}, "store": "local:stale"}, 409)
	do(1251, "", pcObject{"todos": view["todos"], "store": view["notesTodosStore"]}, 200)
	view = do(1254, "a", nil, 200)
	if view["todos"].([]any)[0].(pcObject)["dependsOn"] != nil {
		t.Fatal("dangling dependency")
	}
	if view["notes"].([]any)[0].(pcObject)["body"] != "Second" {
		t.Fatal("stale edit accepted")
	}
	do(1257, n, nil, 200)
	do(1256, n, pcObject{"body": "Gone"}, 404)
	do(1262, p, nil, 200)
	do(1259, p, nil, 404)
	path := filepath.Join(root, "projects", c.Scope, "context.json")
	if err := os.Rename(path, path+".old"); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(path+".old", path); err != nil {
		t.Fatal(err)
	}
	do(1255, "", pcObject{"body": "Not allowed"}, 503)
	c.Inode++
	do(1250, "", nil, 403)
}
