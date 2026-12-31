package main

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestConsentNoticesARevokedInterval(t *testing.T) {
	profile := filepath.Join(t.TempDir(), "profile")
	dir := filepath.Join(profile, "account-sync")
	if os.Mkdir(profile, 0700) != nil || os.Mkdir(dir, 0700) != nil {
		t.Fatal("setup")
	}
	var st syscall.Stat_t
	if syscall.Stat(profile, &st) != nil {
		t.Fatal("stat")
	}
	files := loginFiles{path: profile, dev: uint64(st.Dev), ino: st.Ino}
	b := accountBinding{Allowed: true, Secrets: true, Dev: uint64(st.Dev), Inode: st.Ino}
	kinds := filepath.Join(dir, "kinds.json")
	publish := func(text string) {
		if os.WriteFile(kinds+".new", []byte(text), 0600) != nil || os.Rename(kinds+".new", kinds) != nil {
			t.Fatal("publish")
		}
	}
	var c syncConsent
	defer c.close()
	// The first call after a refusal opens a new watch, like a new launch.
	grant := func(ns string) string {
		t.Helper()
		g := c.generation(files, b, ns)
		if g == "" {
			t.Fatal("no grant for " + ns)
		}
		return g
	}
	first := grant("sign-ins")
	if grant("sign-ins") != first {
		t.Fatal("an idle document keeps its grant")
	}
	if os.WriteFile(filepath.Join(dir, "other.json"), []byte("{}"), 0600) != nil {
		t.Fatal("other")
	}
	publish(`{"sign-ins":true}`)
	first = grant("sign-ins")
	if os.WriteFile(filepath.Join(dir, "other.json"), []byte("[]"), 0600) != nil || grant("sign-ins") != first {
		t.Fatal("another document changed the grant")
	}
	publish(`{"sign-ins":false}`)
	publish(`{"sign-ins":true}`)
	second := grant("sign-ins")
	if second == first {
		t.Fatal("a revoked interval kept its grant")
	}
	if os.WriteFile(kinds, []byte(`{"sign-ins":false}`), 0600) != nil || os.WriteFile(kinds, []byte(`{"sign-ins":true}`), 0600) != nil {
		t.Fatal("edit")
	}
	third := grant("sign-ins")
	if third == second {
		t.Fatal("an edit in place kept its grant")
	}
	publish(`{"sign-ins":false}`)
	if c.generation(files, b, "sign-ins") != "" {
		t.Fatal("a disabled kind has a grant")
	}
	if os.Remove(kinds) != nil {
		t.Fatal("remove")
	}
	fourth := grant("sign-ins")
	publish(`{"sign-ins":false}`)
	if os.Remove(kinds) != nil || grant("sign-ins") == fourth {
		t.Fatal("a document that came and went kept the grant")
	}
	if os.Rename(dir, dir+".old") != nil || os.Rename(dir+".old", dir) != nil {
		t.Fatal("move")
	}
	if c.generation(files, b, "sign-ins") != "" {
		t.Fatal("a moved directory kept its watch")
	}
}
