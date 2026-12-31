// Profile I/O for the standalone push worker. A lock spans reading,
// claiming an event, sending and pruning; no late result can undo a DELETE.
package main

import "C"

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/json"
	"io"
	"os"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"ocplace/plat"
)

const pushFile = "push.blood.json"

// UI session verification takes an exclusive lock on the directory. Use a
// distinct, pinned lock file so verifying a grant cannot self-deadlock.
var pushLocks sync.Map

//export ocpush_lock
func ocpush_lock(root *C.char, dev, ino C.ulonglong) C.int {
	fd, err := plat.OpenDir(C.GoString(root))
	if err != nil {
		return -1
	}
	if !plat.CheckDir(fd, uint64(dev), uint64(ino)) || !plat.PushPrivate(fd, true) {
		plat.Close(fd)
		return -1
	}
	lock, err := plat.Openat(fd, pushFile+".lock", syscall.O_RDWR|syscall.O_CREAT|plat.Safe, 0600)
	if err != nil {
		plat.Close(fd)
		return -1
	}
	if !plat.PushPrivate(lock, false) {
		plat.Close(lock)
		plat.Close(fd)
		return -1
	}
	// A stalled profile owner must not block worker shutdown indefinitely.
	deadline := time.Now().Add(6 * time.Second)
	for {
		err = plat.TryLock(lock)
		if err == nil {
			if !plat.SameEntry(fd, pushFile+".lock", lock) {
				plat.Close(lock)
				plat.Close(fd)
				return -1
			}
			pushLocks.Store(fd, lock)
			return C.int(fd)
		}
		if err != syscall.EWOULDBLOCK || time.Now().After(deadline) {
			plat.Close(lock)
			plat.Close(fd)
			return -1
		}
		time.Sleep(10 * time.Millisecond)
	}
}

//export ocpush_unlock
func ocpush_unlock(fd C.int) {
	if lock, ok := pushLocks.LoadAndDelete(int(fd)); ok {
		plat.Close(lock.(int))
		plat.Close(int(fd))
	}
}

func pushSave(dir int, data []byte) bool {
	if len(data) > 262144 || !json.Valid(data) {
		return false
	}
	tmp := pushFile + ".pending"
	if err := plat.Unlinkat(dir, tmp); err != nil && err != syscall.ENOENT {
		return false
	}
	fd, err := plat.Openat(dir, tmp, syscall.O_CREAT|syscall.O_EXCL|syscall.O_WRONLY|plat.Safe, 0600)
	if err != nil {
		return false
	}
	defer plat.Unlinkat(dir, tmp)
	f := os.NewFile(uintptr(fd), tmp)
	_, err = f.Write(data)
	if err == nil {
		err = f.Sync()
	}
	return f.Close() == nil && err == nil && plat.Renameat(dir, tmp, dir, pushFile) == nil && plat.Sync(dir) == nil
}

//export ocpush_save
func ocpush_save(dir C.int, frame *C.char) C.int {
	if pushSave(int(dir), []byte(C.GoString(frame))) {
		return 1
	}
	return 0
}

func pushInitial() ([]byte, error) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	priv, err := k.Bytes()
	if err != nil {
		return nil, err
	}
	pub, err := k.PublicKey.Bytes()
	if err != nil {
		return nil, err
	}
	return json.Marshal(map[string]any{
		"version": 1, "subscriptionsBySession": map[string]any{}, "tokensBySession": map[string]any{}, "claims": []string{},
		"vapidKeys": map[string]string{"publicKey": url64.EncodeToString(pub), "privateKey": url64.EncodeToString(priv), "subject": "mailto:openchamber@localhost"},
	})
}

//export ocpush_load
func ocpush_load(dir C.int, create C.int, out *C.uchar, size C.ulonglong) C.int {
	var data []byte
	fd, err := plat.Openat(int(dir), pushFile, syscall.O_RDONLY|plat.Safe, 0)
	if err == syscall.ENOENT && create == 1 {
		data, err = pushInitial()
		if err != nil || !pushSave(int(dir), data) {
			return -1
		}
	} else if err != nil {
		return -1
	} else {
		f := os.NewFile(uintptr(fd), pushFile)
		defer f.Close()
		if !plat.PushPrivate(fd, false) {
			return -1
		}
		data, err = io.ReadAll(io.LimitReader(f, 262145))
		if err != nil {
			return -1
		}
	}
	if len(data) > int(size) || !json.Valid(data) {
		return -1
	}
	return C.int(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(size)), data))
}
