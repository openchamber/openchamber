package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"syscall"

	"ocplace/plat"
)

// Embed in the same live owner as SyncGrant. Only the file owner can
// authorize an absolute key path or attest that the profile has no index yet.
type managedSSHSource struct {
	Pinned        accountBinding
	Grant         string
	DataDir, Home string
	CurrentGrant  func(accountBinding, string) bool
	ApprovePath   func(accountBinding, string, string) bool
	NewIndex      func(accountBinding, string) bool
}

func (s managedSSHSource) SyncSSH(b accountBinding) (string, string, func(string) bool, func() bool) {
	if b != s.Pinned || !b.Allowed || !b.Secrets || b.Inode == 0 || s.Grant == "" || s.ApprovePath == nil ||
		s.NewIndex == nil || s.CurrentGrant == nil || !s.CurrentGrant(b, s.Grant) {
		return "", "", nil, nil
	}
	identity := func(path string) (uint64, uint64, bool) {
		f, err := sshDir(path)
		if err != nil {
			return 0, 0, false
		}
		defer f.Close()
		var st syscall.Stat_t
		if syscall.Fstat(int(f.Fd()), &st) != nil || path == s.DataDir && st.Mode&07777 != 0700 {
			return 0, 0, false
		}
		return uint64(st.Dev), st.Ino, true
	}
	dev, ino, ok := identity(s.Home)
	if !ok {
		return "", "", nil, nil
	}
	live := func() bool {
		if !s.CurrentGrant(b, s.Grant) {
			return false
		}
		d, i, ok := identity(s.DataDir)
		if !ok || d != b.Dev || i != b.Inode {
			return false
		}
		d, i, ok = identity(s.Home)
		return ok && d == dev && i == ino && s.CurrentGrant(b, s.Grant)
	}
	if !live() {
		return "", "", nil, nil
	}
	return s.DataDir, s.Home, func(path string) bool {
		return sshAbsolute(path) && live() && s.ApprovePath(b, s.Grant, path) && live()
	}, func() bool { return live() && s.NewIndex(b, s.Grant) && live() }
}

// Derive a stable slot from the authenticated, randomized journal, never
// from secret plaintext. A different journal always gets fresh slots.
func sshReplayID(journal []byte) string {
	sum := sha256.Sum256(journal)
	return hex.EncodeToString(sum[:])
}

func (a *sshAccess) importID(fp string) string {
	if a.replay == "" {
		return sshRandom()
	}
	sum := sha256.Sum256([]byte(a.replay + ":" + fp))
	return hex.EncodeToString(sum[:16])
}

// Guard reclamation with the web writer's guard file. Only a dead local
// process with a complete lock record is eligible. Never expire a live lock.
func (a *sshAccess) acquireSSHLock(lock, host string, body []byte) bool {
	err := sshCreate(a.data, lock, body, 0600)
	if err == nil {
		return true
	}
	if !errors.Is(err, syscall.EEXIST) || !a.live() {
		return false
	}
	guard := lock + ".guard"
	if sshCreate(a.data, guard, body, 0600) != nil {
		return false
	}
	fd := int(a.data.Fd())
	defer plat.Unlinkat(fd, guard)
	var owner struct {
		PID         int
		Host, Nonce string
	}
	raw, err := sshRead(a.data, lock, 4096)
	if err != nil || json.Unmarshal(raw, &owner) != nil || owner.Host != host || owner.PID <= 0 || owner.PID > 1<<22 ||
		owner.Nonce == "" || syscall.Kill(owner.PID, 0) != syscall.ESRCH {
		return false
	}
	again, err := sshRead(a.data, lock, 4096)
	return err == nil && bytes.Equal(again, raw) && a.live() && plat.Unlinkat(fd, lock) == nil &&
		a.live() && sshCreate(a.data, lock, body, 0600) == nil
}

func (a *sshAccess) stagedKey(dir *os.File, name string, key []byte) (created bool, err error) {
	if !a.live() {
		return false, sshUnavailable
	}
	err = sshCreate(dir, name, key, 0600)
	if err == nil {
		return true, nil
	}
	if a.replay == "" || !errors.Is(err, syscall.EEXIST) || !a.live() {
		return false, sshUnavailable
	}
	prior, err := sshRead(dir, name, 48<<10)
	defer clear(prior)
	if err != nil || !bytes.Equal(prior, key) {
		return false, sshUnavailable
	}
	return false, nil
}

func (a *sshAccess) stagedPhrase(req credentialCreate) (bool, error) {
	if !a.live() {
		return false, sshUnavailable
	}
	rows, err := a.Credentials.CredentialList(a.ctx)
	if err != nil || rows == nil || !a.live() {
		return false, sshUnavailable
	}
	found := false
	for _, r := range rows {
		if r.ID != req.ID {
			continue
		}
		if found || a.replay == "" || r.Active || r.IntegrationID != req.IntegrationID ||
			r.Label != req.Label || r.Value.Type != "key" || r.Value.Key != req.Value.Key {
			return false, sshUnavailable
		}
		found = true
	}
	return found, nil
}
