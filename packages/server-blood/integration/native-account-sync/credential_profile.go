package main

import (
	"os"
	"path/filepath"
	"regexp"
	"syscall"
)

// The launcher pins the sibling home and profile directories together.
// Neither HOME nor a path from the incoming record determines these roots.
type supervisedProfile interface {
	SyncProfile(accountBinding) string
}

var managedCopy = regexp.MustCompile(`^ssh_[a-f0-9]{8}_[a-f0-9]{4}_4[a-f0-9]{3}_[89ab][a-f0-9]{3}_[a-f0-9]{12}\.key$`)
var importedCopy = regexp.MustCompile(`^openchamber-([a-f0-9]{32}|[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$`)

func bindProfile(owner supervisedProfile, b accountBinding, dir *os.File, bindings *credentialBindings) {
	grant, approved := bindings.Grant, bindings.ApprovePath
	consent, linked := owner.(interface {
		SyncGrant(accountBinding, string) string
	})
	profile := owner.SyncProfile(b)
	home := filepath.Join(filepath.Dir(profile), "home")
	var st syscall.Stat_t
	valid := sshAbsolute(profile) && filepath.Base(profile) == "profile" &&
		(bindings.DataDir == "" || bindings.DataDir == profile) &&
		(bindings.Home == "" || bindings.Home == home) &&
		dir != nil && syscall.Fstat(int(dir.Fd()), &st) == nil &&
		uint64(st.Dev) == b.Dev && st.Ino == b.Inode && syncPrivate(dir, os.ModeDir|0700)
	bindings.Grant = func(pin accountBinding, ns string) string {
		if pin != b || !b.Allowed || grant == nil {
			return ""
		}
		if ns == "sign-ins" {
			return grant(pin, ns)
		}
		if !valid || !linked || !b.Secrets || (ns != "secrets" && ns != "ssh-keys") {
			return ""
		}
		g := grant(pin, ns)
		if g == "" || consent.SyncGrant(pin, ns) != g || owner.SyncProfile(pin) != profile {
			return ""
		}
		name := "environment.json"
		if ns == "ssh-keys" {
			name = sshIndex
		}
		f, err := syncOpenAt(dir, name, syscall.O_RDONLY)
		if err != nil {
			return ""
		}
		ok := syncPrivate(f, 0600)
		if f.Close() != nil || !ok || grant(pin, ns) != g || consent.SyncGrant(pin, ns) != g || owner.SyncProfile(pin) != profile {
			return ""
		}
		return g
	}
	// Both documents existed before the first handoff. ENOENT is always loss.
	bindings.Fresh = nil
	bindings.NewIndex = func(accountBinding, string) bool { return false }
	bindings.DataDir, bindings.Home = profile, home
	current := bindings.Grant
	bindings.ApprovePath = func(pin accountBinding, g, path string) bool {
		if g == "" || !sshAbsolute(path) || current(pin, "ssh-keys") != g {
			return false
		}
		parent, name := filepath.Dir(path), filepath.Base(path)
		allowed := parent == filepath.Join(profile, "git-ssh-private-keys") && managedCopy.MatchString(name) ||
			parent == filepath.Join(home, ".ssh") && importedCopy.MatchString(name)
		return allowed && (approved == nil || approved(pin, g, path)) && current(pin, "ssh-keys") == g
	}
}
