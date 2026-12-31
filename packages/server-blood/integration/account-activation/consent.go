package main

import (
	"encoding/json"
	"os"
	"sync"
	"syscall"
	"unicode/utf8"
)

// One watch per activation, opened through the pinned profile. In particular
// a false -> true rewrite between two reads must not revive an old grant.
type syncConsent struct {
	mu       sync.Mutex
	closed   bool
	watching bool
	fd       int
	mark     consentMark
	dir      os.FileInfo
	grants   map[string]string
}

func (c *syncConsent) reset() {
	if c.watching {
		syscall.Close(c.fd)
		c.mark.close()
		c.watching = false
	}
	c.dir = nil
	c.grants = nil
}

func (c *syncConsent) close() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.closed = true
	c.reset()
}

func (c *syncConsent) watch(dir *os.File) bool {
	info, err := dir.Stat()
	if err != nil || !syncPrivate(dir, os.ModeDir|0700) {
		return false
	}
	if c.watching && os.SameFile(info, c.dir) {
		return true
	}
	c.reset()
	fd, mark, err := consentWatch(dir)
	if err != nil {
		return false
	}
	c.fd, c.mark, c.dir, c.watching = fd, mark, info, true
	c.grants = make(map[string]string)
	return true
}

func (c *syncConsent) generation(profile loginFiles, b accountBinding, ns string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed || !b.Allowed || (!credentialSpace(ns) && ns != "tasks") || b.Dev != profile.dev || b.Inode != profile.ino {
		return ""
	}
	valid := false
	defer func() {
		if !valid {
			c.reset()
		}
	}()
	root := profile.directory()
	if root == nil {
		return ""
	}
	defer root.Close()
	dir, err := syncOpenAt(root, "account-sync", syscall.O_DIRECTORY)
	if err != nil {
		return ""
	}
	defer dir.Close()
	if !c.watch(dir) {
		return ""
	}
	changes, ok := c.changes()
	if !ok {
		return ""
	}
	raw, ok := loginRead(dir, "kinds.json")
	enabled := map[string]bool{"sign-ins": true, "secrets": true, "ssh-keys": false, "tasks": false}
	if !ok || raw != nil && (!utf8.Valid(raw) || !signinObject(raw, func(k string, v json.RawMessage) bool {
		if string(v) != "true" && string(v) != "false" {
			return false
		}
		if credentialSpace(k) || k == "tasks" {
			enabled[k] = string(v) == "true"
		}
		return true
	})) {
		return ""
	}
	if dirty, ok := c.changes(); !ok || dirty != 0 {
		return ""
	}
	for name, on := range enabled {
		if !on || name != "sign-ins" && name != "tasks" && !b.Secrets {
			delete(c.grants, name)
		} else if changes > 1 || c.grants[name] == "" {
			c.grants[name] = page64(pageRandom(24))
		}
	}
	valid = true
	return c.grants[ns]
}

// A preference generation detects revocation. It confers no Schedule access.
func (a *activation) taskConsent(b accountBinding) string {
	if a == nil || b != a.binding || b.Epoch == 0 || !a.Current() {
		return ""
	}
	g := a.consent.generation(a.snapshot, b, "tasks")
	if !a.Current() {
		return ""
	}
	return g
}

func (a *activation) SyncGrant(b accountBinding, ns string) string {
	if a == nil || b != a.binding || !b.Allowed || b.Device == "" || b.Generation == "" ||
		b.Epoch == 0 || !credentialSpace(ns) || !a.Current() {
		return ""
	}
	g := a.consent.generation(a.snapshot, b, ns)
	if g == "" || !a.Current() {
		return ""
	}
	return g
}
