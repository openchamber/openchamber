package main

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sync/atomic"
	"syscall"

	"ocplace/plat"
)

const loginAccounts = "openchamber-account.json"
const loginKeyFile = "account-keys.json"

type loginFiles struct {
	path           string
	dev, ino       uint64
	accounts, keys string
	// Set where acct_project.go answers for the files instead of their hashes.
	live *atomic.Bool
}

func (f loginFiles) directory() *os.File {
	if !filepath.IsAbs(f.path) || filepath.Clean(f.path) != f.path {
		return nil
	}
	fd, err := syscall.Open(f.path, syscall.O_CLOEXEC|syscall.O_DIRECTORY|syscall.O_RDONLY|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil
	}
	var st syscall.Stat_t
	if syscall.Fstat(fd, &st) != nil || uint64(st.Dev) != f.dev || st.Ino != f.ino || st.Uid != uint32(os.Geteuid()) || st.Mode&07777 != 0700 {
		syscall.Close(fd)
		return nil
	}
	return os.NewFile(uintptr(fd), f.path)
}
func loginRead(dir *os.File, name string) ([]byte, bool) {
	fd, err := plat.Openat(int(dir.Fd()), name, syscall.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err == syscall.ENOENT {
		return nil, true
	}
	if err != nil {
		return nil, false
	}
	file := os.NewFile(uintptr(fd), name)
	defer file.Close()
	var st syscall.Stat_t
	if syscall.Fstat(fd, &st) != nil || st.Nlink != 1 || st.Uid != uint32(os.Geteuid()) || st.Mode != syscall.S_IFREG|0600 || st.Size <= 0 || st.Size > 16<<20 {
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(file, st.Size+1))
	return data, err == nil && int64(len(data)) == st.Size
}
func (f loginFiles) current() bool {
	if f.live != nil {
		return f.live.Load()
	}
	d := f.directory()
	if d == nil {
		return false
	}
	defer d.Close()
	a, ok := loginRead(d, loginAccounts)
	defer clear(a)
	k, valid := loginRead(d, loginKeyFile)
	defer clear(k)
	return ok && valid && f.accounts == page64(pageHash(a)) && f.keys == page64(pageHash(k))
}
func (f *loginFiles) save(name string, value any) bool {
	d := f.directory()
	if d == nil {
		return false
	}
	defer d.Close()
	fd := int(d.Fd())
	temp := ".login-" + page64(pageRandom(18))
	raw := pageJSON(value)
	defer clear(raw)
	if len(raw) == 0 || len(raw) > 16<<20 {
		return false
	}
	handle, err := plat.Openat(fd, temp, syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0600)
	if err != nil {
		return false
	}
	defer plat.Unlinkat(fd, temp)
	file := os.NewFile(uintptr(handle), temp)
	_, err = file.Write(raw)
	flushed := err == nil && file.Sync() == nil
	if file.Close() != nil || !flushed || !f.current() || plat.Renameat(fd, temp, fd, name) != nil || d.Sync() != nil {
		return false
	}
	if name == loginAccounts {
		f.accounts = page64(pageHash(raw))
	} else {
		f.keys = page64(pageHash(raw))
	}
	return f.current()
}

// Keep unknown entries byte-for-byte at the JSON value level. Only mutate
// the single primary account enrolled by this launch.
type loginStore struct {
	Version  int               `json:"version"`
	Accounts []json.RawMessage `json:"accounts"`
	Pending  []loginPending    `json:"pendingRevocations"`
}
type loginPending struct {
	API   string `json:"apiUrl"`
	Token string `json:"token"`
	Since int64  `json:"since"`
}
type loginKeyStore struct {
	Version  int                        `json:"version"`
	Accounts map[string]json.RawMessage `json:"accounts"`
}
type loginRecord struct {
	API     string          `json:"apiUrl"`
	Account string          `json:"accountId"`
	Device  string          `json:"deviceId"`
	Site    string          `json:"siteUrl"`
	Token   string          `json:"token"`
	Profile json.RawMessage `json:"profile"`
	Avatar  json.RawMessage `json:"avatar"`
	Install *string         `json:"installId"`
	Signed  int64           `json:"signedInAt"`
	Checked int64           `json:"checkedAt"`
	Machine json.RawMessage `json:"machine"`
}

func loginUnique(raw []byte) bool {
	if !json.Valid(raw) {
		return false
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var walk func(int) bool
	walk = func(depth int) bool {
		if depth > 64 {
			return false
		}
		t, err := dec.Token()
		if err != nil {
			return false
		}
		if t != json.Delim('{') && t != json.Delim('[') {
			return true
		}
		seen := map[string]bool{}
		for dec.More() {
			if t == json.Delim('{') {
				name, e := dec.Token()
				s, ok := name.(string)
				if e != nil || !ok || seen[s] {
					return false
				}
				seen[s] = true
			}
			if !walk(depth + 1) {
				return false
			}
		}
		_, err = dec.Token()
		return err == nil
	}
	return walk(0)
}
