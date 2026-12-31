package plat

import (
	"bytes"
	"os"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/unix"
)

const (
	Name   = "darwin"
	Policy = "/Library/Application Support/OpenChamber/policy.json"
)

func Changed(st *syscall.Stat_t) syscall.Timespec { return st.Ctimespec }

func Pair() ([2]int, error) {
	syscall.ForkLock.RLock()
	defer syscall.ForkLock.RUnlock()
	pair, err := syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_STREAM, 0)
	if err == nil {
		syscall.CloseOnExec(pair[0])
		syscall.CloseOnExec(pair[1])
	}
	return pair, err
}

// Departed reports a closed peer even while unread data is queued.
func Departed(fd int) bool {
	syscall.ForkLock.RLock()
	queue, err := unix.Kqueue()
	if err == nil {
		unix.CloseOnExec(queue)
	}
	syscall.ForkLock.RUnlock()
	if err != nil {
		return true
	}
	defer unix.Close(queue)
	var watch unix.Kevent_t
	unix.SetKevent(&watch, fd, unix.EVFILT_READ, unix.EV_ADD)
	var events [1]unix.Kevent_t
	n, err := unix.Kevent(queue, []unix.Kevent_t{watch}, events[:], &unix.Timespec{})
	return err != nil || n != 0 && events[0].Flags&(unix.EV_EOF|unix.EV_ERROR) != 0
}

// F_GETPATH takes an address as an integer, so the buffer must never move.
var located struct {
	sync.Mutex
	path [unix.PathMax]byte
}

// Root opens the directory that dir already pins. The path only locates it:
// a directory that was moved or replaced meanwhile has another identity.
func Root(dir int) (*os.Root, error) {
	located.Lock()
	defer located.Unlock()
	if _, err := unix.FcntlInt(uintptr(dir), unix.F_GETPATH, int(uintptr(unsafe.Pointer(&located.path[0])))); err != nil {
		return nil, err
	}
	end := bytes.IndexByte(located.path[:], 0)
	if end <= 0 {
		return nil, syscall.ENAMETOOLONG
	}
	root, err := os.OpenRoot(string(located.path[:end]))
	if err != nil {
		return nil, err
	}
	var pinned syscall.Stat_t
	opened, err := root.Stat(".")
	if err != nil || syscall.Fstat(dir, &pinned) != nil {
		root.Close()
		return nil, syscall.ESTALE
	}
	st, ok := opened.Sys().(*syscall.Stat_t)
	if !ok || st.Dev != pinned.Dev || st.Ino != pinned.Ino {
		root.Close()
		return nil, syscall.ESTALE
	}
	return root, nil
}
