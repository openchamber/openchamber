package main

import (
	"os"
	"strings"
	"syscall"

	"ocplace/plat"
)

// Each component has to match its on-disk name. Otherwise an NTFS short
// name could apply the ignore rules of a different path.
func projectParent(dir *os.Root, name string, info os.FileInfo) bool {
	if !info.IsDir() {
		return false
	}
	f, err := projectAt(dir, name, plat.Directory)
	if err != nil {
		return false
	}
	defer f.Close()
	actual, err := f.Stat()
	return err == nil && os.SameFile(info, actual) && plat.Shared(int(f.Fd()), true)
}

func projectRead(dir *os.Root, name string) (*os.File, error) {
	return projectAt(dir, name, os.O_RDONLY)
}

func projectName(name string) string { return strings.ToUpper(name) }

// Use the same volume and file ID format as Blood's directory pins.
func projectID(root *os.Root, name string, info os.FileInfo, dev, ino uint64) bool {
	f, err := root.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	actual, err := f.Stat()
	return err == nil && os.SameFile(info, actual) && plat.CheckDir(int(f.Fd()), dev, ino)
}

func projectSingle(f *os.File, _ os.FileInfo) bool {
	var st syscall.ByHandleFileInformation
	return syscall.GetFileInformationByHandle(syscall.Handle(f.Fd()), &st) == nil &&
		st.NumberOfLinks == 1 && st.FileAttributes&syscall.FILE_ATTRIBUTE_REPARSE_POINT == 0
}

func projectCandidate(dir *os.Root, name string, info os.FileInfo) bool {
	f, err := projectRead(dir, name)
	if err != nil {
		return false
	}
	defer f.Close()
	actual, err := f.Stat()
	return err == nil && os.SameFile(info, actual) && projectSingle(f, actual)
}

// Windows ignores the permission argument to os.Root.OpenFile. Create the
// unpublished file with a private DACL relative to the pinned parent handle.
func projectTemp(dir *os.Root, name string) (*os.File, error) {
	return projectAt(dir, name, os.O_CREATE|os.O_EXCL|os.O_WRONLY)
}

func projectAt(dir *os.Root, name string, flags int) (*os.File, error) {
	parent, err := dir.Open(".")
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	fd, err := plat.Openat(int(parent.Fd()), name, flags, 0600)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(fd), name), nil
}

func projectMode(f *os.File, _ os.FileMode) error {
	if !plat.Private(int(f.Fd()), false) {
		return badProjectFile
	}
	return nil
}
