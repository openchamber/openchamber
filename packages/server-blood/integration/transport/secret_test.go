package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"
)

func TestSecretRestart(t *testing.T) {
	// Only the profile and the synthetic credential service survive the lease.
	reopen := os.Getenv("TEST_SECRET_REOPEN") == "1"
	var root string
	rows := []credentialEntry{
		{ID: "login", IntegrationID: "demo", Active: true, Value: credentialValue{Type: "oauth", MethodID: "login"}},
		{ID: "ssh", IntegrationID: secretSSHIntegration, Value: credentialValue{Type: "key", Key: "synthetic-ssh"}},
	}
	if reopen {
		var err error
		root, err = os.Getwd()
		if err != nil || !strings.HasPrefix(root, "/tmp/TestSecretRestart") || json.NewDecoder(os.Stdin).Decode(&rows) != nil {
			t.Fatal("invalid restart fixture")
		}
	} else {
		root = t.TempDir()
	}
	s, revoke, open := activateHost(t, root)
	s.bindClient(t)
	s.bindScopes()
	partial, interrupted := false, false
	s.owners.Client.Request = func(_ context.Context, generation, method, path string, body []byte) (int, []byte, error) {
		if generation != "one" {
			t.Fatal("wrong connection")
		}
		var data any
		switch {
		case method == "GET" && path == "/api/credential":
			if partial {
				return 200, []byte(`{"data":[],"partial":true}`), nil
			}
			data = rows
		case method == "POST" && path == "/api/credential":
			var in credentialCreate
			if json.Unmarshal(body, &in) != nil || in.Activate || in.IntegrationID != "demo" {
				t.Fatal("key would replace active login")
			}
			if in.ID == "" {
				in.ID = "demo-key"
			}
			row := credentialEntry{in.ID, in.IntegrationID, in.Label, in.Activate, in.Value}
			rows = append(rows, row)
			data = row
		case method == "DELETE" && len(rows) > 2 && path == "/api/credential/"+rows[2].ID:
			if interrupted {
				return 503, nil, nil
			}
			rows = slices.Delete(rows, 2, 3)
			return 204, nil, nil
		default:
			t.Fatal("unexpected credential request")
		}
		out, err := json.Marshal(syncMap{"data": data})
		return 200, out, err
	}
	p := open()
	store := openSecretStore(p)
	ctx := p.lease.ctx
	set := func(want, value string) error {
		return store.importStoredApiKey(ctx, "demo", func(prev *storedAPIKey) (secretDecision[storedAPIKey], error) {
			if (prev == nil) != (want == "") || prev != nil && prev.Key != want {
				t.Fatal("wrong revision")
			}
			next := secretDecision[storedAPIKey]{Write: true}
			if value != "" {
				next.Next = &storedAPIKey{Key: value}
			}
			return next, nil
		})
	}
	const key = "synthetic-key"
	if !reopen {
		value := "synthetic-environment"
		if store.importVariable(ctx, nil, "VAR", func(*syncVariable) (secretDecision[syncVariable], error) {
			return secretDecision[syncVariable]{true, &syncVariable{Secret: &value}}, nil
		}) != nil || set("", "synthetic-old") != nil {
			t.Fatal("initial write")
		}
		interrupted = true
		if set("synthetic-old", key) == nil || len(rows) != 4 {
			t.Fatal("expected interruption after successor creation")
		}
		revoke()
		payload, err := json.Marshal(rows)
		if err != nil {
			t.Fatal("fixture encoding")
		}
		cmd := exec.CommandContext(t.Context(), os.Args[0], "-test.run=^TestSecretRestart$")
		cmd.Dir = root
		cmd.Env = []string{"TEST_SECRET_REOPEN=1"}
		cmd.Stdin = bytes.NewReader(payload)
		log, err := cmd.CombinedOutput()
		if bytes.Contains(log, []byte("synthetic-")) {
			t.Fatal("secret in restart output")
		}
		if err != nil || !bytes.Contains(log, []byte("PASS")) {
			t.Fatalf("reopen failed: %v %s", err, log)
		}
		return
	}
	doc, err := store.readSyncEntries(ctx)
	if err != nil || doc.User == nil || doc.User.Secrets["VAR"] != "synthetic-environment" {
		t.Fatal("lost profile value")
	}
	keys, err := store.readStoredApiKeys(ctx)
	if err != nil || len(keys.Keys) != 1 || keys.Keys["demo"].Key != key ||
		set(key, key) != nil || len(rows) != 3 || rows[2].ID != "demo-key-sync-1" {
		t.Fatal("lost successor or failed stale cleanup")
	}
	partial = true
	if got, err := store.readStoredApiKeys(ctx); err == nil || got != nil || set(key, "") == nil {
		t.Fatal("accepted partial inventory")
	}
	partial = false
	other := rows[2]
	other.ID = "unrelated"
	rows = append(rows, other)
	if got, err := store.readStoredApiKeys(ctx); err != nil || len(got.Ambiguous) != 1 || len(got.Keys) != 0 || set(key, "") == nil || len(rows) != 4 {
		t.Fatal("ambiguous deletion")
	}
	rows = rows[:3]
	if set(key, "") != nil || len(rows) != 2 || !rows[0].Active || rows[1].ID != "ssh" {
		t.Fatal("unexpected removal")
	}
	err = store.importStoredApiKey(ctx, "demo", func(*storedAPIKey) (secretDecision[storedAPIKey], error) {
		revoke()
		return secretDecision[storedAPIKey]{true, &storedAPIKey{Key: key}}, nil
	})
	if err == nil || len(rows) != 2 {
		t.Fatal("key write after revocation")
	}
}

func TestSecretProjectLoss(t *testing.T) {
	root := t.TempDir()
	s, revoke, open := activateHost(t, root)
	s.bindClient(t)
	s.bindScopes()
	s.owners.Fresh = func(accountBinding) bool { return false }
	if open().adapters["secrets"] {
		t.Fatal("unknown initial profile treated as empty")
	}
	s.owners.Fresh = func(accountBinding) bool { return true }
	p := open()
	store := openSecretStore(p)
	ctx := p.lease.ctx
	project := "path_example"
	registry := root + "/project-identities.json"
	env := root + "/environment.json"
	write := func(path, value string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	const record = `{"identity":{"kind":"path","id":"path_example"},"gitConfig":null,"resolvedAt":1}`
	const valid = `{"version":1,"projects":{"path_example":` + record + `}}`
	const sharedID = "git_7e751934b89db862c3b0f29dcc999dfa"
	const checkout = `{"identity":{"kind":"git","id":"` + sharedID + `","remote":{"name":"origin","url":"example.invalid/synthetic/storage"},"subpath":""},"gitConfig":null,"resolvedAt":1}`
	const shared = `{"version":1,"projects":{"one":` + checkout + `,"two":` + checkout + `}}`
	owner := p.source.(*credentialHost)
	write(registry, shared)
	if !owner.SyncHasProject(sharedID) {
		t.Fatal("lost shared Git identity")
	}
	write(registry, strings.Replace(shared, "synthetic/storage", "synthetic/other", 1))
	if owner.SyncHasProject(sharedID) {
		t.Fatal("accepted conflicting Git identity")
	}
	write(registry, valid)
	write(env, `{"version":1,"projects":{"path_example":{"command":"fixture","agents":false,"variables":{"OTHER":"keep"}}}}`)
	change := func(next *syncVariable) error {
		return store.importVariable(ctx, &project, "VAR", func(*syncVariable) (secretDecision[syncVariable], error) {
			return secretDecision[syncVariable]{true, next}, nil
		})
	}
	value := "synthetic-project"
	if change(&syncVariable{Secret: &value}) != nil || change(&syncVariable{Variable: &value}) != nil {
		t.Fatal("project update")
	}
	doc, err := store.readSyncEntries(ctx)
	if err != nil {
		t.Fatal("project read")
	}
	entry := doc.Projects[project]
	if entry.Variables["VAR"] != value || len(entry.Secrets) != 0 || entry.Agents == nil || *entry.Agents || entry.Command == nil || *entry.Command != "fixture" {
		t.Fatal("lost unrelated settings or retained stale secret")
	}
	original, err := os.ReadFile(env)
	if err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{`{"version":1,"projects":{}}`, strings.Replace(valid, `"resolvedAt"`, `"pendingFrom":"old","resolvedAt"`, 1), valid[:len(valid)-1] + `,"projects":{}}`, `{`} {
		write(registry, invalid)
		if _, _, err := p.storageList("secrets"); err == nil || change(nil) == nil {
			t.Fatal("incomplete project membership allowed deletion")
		}
	}
	write(registry, valid)
	if raw, err := os.ReadFile(env); err != nil || !bytes.Equal(raw, original) || change(nil) != nil {
		t.Fatal("project recovery")
	}
	if d, err := store.readSyncEntries(ctx); err != nil || len(d.Projects[project].Variables) != 1 || d.Projects[project].Variables["OTHER"] != "keep" {
		t.Fatal("deleted unrelated variable")
	}
	write(env, `{"version":1,"projects":{`)
	if change(nil) == nil {
		t.Fatal("overwrote a malformed profile")
	}
	if os.Remove(env) != nil || change(nil) == nil {
		t.Fatal("reused initial absence after profile loss")
	}
	write(env, string(original))
	write(root+"/account-sync/kinds.json", `{"secrets":false}`)
	if change(nil) == nil {
		t.Fatal("ignored opt-out")
	}
	write(root+"/account-sync/kinds.json", `{"secrets":true}`)
	called := false
	err = store.importVariable(ctx, &project, "VAR", func(*syncVariable) (secretDecision[syncVariable], error) {
		called = true
		revoke()
		return secretDecision[syncVariable]{Write: true}, nil
	})
	if raw, readErr := os.ReadFile(env); !called || err == nil || readErr != nil || !bytes.Equal(raw, original) {
		t.Fatal("write survived revocation")
	}
}
