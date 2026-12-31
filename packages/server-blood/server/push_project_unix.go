//go:build !windows

package main

import (
	"os"
	"strings"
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

func pcUnlink(fd int, name string) error { return plat.Unlinkat(fd, name) }

func pcWithin(profile, path string) bool {
	return path == profile || strings.HasPrefix(path, profile+"/")
}

func pcShared(fd int, directory bool) bool {
	var st syscall.Stat_t
	if syscall.Fstat(fd, &st) != nil || st.Uid != uint32(os.Geteuid()) || st.Mode&0022 != 0 {
		return false
	}
	if directory {
		return st.Mode&syscall.S_IFMT == syscall.S_IFDIR
	}
	return st.Mode&syscall.S_IFMT == syscall.S_IFREG && st.Nlink == 1
}
