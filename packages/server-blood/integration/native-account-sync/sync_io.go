package main

// #include <stdint.h>
import "C"

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"runtime/cgo"
	"syscall"
	"unsafe"

	"ocplace/plat"
)

// Only a linked provider may open an authenticated, complete listing. Neither
// the launch switch nor files in the profile grant access to an account.
type syncProvider interface {
	current() bool
	snapshot() ([]byte, error)
	commit([]byte) error
	close()
}

var syncOpen = syncAcquire

// Set by the lease owner. True while a lapsed lease waits for an answer.
var syncRenewing = func(dev, ino uint64) bool { return false }
var syncChanged = errors.New("source changed")

// What the account holds for one space cannot be used here. Nothing of it was
// taken, and the service, the lease and the keys still answer.
var syncRefused = errors.New("account data refused")
var syncNewer = errors.New("account data from a newer version")

// Journal entries use provider-owned logical slots. Resolving a slot always
// requires an allowlist; never use journal text as a relative path.
type syncWriteOp struct {
	Name          string
	Before, After []byte
	Authority     []byte `json:",omitempty"`
}
type syncJournal struct {
	Binding []byte
	Writes  []syncWriteOp
}

func syncResume(dir *os.File, journal, binding []byte, current func() bool, apply func(syncWriteOp) error) error {
	var pending syncJournal
	if json.Unmarshal(journal, &pending) != nil || len(binding) == 0 || !bytes.Equal(binding, pending.Binding) || len(pending.Writes) == 0 {
		return os.ErrInvalid
	}
	for _, op := range pending.Writes {
		if !current() {
			return os.ErrPermission
		}
		if err := apply(op); err != nil {
			return err
		}
	}
	if !current() {
		return os.ErrPermission
	}
	if err := plat.Unlinkat(int(dir.Fd()), "journal"); err != nil {
		return err
	}
	return dir.Sync()
}

func syncCommit(dir *os.File, binding []byte, writes []syncWriteOp, current func() bool, apply func(syncWriteOp) error) error {
	journal, err := json.Marshal(syncJournal{binding, writes})
	if err != nil || len(journal) > 64<<20 || !current() {
		return os.ErrInvalid
	}
	if err = syncWrite(dir, "journal", nil, journal); err != nil {
		return err
	}
	return syncResume(dir, journal, binding, current, apply)
}

// Unlike the default "-" used by preference changes, GET status cannot
// resume a journal, export an archive or commit a document.
const syncStatusSelection = "-status"

type syncTxn struct {
	statusGrant                 func() bool
	catalogs                    *syncCatalogs
	profile, dir                *os.File
	original, document, archive []byte
	provider                    syncProvider
	blocked, renewing           bool
	exportMode                  int
	selection                   string
	root, knowledge             string
	round                       *checkRound
}

// Root in a container works on the files of the person who mounted them, as web did.
func syncMine(stat *syscall.Stat_t) bool {
	return os.Geteuid() == 0 || stat.Uid == uint32(os.Geteuid())
}

// The profile can be a container volume of another owner or lie on a disk without modes. Web asked for neither,
// and the server closes its own files at start.
func syncPrivate(file *os.File, mode os.FileMode) bool {
	info, err := file.Stat()
	if err != nil || info.Mode().Type() != mode.Type() {
		return false
	}
	stat := info.Sys().(*syscall.Stat_t)
	return mode.IsDir() || syncMine(stat) && stat.Nlink == 1
}

func syncOpenAt(dir *os.File, name string, flags int) (*os.File, error) {
	fd, err := plat.Openat(int(dir.Fd()), name, flags|syscall.O_NOFOLLOW|syscall.O_CLOEXEC|syscall.O_NONBLOCK, 0600)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(fd), name), nil
}

func syncRead(dir *os.File, name string) ([]byte, error) {
	f, err := syncOpenAt(dir, name, syscall.O_RDONLY)
	if errors.Is(err, syscall.ENOENT) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if !syncPrivate(f, 0600) {
		return nil, os.ErrPermission
	}
	b, err := io.ReadAll(io.LimitReader(f, (64<<20)+1))
	if err != nil || len(b) == 0 || len(b) > 64<<20 {
		return nil, os.ErrInvalid
	}
	return b, nil
}

func syncWrite(dir *os.File, name string, before, data []byte) error {
	return syncWriteChecked(dir, name, before, data, nil)
}

func syncWriteChecked(dir *os.File, name string, before, data []byte, currentOwner func() bool) error {
	if currentOwner != nil && !currentOwner() {
		return accountUnavailable
	}
	var nonce [16]byte
	if _, err := rand.Read(nonce[:]); err != nil {
		return err
	}
	tmp := ".sync-" + hex.EncodeToString(nonce[:])
	f, err := syncOpenAt(dir, tmp, syscall.O_CREAT|syscall.O_EXCL|syscall.O_WRONLY)
	if err != nil {
		return err
	}
	fd := int(dir.Fd())
	defer plat.Unlinkat(fd, tmp)
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	current, err := syncRead(dir, name)
	if err != nil || !bytes.Equal(current, before) {
		return syncChanged
	}
	if currentOwner != nil && !currentOwner() {
		return accountUnavailable
	}
	if err = plat.Renameat(fd, tmp, fd, name); err != nil {
		return err
	}
	return dir.Sync()
}

func (t *syncTxn) close() {
	if t.provider != nil {
		t.provider.close()
	}
	if t.dir != nil {
		t.dir.Close()
	}
	t.profile.Close()
}

func (t *syncTxn) current() bool { return t.round.check(t.admitted) }

func (t *syncTxn) admitted() bool {
	if t.statusGrant != nil && !t.statusGrant() {
		return false
	}
	check, err := syncOpenAt(t.profile, "account-sync", syscall.O_DIRECTORY)
	if err != nil {
		return false
	}
	defer check.Close()
	a, err := t.dir.Stat()
	if err != nil {
		return false
	}
	b, err := check.Stat()
	return err == nil && os.SameFile(a, b) && syncPrivate(check, os.ModeDir|0700) && (t.provider == nil || t.provider.current())
}

//export oc_sync_begin
func oc_sync_begin(path unsafe.Pointer, n, dev, ino C.uint64_t, blocked C.int32_t, selection unsafe.Pointer, size C.uint64_t, root unsafe.Pointer, rlen C.uint64_t, pin unsafe.Pointer, plen C.uint64_t) C.uint64_t {
	if n == 0 || n > 4096 || size > 4096 || rlen > 4096 || plen > 8192 {
		return 0
	}
	fd, err := syscall.Open(C.GoStringN((*C.char)(path), C.int(n)), syscall.O_DIRECTORY|syscall.O_NOFOLLOW|syscall.O_CLOEXEC, 0)
	if err != nil {
		return 0
	}
	t := &syncTxn{profile: os.NewFile(uintptr(fd), "profile"), blocked: blocked != 0, selection: C.GoStringN((*C.char)(selection), C.int(size))}
	t.root = C.GoStringN((*C.char)(root), C.int(rlen))
	t.knowledge = C.GoStringN((*C.char)(pin), C.int(plen))
	keep := false
	defer func() {
		if !keep {
			t.close()
		}
	}()
	var st syscall.Stat_t
	if syscall.Fstat(fd, &st) != nil || uint64(st.Dev) != uint64(dev) || st.Ino != uint64(ino) || !syncPrivate(t.profile, os.ModeDir|0700) {
		return 0
	}
	if err = plat.Mkdirat(fd, "account-sync", 0700); err == nil {
		if t.profile.Sync() != nil {
			return 0
		}
	} else if err != syscall.EEXIST {
		return 0
	}
	t.dir, err = syncOpenAt(t.profile, "account-sync", syscall.O_DIRECTORY)
	if err != nil || !syncPrivate(t.dir, os.ModeDir|0700) || syscall.Flock(int(t.dir.Fd()), syscall.LOCK_EX|syscall.LOCK_NB) != nil {
		return 0
	}
	if !t.blocked {
		// Ask first. A lease that returns in between is simply used.
		renewing := syncRenewing(plat.Device(&st), st.Ino)
		t.provider, err = syncOpen(t)
		if err != nil {
			return 0
		}
		t.renewing = renewing && t.provider == nil
	}
	if t.catalogs != nil {
		// The Blood worker still holds the profile writer. Let it project
		// the public catalogs before snapshot can resume a pending write.
		if !t.catalogCurrent() {
			return 0
		}
	} else if t.provider != nil {
		t.document, err = t.provider.snapshot()
		if err != nil {
			return 0
		}
	} else {
		t.original, err = syncRead(t.dir, "kinds.json")
		if err != nil {
			return 0
		}
		flags := t.original
		if flags == nil {
			flags = []byte("{}")
		}
		if !json.Valid(flags) {
			return 0
		}
		t.document = fmt.Appendf(nil, `{"lease":{"active":false,"renewing":%t,"epoch":1,"allowed":%t,"secrets":%t},"kinds":%s}`, t.renewing, !t.blocked, !t.blocked, flags)
	}
	if !t.current() {
		return 0
	}
	keep = true
	return C.uint64_t(cgo.NewHandle(t))
}

//export oc_sync_current
func oc_sync_current(handle C.uint64_t) C.int32_t {
	if cgo.Handle(handle).Value().(*syncTxn).current() {
		return 1
	}
	return 0
}

//export oc_sync_close
func oc_sync_close(handle C.uint64_t) C.int32_t {
	h := cgo.Handle(handle)
	h.Value().(*syncTxn).close()
	h.Delete()
	return 1
}

//export oc_sync_tasks
func oc_sync_tasks(handle C.uint64_t, step C.int32_t, input unsafe.Pointer, n C.uint64_t) C.int32_t {
	t := cgo.Handle(handle).Value().(*syncTxn)
	p, ok := t.provider.(*syncAccount)
	if !ok || input == nil || n == 0 || n > 64<<20 || !p.taskStep(int(step), C.GoBytes(input, C.int(n))) {
		return 0
	}
	return 1
}

//export oc_sync_save
func oc_sync_save(handle C.uint64_t, input unsafe.Pointer, n C.uint64_t) C.int32_t {
	t := cgo.Handle(handle).Value().(*syncTxn)
	if t.selection == syncStatusSelection || n == 0 || n > 64<<20 || t.document == nil || !t.current() {
		return 0
	}
	data := C.GoBytes(input, C.int(n))
	var err error
	if t.provider != nil {
		err = t.provider.commit(data)
	} else {
		var doc struct{ Kinds map[string]bool }
		if json.Unmarshal(data, &doc) != nil || doc.Kinds == nil {
			return 0
		}
		flags, _ := json.Marshal(doc.Kinds)
		err = syncWrite(t.dir, "kinds.json", t.original, flags)
	}
	if errors.Is(err, syncChanged) {
		return 2
	}
	if err != nil {
		return 0
	}
	t.document = data
	return 1
}

//export oc_sync_read
func oc_sync_read(handle C.uint64_t, secrets C.int32_t, output unsafe.Pointer, n C.uint64_t) C.uint64_t {
	t := cgo.Handle(handle).Value().(*syncTxn)
	if t.document == nil || (t.selection == syncStatusSelection && secrets != -1) || !t.current() {
		return 0
	}
	data := t.document
	if secrets < -1 {
		if t.selection != "tasks" {
			return 0
		}
		if p, ok := t.provider.(*syncAccount); ok {
			data = p.taskRead(int(secrets))
		} else if secrets == -2 {
			data = []byte("{}")
		} else {
			return 0
		}
	}
	if secrets >= 0 {
		if t.provider == nil || t.blocked {
			return 0
		}
		if p, ok := t.provider.(*syncAccount); ok && p.incomplete {
			return 0
		}
		if t.archive == nil || t.exportMode != int(secrets) {
			t.archive = syncArchive(data, secrets == 1)
			t.exportMode = int(secrets)
		}
		data = t.archive
	}
	if len(data) > 64<<20 {
		return 0
	}
	if n == C.uint64_t(len(data)) {
		copy(unsafe.Slice((*byte)(output), len(data)), data)
	}
	return C.uint64_t(len(data))
}
