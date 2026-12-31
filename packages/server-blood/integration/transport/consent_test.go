package main

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestSyncConsent(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "account-sync")
	if os.Chmod(root, 0700) != nil || os.Mkdir(path, 0700) != nil {
		t.Fatal("profile")
	}
	var st syscall.Stat_t
	if syscall.Stat(root, &st) != nil {
		t.Fatal("profile stat")
	}
	profile := loginFiles{path: root, dev: st.Dev, ino: st.Ino}
	b := accountBinding{Dev: st.Dev, Inode: st.Ino, Device: "fixture", Generation: "initial", Epoch: 1, Allowed: true, Secrets: true}
	a := activation{binding: b}
	other := b
	other.Device = "replacement"
	if a.SyncGrant(other, "sign-ins") != "" {
		t.Fatal("foreign device")
	}
	other = b
	other.Generation = "next"
	if a.SyncGrant(other, "secrets") != "" {
		t.Fatal("foreign generation")
	}
	var c syncConsent
	defer c.close()
	get := func(name string) string { return c.generation(profile, b, name) }
	replace := func(body string) {
		t.Helper()
		if os.WriteFile(path+"/new", []byte(body), 0600) != nil || os.Rename(path+"/new", path+"/kinds.json") != nil {
			t.Fatal("preferences")
		}
	}
	s, l := get("secrets"), get("sign-ins")
	if s == "" || l == "" || s == l || get("ssh-keys") != "" || get("unknown") != "" {
		t.Fatal("defaults")
	}
	replace(`{"ssh-keys":true,"sign-ins":false}`)
	key := get("ssh-keys")
	if key == "" || get("secrets") != s || get("sign-ins") != "" {
		t.Fatal("independent switches")
	}
	replace(`{"ssh-keys":false}`)
	replace(`{"ssh-keys":true}`)
	if now := get("ssh-keys"); now == "" || now == key || get("sign-ins") == l {
		t.Fatal("re-enable between observations")
	}
	b.Secrets = false
	if get("sign-ins") == "" || get("secrets") != "" || get("ssh-keys") != "" {
		t.Fatal("policy split")
	}
	b.Secrets = true
	for _, invalid := range []string{`{"ssh-keys":true,"ssh-keys":true}`, `{"other":null}`, `null`, `{}[]`} {
		replace(invalid)
		if get("sign-ins") != "" || get("ssh-keys") != "" {
			t.Fatal("invalid preferences")
		}
	}
	replace(`{}`)
	if get("secrets") == "" || os.Chmod(path+"/kinds.json", 0644) != nil || get("secrets") != "" {
		t.Fatal("private file")
	}
	replace(`{}`)
	b.Inode++
	if get("sign-ins") != "" {
		t.Fatal("profile replacement")
	}
	b.Inode--
	c.close()
	if get("sign-ins") != "" {
		t.Fatal("closed lifetime")
	}
}
