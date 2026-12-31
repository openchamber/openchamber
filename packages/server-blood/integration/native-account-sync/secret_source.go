package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"sync/atomic"
	"syscall"
	"unicode/utf8"

	"ocplace/plat"
)

// The launch owner lends the pinned profile descriptor for this activation.
// The client is already authenticated by the managed OpenCode owner. There
// is no caller-supplied address or fallback to a local credentials database.
type secretSource struct {
	managedCredentialOwner
	pinnedSecret    accountBinding
	secretDir       *os.File
	secretCurrent   func(accountBinding) bool
	secretFresh     func(accountBinding) bool
	environmentSeen atomic.Bool
}

func newSecretSource(b accountBinding, profile *os.File, client managedCredentialOwner, current, fresh func(accountBinding) bool) *secretSource {
	s := &secretSource{pinnedSecret: b, secretDir: profile, secretCurrent: current, secretFresh: fresh}
	if !s.bound() || client.CredentialConnectionID() == "" {
		return nil
	}
	s.managedCredentialOwner = managedCredentialOwner{
		Generation: client.Generation,
		ConnectionID: func() string {
			if !s.bound() {
				return ""
			}
			return client.CredentialConnectionID()
		},
		Request: func(ctx context.Context, generation, method, path string, body []byte) (int, []byte, error) {
			if ctx.Err() != nil || generation == "" || generation != client.CredentialConnectionID() || !s.bound() ||
				(method != "GET" && !b.Secrets) {
				return 0, nil, accountUnavailable
			}
			code, data, err := client.Request(ctx, generation, method, path, body)
			if err != nil || ctx.Err() != nil || !s.bound() || generation != client.CredentialConnectionID() || len(data) > 16<<20 {
				clear(data)
				return 0, nil, accountUnavailable
			}
			return code, data, nil
		},
	}
	return s
}

func (s *secretSource) bound() bool {
	if s == nil || s.secretDir == nil || s.secretCurrent == nil {
		return false
	}
	b := s.pinnedSecret
	var st syscall.Stat_t
	return b.Allowed && b.Epoch != 0 && b.Generation != "" && b.Inode != 0 && s.secretCurrent(b) &&
		syncPrivate(s.secretDir, os.ModeDir|0700) && syscall.Fstat(int(s.secretDir.Fd()), &st) == nil &&
		uint64(st.Dev) == b.Dev && st.Ino == b.Inode && st.Nlink != 0
}

func (s *secretSource) CredentialConnectionID() string {
	if s == nil {
		return ""
	}
	return s.managedCredentialOwner.CredentialConnectionID()
}

// Never turn a later I/O error or disappearance into an initial empty list.
func (s *secretSource) syncEnvironmentObserved() {
	if s != nil {
		s.environmentSeen.Store(true)
	}
}

func (s *secretSource) observeEnvironment() bool {
	if s.environmentSeen.Load() {
		return false
	}
	f, err := syncOpenAt(s.secretDir, "environment.json", syscall.O_RDONLY)
	if errors.Is(err, syscall.ENOENT) {
		return !s.environmentSeen.Load()
	}
	if f != nil {
		f.Close()
	}
	s.environmentSeen.Store(true)
	return false
}

func (s *secretSource) SyncEnvironmentEmpty(b accountBinding) bool {
	return s != nil && b == s.pinnedSecret && b.Secrets && s.secretFresh != nil &&
		s.CredentialConnectionID() != "" && s.secretFresh(b) && s.observeEnvironment() &&
		s.CredentialConnectionID() != ""
}

// The registry belongs to the project identity runtime. A pending adoption
// or malformed sibling makes the whole set incomplete. Multiple settled
// checkouts may legitimately share the same Git identity.
func (s *secretSource) SyncHasProject(identity string) bool {
	if s == nil || !s.pinnedSecret.Secrets || !environmentIdentity.MatchString(identity) || identity == "__proto__" ||
		s.CredentialConnectionID() == "" {
		return false
	}
	f, err := syncOpenAt(s.secretDir, "project-identities.json", syscall.O_RDONLY)
	if err != nil {
		return false
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Mode()&0022 != 0 || st.Size() < 1 || st.Size() > 16<<20 {
		return false
	}
	stat := st.Sys().(*syscall.Stat_t)
	if stat.Uid != uint32(os.Geteuid()) || stat.Nlink != 1 {
		return false
	}
	data, err := io.ReadAll(io.LimitReader(f, st.Size()+1))
	defer clear(data)
	if err != nil || int64(len(data)) != st.Size() || !utf8.Valid(data) {
		return false
	}
	found, version := false, false
	ok := signinObject(data, func(field string, raw json.RawMessage) bool {
		switch field {
		case "version":
			version = string(raw) == "1"
			return version
		case "projects":
			return signinObject(raw, func(project string, record json.RawMessage) bool {
				id := settledSecretProject(project, record)
				if id == "" {
					return false
				}
				found = found || id == identity
				return true
			})
		}
		return false
	})
	if !ok || !version || !found {
		return false
	}
	check, err := syncOpenAt(s.secretDir, "project-identities.json", syscall.O_RDONLY)
	if err != nil {
		return false
	}
	defer check.Close()
	after, err := check.Stat()
	return err == nil && os.SameFile(st, after) && plat.Changed(stat) == plat.Changed(after.Sys().(*syscall.Stat_t)) &&
		s.CredentialConnectionID() != ""
}

func secretFields(raw []byte, names ...string) map[string]json.RawMessage {
	out := map[string]json.RawMessage{}
	if !signinObject(raw, func(k string, v json.RawMessage) bool {
		for _, name := range names {
			if k == name {
				out[k] = v
				return true
			}
		}
		return false
	}) {
		return nil
	}
	return out
}

func secretField(raw []byte) string {
	var str string
	if json.Unmarshal(raw, &str) != nil {
		return ""
	}
	return str
}

func settledSecretProject(project string, raw []byte) string {
	if project == "" || project == "__proto__" {
		return ""
	}
	// Unknown fields include pendingFrom/pendingStep, so adoption never
	// redirects an import to a partly migrated project.
	record := secretFields(raw, "identity", "gitConfig", "resolvedAt")
	var stamp *float64
	if json.Unmarshal(record["resolvedAt"], &stamp) != nil || stamp == nil {
		return ""
	}
	if string(record["gitConfig"]) != "null" {
		cfg := secretFields(record["gitConfig"], "path", "size", "mtimeMs")
		if secretField(cfg["path"]) == "" {
			return ""
		}
		for _, k := range []string{"size", "mtimeMs"} {
			if json.Unmarshal(cfg[k], &stamp) != nil || stamp == nil {
				return ""
			}
		}
	}
	item := secretFields(record["identity"], "kind", "id", "remote", "subpath", "upstream")
	id := secretField(item["id"])
	if id == "" || id == "__proto__" {
		return ""
	}
	switch secretField(item["kind"]) {
	case "path":
		if id != project || len(item) != 2 || len(id) >= 4 && id[:4] == "git_" {
			return ""
		}
	case "git":
		remote := secretFields(item["remote"], "name", "url")
		url := secretField(remote["url"])
		var subpath *string
		if url == "" || secretField(remote["name"]) == "" || json.Unmarshal(item["subpath"], &subpath) != nil || subpath == nil ||
			item["upstream"] != nil && secretField(item["upstream"]) == "" {
			return ""
		}
		digest := sha256.Sum256(signinJSON([]string{url, *subpath}))
		if id != "git_"+hex.EncodeToString(digest[:16]) {
			return ""
		}
	default:
		return ""
	}
	return id
}
