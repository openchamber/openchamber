package main

/*
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdint.h>
#include <sys/stat.h>
#include <unistd.h>
#include <errno.h>

#ifdef _WIN32
#include <windows.h>
#endif

// Each descriptor owns its lock, so ending one of two concurrent requests
// cannot release the other's protection. flock on this file separately
// serializes journal publication and the other push operations.
static int move_range_lock(int fd, uint64_t slot, int exclusive) {
#ifdef _WIN32
    // Session slots are 1..2^32. The whole-range writer must leave the
    // independent profile lock at 0x7fffffff00000000 available.
    OVERLAPPED at = {0};
    at.Offset = (DWORD)slot;
    at.OffsetHigh = (DWORD)(slot >> 32);
    DWORD flags = LOCKFILE_FAIL_IMMEDIATELY | (exclusive ? LOCKFILE_EXCLUSIVE_LOCK : 0);
    return LockFileEx((HANDLE)(intptr_t)fd, flags, 0, 1, slot ? 0 : 1, &at) ? 0 : -1;
#elif defined(__linux__) && defined(F_OFD_SETLK)
	struct flock lock = {0};
	lock.l_type = exclusive ? F_WRLCK : F_RDLCK;
	lock.l_whence = SEEK_SET;
	lock.l_start = slot;
	lock.l_len = slot ? 1 : 0;
	return fcntl(fd, F_OFD_SETLK, &lock);
#else
	return -1;
#endif
}
*/
import "C"

import (
	"encoding/json"
	"hash/crc32"
	"ocplace/plat"
	"os"
	"runtime"
	"sync"
)

// A reservation spans the queue check and the coordinator call. A peer
// transition holds a shorter lease, until moveJournal publishes the phase.
// Neither kind is a substitute for the persisted participant record.
type moveLease struct {
	file    int
	session string
}

var moveReservations, moveTransitions sync.Map

func moveRange(dir int, session string, exclusive bool) (int, error) {
	fd, err := plat.Openat(dir, pushFile+".lock", os.O_RDWR|os.O_CREATE|plat.Safe, 0600)
	if err != nil {
		return -1, errMoveJournal
	}
	if !plat.PushPrivate(fd, false) {
		plat.Close(fd)
		return -1, errMoveJournal
	}
	// A collision merely makes a move wait for another writer. An operation
	// without a single target (e.g. creating a child) takes the full range.
	slot := uint64(0)
	if session != "" {
		slot = 1 + uint64(crc32.ChecksumIEEE([]byte(session)))
	}
	mode := 0
	if exclusive {
		mode = 1
	}
	if C.move_range_lock(C.int(fd), C.uint64_t(slot), C.int(mode)) != 0 || !plat.SameEntry(dir, pushFile+".lock", fd) {
		plat.Close(fd)
		return -1, moveConflict
	}
	return fd, nil
}

func moveReserve(dir int, session string, leases *sync.Map) error {
	if !moveSessionID.MatchString(session) {
		return moveConflict
	}
	fd, err := moveRange(dir, session, true)
	if err != nil {
		return err
	}
	if _, exists := leases.LoadOrStore(dir, moveLease{fd, session}); exists {
		plat.Close(fd)
		return moveConflict
	}
	return nil
}

func moveDrop(dir int, leases *sync.Map) {
	if v, ok := leases.LoadAndDelete(dir); ok {
		plat.Close(v.(moveLease).file)
	}
}

func moveFence(dir int, session string) error {
	if current, ok := moveReservations.Load(dir); ok && current.(moveLease).session == session {
		return nil
	}
	return moveReserve(dir, session, &moveTransitions)
}

func moveFenceDone(dir int) { moveDrop(dir, &moveTransitions) }

//export ocpush_move_reserve
func ocpush_move_reserve(dir C.int, session *C.char) C.int {
	if _, ok := pushLocks.Load(int(dir)); !ok || moveReserve(int(dir), C.GoString(session), &moveReservations) != nil {
		return 0
	}
	return 1
}

//export ocpush_move_drop
func ocpush_move_drop(dir C.int) { moveDrop(int(dir), &moveReservations) }

// Check the journal *after* obtaining the writer lease. A concurrent capture
// must either observe that lease or have published its record first. This
// also protects the very first write after process restart, without a cache.
func moveWriter(dir int, session string) int {
	fd, err := moveRange(dir, session, false)
	if err != nil {
		return -1
	}
	result := fd
	err = moveJournal(dir, func(state *moveState) error {
		if session != "" && state.Redirects[session] != nil {
			result = -2
			return nil
		}
		for _, raw := range state.Participants {
			var entry moveEntry
			if json.Unmarshal(raw, &entry) != nil {
				return errMoveJournal
			}
			if session != "" && session != entry.Session {
				continue
			}
			switch entry.Phase {
			case "released", "discarded":
			case "deleted":
				if session != "" {
					result = -2
				}
			default:
				result = -1
			}
		}
		return nil
	})
	if err != nil {
		result = -3
	}
	if result < 0 {
		plat.Close(fd)
	}
	return result
}

//export ocpush_move_writer
func ocpush_move_writer(path *C.char, dev, ino C.ulonglong, session *C.char) C.longlong {
	dir, err := plat.OpenDir(C.GoString(path))
	if err != nil {
		return -3
	}
	defer plat.Close(dir)
	if !plat.CheckDir(dir, uint64(dev), uint64(ino)) || !plat.PushPrivate(dir, true) {
		return -3
	}
	if runtime.GOOS != "linux" && runtime.GOOS != "windows" {
		folder, e := plat.Openat(dir, "machine-work", plat.Directory|plat.Safe, 0)
		if os.IsNotExist(e) {
			return 0
		}
		if e != nil {
			return -3
		}
		f := os.NewFile(uintptr(folder), "machine-work")
		defer f.Close()
		_, e = plat.Stat(f, "session-moves.json")
		if os.IsNotExist(e) {
			return 0
		}
		return -3
	}
	fd := moveWriter(dir, C.GoString(session))
	if fd < 0 {
		return C.longlong(fd)
	}
	return C.longlong(fd) + 1
}

//export ocpush_move_leave
func ocpush_move_leave(token C.longlong) {
	if token > 0 {
		plat.Close(int(token - 1))
	}
}
