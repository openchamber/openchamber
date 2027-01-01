package main

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPersonalContext(t *testing.T) {
	root := t.TempDir()
	project := filepath.Join(root, "work")
	os.Mkdir(project, 0755)
	c := pcCall{Profile: root, Id: "path_" + base64.RawURLEncoding.EncodeToString([]byte(project)), Storage: "git_0123456789abcdef0123456789abcdef"}
	do := func(route int, item string, b any, want int) pcObject {
		t.Helper()
		c.Route, c.Item, c.Body = route, item, ""
		if b != nil {
			data, _ := json.Marshal(b)
			c.Body = string(data)
		}
		status, body, _ := pcExecute(c)
		if status != want {
			t.Fatalf("route %d: status %d, want %d: %s", route, status, want, body)
		}
		v, err := pcParse(body)
		if err != nil {
			t.Fatal(err)
		}
		return v.(pcObject)
	}
	note := do(1255, "", pcObject{"body": "First"}, 201)["note"].(pcObject)
	n := pcString(note["id"])
	do(1256, n, pcObject{"body": "Second"}, 200)
	plan := do(1258, "", pcObject{"title": "Test", "body": "Plan"}, 201)["plan"].(pcObject)
	p := pcString(plan["id"])
	if do(1259, p, nil, 200)["raw"] != "# Test\n\nPlan" {
		t.Fatal("markdown mismatch")
	}
	do(1260, p, pcObject{"raw": "Changed", "expectedRaw": "Wrong"}, 409)
	do(1260, p, pcObject{"raw": "# Updated\n\nNew", "expectedRaw": "# Test\n\nPlan"}, 200)
	do(1252, "", pcObject{"id": "a", "text": "First", "planId": p}, 201)
	do(1252, "", pcObject{"id": "b", "text": "Second", "planId": p, "dependsOn": []string{"a"}}, 201)
	do(1253, "a", pcObject{"dependsOn": []string{"b"}}, 400)
	view := do(1253, "a", pcObject{"completed": true}, 200)
	if view["todos"].([]any)[1].(pcObject)["id"] != "a" {
		t.Fatal("completed order")
	}
	do(1251, "", pcObject{"todos": []any{}, "store": "local:stale"}, 409)
	view = do(1254, "a", nil, 200)
	if view["todos"].([]any)[0].(pcObject)["dependsOn"] != nil {
		t.Fatal("dangling dependency")
	}

	// The team's file takes the entries and gives them back.
	do(1267, "", pcObject{"notesTodosInRepository": true}, 200)
	do(1251, "", pcObject{"todos": []any{}, "store": view["notesTodosStore"]}, 409)
	raw, err := os.ReadFile(filepath.Join(project, ".openchamber", "notes-todos.json"))
	if err != nil || !strings.HasPrefix(string(raw), "{\n  \"version\": 1,\n  \"notes\": [\n    {\n      \"id\":") {
		t.Fatalf("team file: %v %s", err, raw)
	}
	do(1267, "", pcObject{"notesTodosInRepository": false}, 200)
	if len(do(1250, "", nil, 200)["notes"].([]any)) != 1 {
		t.Fatal("note lost on the way back")
	}

	// A plan follows neither a link nor a name outside its folder.
	do(1263, p, nil, 200)
	secret := filepath.Join(root, "secret.md")
	os.WriteFile(secret, []byte("# Secret"), 0600)
	os.Symlink(secret, filepath.Join(project, ".openchamber", "plans", "link.md"))
	do(1259, "shared:link.md", nil, 404)
	do(1260, "shared:link.md", pcObject{"raw": "x"}, 404)
	do(1259, "shared:../../secret.md", nil, 404)
	do(1262, p, nil, 200)
	do(1259, p, nil, 404)

	// Foreign fields of the shared setup keep their place.
	shared := filepath.Join(project, ".openchamber", "project.json")
	os.WriteFile(shared, []byte(`{"zeta":{"b":1,"a":2},"version":1}`), 0644)
	do(1268, "", pcObject{"setupWorktree": []string{"make"}}, 200)
	raw, _ = os.ReadFile(shared)
	if string(raw) != "{\n  \"version\": 1,\n  \"setupWorktree\": [\n    \"make\"\n  ],\n  \"zeta\": {\n    \"b\": 1,\n    \"a\": 2\n  }\n}\n" {
		t.Fatalf("shared setup: %s", raw)
	}
	c.Id = "bad id"
	do(1250, "", nil, 400)
}

func TestContextSyntaxWords(t *testing.T) {
	for raw, want := range map[string]string{
		`{"a"`:         `Expected ':' after property name in JSON at position 4 (line 1 column 5)`,
		`{broken`:      `Expected property name or '}' in JSON at position 1 (line 1 column 2)`,
		``:             `Unexpected end of JSON input`,
		`[1,]`:         `Unexpected token ']', "[1,]" is not valid JSON`,
		"{\n\"a\":1 x": `Expected ',' or '}' after property value in JSON at position 8 (line 2 column 7)`,
		`1 2`:          `Unexpected non-whitespace character after JSON at position 2 (line 1 column 3)`,
		`{"a":1}`:      ``,
	} {
		if got := pcSyntax(raw); got != want {
			t.Errorf("%q: %s", raw, got)
		}
	}
}

func TestContextAdoption(t *testing.T) {
	root := t.TempDir()
	put := func(name, text string) {
		file := filepath.Join(root, "projects", name)
		os.MkdirAll(filepath.Dir(file), 0755)
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	get := func(name string) pcObject {
		raw, err := os.ReadFile(filepath.Join(root, "projects", name))
		if err != nil {
			t.Fatal(err)
		}
		v, _ := pcParse(raw)
		return v.(pcObject)
	}
	put("one.json", `{"version":1,"scheduledTasks":[{"id":"t"}],"setup-worktree":["a","b"],"projectNotes":[{"id":"n1","body":"Old"}]}`)
	put("git_x/setup.json", `{"setup-worktree":["b","c"],"setupWorktreeMode":"replace"}`)
	put("git_x/context.json", `{"version":2,"notes":[{"id":"n2","body":"Kept"}],"plans":[{"id":"p","file":"p.md","title":"P"}]}`)
	put("git_x/plans/p.md", "kept")
	put("one/plans/p.md", "other")
	put("one/plans/q.md", "moves")
	for _, route := range []int{pcAdoptSetup, pcAdoptContext, pcFirstSchedule} {
		if status, body, _ := pcExecute(pcCall{Profile: root, Route: route, Id: "one", Storage: "git_x", Item: "one"}); status != 200 {
			t.Fatalf("%d: %d %s", route, status, body)
		}
	}
	setup := get("git_x/setup.json")
	if got := string(pcCompact(setup["setup-worktree"])); got != `["b","c","a"]` || setup["setupWorktreeMode"] != "replace" {
		t.Fatal(got)
	}
	notes := pcList(get("git_x/context.json")["notes"])
	if len(notes) != 2 || pcRowID(notes[0]) != "n2" || pcRowID(notes[1]) != "n1" {
		t.Fatal(notes)
	}
	if raw, _ := os.ReadFile(filepath.Join(root, "projects/git_x/plans/p.md")); string(raw) != "kept" {
		t.Fatal("replaced a plan")
	}
	if _, err := os.Stat(filepath.Join(root, "projects/git_x/plans/q.md")); err != nil {
		t.Fatal(err)
	}
	if rest := get("one.json"); len(rest) != 2 || len(pcList(rest["scheduledTasks"])) != 1 {
		t.Fatal(rest)
	}
	put("two.json", "{ broken")
	if status, _, _ := pcExecute(pcCall{Profile: root, Route: pcFirstSchedule, Id: "two"}); status != 500 {
		t.Fatal("rewrote a broken file")
	}
}

func TestContextHalves(t *testing.T) {
	for _, raw := range []string{`["\ud83c"]`, `["x\udc00y"]`, `{"\ud83ck":"\ud83c\ud83c"}`, `["\\ud83c"]`} {
		v, err := pcParse([]byte(raw))
		if err != nil || string(pcCompact(v)) != raw {
			t.Fatal(raw, string(pcCompact(v)), err)
		}
	}
	if v, _ := pcParse([]byte(`["\ud83c\udf89"]`)); v.([]any)[0] != "🎉" {
		t.Fatal(v)
	}
	cut := pcClip("xx🎉", 3)
	if pcUnits(cut) != 3 || pcClip(cut, 3) != cut || pcClip(cut, 2) != "xx" {
		t.Fatalf("%q", cut)
	}
}
