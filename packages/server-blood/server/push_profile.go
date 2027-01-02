// Profile I/O for the standalone push worker. A lock spans reading,
// claiming an event, sending and pruning; no late result can undo a DELETE.
package main

import "C"

import (
	"encoding/json"
	"io"
	"os"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"ocplace/plat"
)

// The lock kept its name when the records moved to the files of the web server.
const pushLock = "push.blood.json.lock"
const pushLimit = 16 << 20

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
	lock, err := plat.Openat(fd, pushLock, syscall.O_RDWR|syscall.O_CREAT|plat.Safe, 0600)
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
	deadline := parityNow().Add(6 * time.Second)
	for {
		err = plat.TryLock(lock)
		if err == nil {
			if !plat.SameEntry(fd, pushLock, lock) {
				plat.Close(lock)
				plat.Close(fd)
				return -1
			}
			pushLocks.Store(fd, lock)
			return C.int(fd)
		}
		if err != syscall.EWOULDBLOCK || parityNow().After(deadline) {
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

func pushSave(dir int, name string, data []byte) bool {
	if len(data) > pushLimit || !json.Valid(data) {
		return false
	}
	tmp := name + ".pending"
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
	return f.Close() == nil && err == nil && plat.Renameat(dir, tmp, dir, name) == nil && plat.Sync(dir) == nil
}

//export ocpush_save
func ocpush_save(dir C.int, name *C.char, frame *C.char) C.int {
	if pushSave(int(dir), C.GoString(name), []byte(C.GoString(frame))) {
		return 1
	}
	return 0
}

// Returns the size of the file, 0 when it does not exist. A file larger than
// the buffer is not copied: the caller asks again with a larger one.
//
//export ocpush_load
func ocpush_load(dir C.int, name *C.char, out *C.uchar, size C.ulonglong) C.int {
	fd, err := plat.Openat(int(dir), C.GoString(name), syscall.O_RDONLY|plat.Safe, 0)
	if err == syscall.ENOENT {
		return 0
	} else if err != nil {
		return -1
	}
	f := os.NewFile(uintptr(fd), C.GoString(name))
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return -1
	}
	data, err := io.ReadAll(io.LimitReader(f, pushLimit+1))
	if err != nil || len(data) > pushLimit {
		return -1
	}
	if len(data) <= int(size) {
		copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(size)), data)
	}
	return C.int(len(data))
}
