//go:build !windows

package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
)

type moveStorePin struct {
	pid   int
	path  string
	proc  os.FileInfo
	files [3]os.FileInfo
}

// Only the owned child may identify the store. A profile path, request path
// or a second database with the same receipt is not a launch identity.
func moveStoreFile(pid int) (moveStorePin, error) {
	var pin moveStorePin
	if runtime.GOOS != "linux" || pid <= 0 {
		return pin, errMoveStore
	}
	proc := "/proc/" + strconv.Itoa(pid)
	info, err := os.Stat(proc)
	if err != nil {
		return pin, errMoveStore
	}
	pin.pid, pin.proc = pid, info
	fds, err := os.ReadDir(proc + "/fd")
	if err != nil {
		return pin, errMoveStore
	}
	open := make(map[string]os.FileInfo)
	for _, entry := range fds {
		fd := proc + "/fd/" + entry.Name()
		path, err := os.Readlink(fd)
		if err != nil || !strings.HasSuffix(filepath.Dir(path), "/opencode") {
			continue
		}
		switch filepath.Base(path) {
		case "opencode.db", "opencode.db-wal", "opencode.db-shm":
			stat, err := os.Stat(fd)
			if err != nil || !stat.Mode().IsRegular() {
				return pin, errMoveStore
			}
			open[path] = stat
			if filepath.Base(path) == "opencode.db" {
				pin.path = path
			}
		}
	}
	if pin.path == "" || len(open) != len(pin.files) {
		return pin, errMoveStore
	}
	for i, suffix := range []string{"", "-wal", "-shm"} {
		path := pin.path + suffix
		stat, err := os.Lstat(path)
		if err != nil || open[path] == nil || !os.SameFile(open[path], stat) {
			return pin, errMoveStore
		}
		meta, ok := stat.Sys().(*syscall.Stat_t)
		if !ok || meta.Nlink != 1 || int(meta.Uid) != os.Geteuid() {
			return pin, errMoveStore
		}
		pin.files[i] = stat
	}
	return pin, nil
}

func (pin moveStorePin) current() bool {
	now, err := moveStoreFile(pin.pid)
	if err != nil || pin.path != now.path || !os.SameFile(pin.proc, now.proc) {
		return false
	}
	for i, before := range pin.files {
		if !os.SameFile(before, now.files[i]) {
			return false
		}
	}
	return true
}
