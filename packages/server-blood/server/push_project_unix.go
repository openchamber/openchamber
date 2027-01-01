//go:build !windows

package main

import (
	"os"
	"syscall"

	"ocplace/plat"
)

func projectRead(dir *os.Root, name string) (*os.File, error) {
	return dir.OpenFile(name, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
}

func projectParent(_ *os.Root, _ string, info os.FileInfo) bool { return info.IsDir() }

func projectName(name string) string { return name }

func projectID(_ *os.Root, _ string, info os.FileInfo, dev, ino uint64) bool {
	st := info.Sys().(*syscall.Stat_t)
	return uint64(st.Dev) == dev && st.Ino == ino
}

func projectSingle(_ *os.File, info os.FileInfo) bool {
	return info.Sys().(*syscall.Stat_t).Nlink == 1
}

func projectCandidate(_ *os.Root, _ string, info os.FileInfo) bool {
	return projectSingle(nil, info)
}

func projectTemp(dir *os.Root, name string) (*os.File, error) {
	return dir.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
}

func projectMode(f *os.File, mode os.FileMode) error { return f.Chmod(mode) }

const pcNoFollow = plat.Safe

func pcAlive(pid int) bool { return syscall.Kill(pid, 0) != syscall.ESRCH }
