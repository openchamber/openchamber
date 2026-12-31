package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"ocplace/plat"
)

const sshIndex = "git-ssh-credentials.json"
const sshIntegration = "openchamber-git-ssh"

var sshUnavailable = errors.New("managed SSH credential unavailable")
var sshFingerprint = regexp.MustCompile(`^SHA256:[A-Za-z0-9+/]{43}=?$`)
var sshID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,200}$`)
var sshPhraseID = regexp.MustCompile(`^cred_[A-Za-z0-9_-]+$`)

type managedSSHStore struct {
	DataDir, Home string
	Credentials   credentialOwner
	Current       func() bool
	Approved      func(string) bool
	Empty         func() bool
	replay        string
}

type managedSSHValue struct {
	ID         string  `json:"id"`
	PrivateKey string  `json:"privateKey"`
	Passphrase *string `json:"passphrase"`
}

type sshRecord struct {
	ID          string `json:"id"`
	Path        string `json:"privateKeyPath"`
	Fingerprint string `json:"fingerprint"`
	Phrase      string `json:"passphraseCredentialId,omitempty"`
}

type sshState struct {
	Version int         `json:"version"`
	Keys    []sshRecord `json:"keys"`
}

type sshAccess struct {
	managedSSHStore
	ctx        context.Context
	data       *os.File
	connection string
}

func (a *sshAccess) live() bool {
	return a.ctx.Err() == nil && a.Current() && a.Credentials.CredentialConnectionID() == a.connection
}

func (s managedSSHStore) locked(ctx context.Context, run func(*sshAccess) error) error {
	if s.Current == nil || s.Approved == nil || s.Credentials == nil || ctx.Err() != nil || !s.Current() || !sshAbsolute(s.Home) {
		return sshUnavailable
	}
	a := &sshAccess{managedSSHStore: s, ctx: ctx, connection: s.Credentials.CredentialConnectionID()}
	credentialWrites.Lock()
	defer credentialWrites.Unlock()
	if a.connection == "" || !a.live() {
		return sshUnavailable
	}
	dir, err := sshDir(s.DataDir)
	if err != nil {
		return sshUnavailable
	}
	defer dir.Close()
	a.data = dir
	// Use the web writer's exclusive lock. Never reclaim a competing writer.
	host, err := os.Hostname()
	if err != nil || !a.live() {
		return sshUnavailable
	}
	body, _ := json.Marshal(map[string]any{"pid": os.Getpid(), "host": host, "at": time.Now().UnixMilli(), "nonce": sshRandom()})
	lock := sshIndex + ".lock"
	if !a.acquireSSHLock(lock, host, body) {
		return sshUnavailable
	}
	result := run(a)
	if plat.Unlinkat(int(dir.Fd()), lock) != nil || result != nil || !a.live() {
		return sshUnavailable
	}
	return nil
}

func sshRandom() string {
	var b [16]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func sshAbsolute(path string) bool {
	return filepath.IsAbs(path) && path != "/" && filepath.Clean(path) == path && !strings.ContainsAny(path, "\x00\r\n")
}

func sshDir(path string) (*os.File, error) {
	if !sshAbsolute(path) {
		return nil, sshUnavailable
	}
	const flags = syscall.O_DIRECTORY | syscall.O_NOFOLLOW | syscall.O_CLOEXEC | syscall.O_RDONLY
	fd, err := syscall.Open("/", flags, 0)
	if err != nil {
		return nil, err
	}
	for _, part := range strings.Split(path[1:], "/") {
		next, err := plat.Openat(fd, part, flags, 0)
		syscall.Close(fd)
		if err != nil {
			return nil, err
		}
		fd = next
	}
	f := os.NewFile(uintptr(fd), path)
	st, err := f.Stat()
	if err != nil || st.Mode().Perm()&0022 != 0 || st.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		f.Close()
		return nil, sshUnavailable
	}
	return f, nil
}

func sshRead(dir *os.File, name string, max int64) ([]byte, error) {
	fd, err := plat.Openat(int(dir.Fd()), name, syscall.O_CLOEXEC|syscall.O_NOFOLLOW|syscall.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(fd), name)
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || st.Mode()&0077 != 0 || st.Size() < 1 || st.Size() > max {
		return nil, sshUnavailable
	}
	stat := st.Sys().(*syscall.Stat_t)
	if stat.Uid != uint32(os.Geteuid()) || stat.Nlink != 1 {
		return nil, sshUnavailable
	}
	b, err := io.ReadAll(io.LimitReader(f, max+1))
	end, e := f.Stat()
	if err != nil || e != nil || int64(len(b)) != st.Size() || plat.Changed(end.Sys().(*syscall.Stat_t)) != plat.Changed(stat) {
		clear(b)
		return nil, sshUnavailable
	}
	return b, nil
}

func sshCreate(dir *os.File, name string, b []byte, mode uint32) error {
	fd, err := plat.Openat(int(dir.Fd()), name, syscall.O_CLOEXEC|syscall.O_NOFOLLOW|syscall.O_EXCL|syscall.O_CREAT|syscall.O_WRONLY, mode)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(fd), name)
	_, err = f.Write(b)
	if err == nil {
		err = f.Sync()
	}
	if f.Close() != nil || err != nil || dir.Sync() != nil {
		plat.Unlinkat(int(dir.Fd()), name)
		return sshUnavailable
	}
	return nil
}

func (a *sshAccess) state() (sshState, []byte, error) {
	var s sshState
	if !a.live() {
		return s, nil, sshUnavailable
	}
	raw, err := sshRead(a.data, sshIndex, 2<<20)
	if errors.Is(err, syscall.ENOENT) && a.Empty != nil && a.Empty() {
		return sshState{1, []sshRecord{}}, nil, nil
	}
	if err != nil || !utf8.Valid(raw) || !json.Valid(raw) {
		return s, nil, sshUnavailable
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&s) != nil || s.Version != 1 || s.Keys == nil || len(s.Keys) > 256 {
		return s, nil, sshUnavailable
	}
	// Reject duplicate, case-folded or null fields before rewriting the index.
	var original, normalized any
	encoded, _ := json.Marshal(s)
	json.Unmarshal(encoded, &normalized)
	json.Unmarshal(raw, &original)
	if !reflect.DeepEqual(original, normalized) || !sshUniqueFields(raw) {
		return s, nil, sshUnavailable
	}
	ids, fps := map[string]bool{}, map[string]bool{}
	for _, r := range s.Keys {
		if !sshID.MatchString(r.ID) || ids[r.ID] || !sshFingerprint.MatchString(r.Fingerprint) || fps[r.Fingerprint] ||
			!sshAbsolute(r.Path) || !a.Approved(r.Path) || (r.Phrase != "" && !sshPhraseID.MatchString(r.Phrase)) {
			return s, nil, sshUnavailable
		}
		ids[r.ID], fps[r.Fingerprint] = true, true
	}
	return s, raw, nil
}

func sshUniqueFields(raw []byte) bool {
	d := json.NewDecoder(bytes.NewReader(raw))
	var walk func() bool
	walk = func() bool {
		v, err := d.Token()
		if err != nil {
			return false
		}
		if v != json.Delim('{') && v != json.Delim('[') {
			return true
		}
		seen := map[string]bool{}
		for d.More() {
			if v == json.Delim('{') {
				k, _ := d.Token()
				name, ok := k.(string)
				if !ok || seen[name] {
					return false
				}
				seen[name] = true
			}
			if !walk() {
				return false
			}
		}
		_, err = d.Token()
		return err == nil
	}
	return walk()
}

func sshPhraseOK(p *string) bool {
	return p == nil || (len(*p) <= 4096 && utf8.ValidString(*p) && len(utf16.Encode([]rune(*p))) <= 1024 && !strings.ContainsAny(*p, "\x00\r\n"))
}

func (a *sshAccess) read(r sshRecord) (*managedSSHValue, error) {
	v := &managedSSHValue{ID: r.ID}
	if r.Phrase != "" {
		if !a.live() {
			return nil, sshUnavailable
		}
		rows, err := a.Credentials.CredentialList(a.ctx)
		if err != nil {
			return nil, sshUnavailable
		}
		for _, row := range rows {
			if row.ID != r.Phrase {
				continue
			}
			if row.IntegrationID != sshIntegration || row.Value.Type != "key" || v.Passphrase != nil {
				return nil, sshUnavailable
			}
			p := row.Value.Key
			v.Passphrase = &p
		}
		if v.Passphrase == nil || !sshPhraseOK(v.Passphrase) {
			return nil, sshUnavailable
		}
	}
	if !a.live() || !a.Approved(r.Path) {
		return nil, sshUnavailable
	}
	dir, err := sshDir(filepath.Dir(r.Path))
	if err != nil {
		return nil, sshUnavailable
	}
	defer dir.Close()
	key, err := sshRead(dir, filepath.Base(r.Path), 48<<10)
	if err != nil {
		return nil, sshUnavailable
	}
	defer clear(key)
	if !a.verify(key, v.Passphrase, r.Fingerprint) {
		return nil, sshUnavailable
	}
	v.PrivateKey = base64.StdEncoding.EncodeToString(key)
	return v, nil
}

func (s managedSSHStore) List(ctx context.Context) (map[string]managedSSHValue, error) {
	items := map[string]managedSSHValue{}
	err := s.locked(ctx, func(a *sshAccess) error {
		state, _, err := a.state()
		if err != nil {
			return err
		}
		for _, r := range state.Keys {
			v, err := a.read(r)
			if err != nil {
				return err
			}
			items[r.Fingerprint] = *v
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}
