// Use the server's own handle-relative operations, ACL checks and file IDs.
package plat

/*
#cgo LDFLAGS: -ladvapi32 -lshell32 -lole32 -lntdll -luuid
#define OCWF_IMPLEMENTATION
#include "winfs.h"
#include <windows.h>
uint32_t ocdl_private_dir(uint64_t, const uint8_t *, uint64_t);
static int open_file(int dir, char *name, int flags) {
    return ocwf_openat(dir, name, flags | OCWF_NOFOLLOW);
}
static int identity(int fd, uint64_t *dev, uint64_t *ino) {
    struct ocwf_stat s;
    if (ocwf_fstat(fd, &s)) return -1;
    *dev = s.st_dev; *ino = (uint64_t)s.st_ino;
    return 0;
}
static int trusted(int fd, int directory, int private) {
    struct ocwf_stat s;
    if (ocwf_fstat(fd, &s) || s.st_uid || (s.st_mode & (private ? 0077 : 0022))) return 0;
    return directory ? S_ISDIR(s.st_mode) : S_ISREG(s.st_mode) && s.st_nlink == 1;
}
static int take(int fd) {
    OVERLAPPED at = {.OffsetHigh = 0x7FFFFFFF};
    if (LockFileEx((HANDLE)(intptr_t)fd, LOCKFILE_EXCLUSIVE_LOCK | LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &at)) return 0;
    return GetLastError();
}
*/
import "C"

import (
	"crypto/rand"
	"os"
	"strings"
	"syscall"
	"unsafe"
)

const (
	Name      = "windows"
	Policy    = `C:\ProgramData\OpenChamber\policy.json`
	Directory = 1 << 28
)

// MinGW errno values are not Go's Windows syscall error numbers.
func result(n C.int, err error) error {
	if n >= 0 {
		return nil
	}
	switch err {
	case syscall.Errno(C.ENOENT):
		return syscall.ENOENT
	case syscall.Errno(C.EEXIST):
		return syscall.EEXIST
	case syscall.Errno(C.EACCES):
		return syscall.EACCES
	case syscall.Errno(C.ELOOP):
		return syscall.ELOOP
	case syscall.Errno(C.ENOTDIR):
		return syscall.ENOTDIR
	}
	return syscall.EIO
}
func OpenDir(path string) (int, error) { return Openat(C.OCWF_CWD, path, Directory, 0) }
func Openat(dir int, name string, flags int, mode uint32) (int, error) {
	if strings.IndexByte(name, 0) >= 0 || flags & ^(os.O_CREATE|os.O_EXCL|os.O_RDWR|os.O_WRONLY|Directory) != 0 {
		return -1, syscall.EINVAL
	}
	if name == "." && flags == Directory {
		n, e := C.ocwf_dup(C.int(dir))
		return int(n), result(n, e)
	}
	p := C.CString(name)
	defer C.free(unsafe.Pointer(p))
	var mask C.int
	if flags&Directory != 0 {
		mask |= C.OCWF_DIR
	}
	if flags&os.O_RDWR != 0 {
		mask |= C.OCWF_BOTH
	}
	if flags&os.O_WRONLY != 0 {
		mask |= C.OCWF_WRITE
	}
	if flags&os.O_CREATE != 0 {
		mask |= C.OCWF_CREATE | C.OCWF_EXCL
	}
	n, e := C.open_file(C.int(dir), p, mask)
	if flags&os.O_CREATE != 0 && flags&os.O_EXCL == 0 && result(n, e) == syscall.EEXIST {
		n, e = C.open_file(C.int(dir), p, mask&^(C.OCWF_CREATE|C.OCWF_EXCL))
	}
	return int(n), result(n, e)
}
func Close(fd int) error { return syscall.CloseHandle(syscall.Handle(fd)) }
func ID(fd int) (uint64, uint64, error) {
	var dev, ino C.uint64_t
	n, e := C.identity(C.int(fd), &dev, &ino)
	return uint64(dev), uint64(ino), result(n, e)
}
func CheckDir(fd int, dev, ino uint64) bool {
	a, b, e := ID(fd)
	return e == nil && a == dev && b == ino && Shared(fd, true)
}
func Private(fd int, directory bool) bool {
	return C.trusted(C.int(fd), C.int(boolInt(directory)), 1) != 0
}
func Shared(fd int, directory bool) bool {
	return C.trusted(C.int(fd), C.int(boolInt(directory)), 0) != 0
}
func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
func Sync(fd int) error { n, e := C.ocwf_sync(C.int(fd)); return result(n, e) }
func TryLock(fd int) error {
	code := C.take(C.int(fd))
	if code == 0 {
		return nil
	}
	if code == C.ERROR_LOCK_VIOLATION {
		return syscall.EWOULDBLOCK
	}
	return syscall.Errno(code)
}
func Lock(dir int) (*os.File, error) {
	const name = ".openchamber.lock"
	fd, e := Openat(dir, name, os.O_CREATE|os.O_RDWR, 0600)
	if e != nil {
		return nil, e
	}
	f := os.NewFile(uintptr(fd), name)
	if !Private(fd, false) {
		f.Close()
		return nil, syscall.EACCES
	}
	if e = TryLock(fd); e != nil {
		f.Close()
		return nil, e
	}
	if !SameEntry(dir, name, fd) {
		f.Close()
		return nil, syscall.EBUSY
	}
	return f, nil
}
func SameEntry(dir int, name string, fd int) bool {
	other, e := Openat(dir, name, os.O_RDONLY, 0)
	if e != nil {
		return false
	}
	defer Close(other)
	a, b, e := ID(fd)
	x, y, err := ID(other)
	return e == nil && err == nil && a == x && b == y
}
func Mkdirat(dir int, name string, mode uint32) error {
	if len(name) == 0 {
		return syscall.EINVAL
	}
	code := C.ocdl_private_dir(C.uint64_t(dir), (*C.uint8_t)(unsafe.Pointer(unsafe.StringData(name))), C.uint64_t(len(name)))
	if code == 0 {
		return nil
	}
	if code == C.ERROR_ALREADY_EXISTS {
		return syscall.EEXIST
	}
	return syscall.Errno(code)
}
func Unlinkat(dir int, name string) error {
	if strings.IndexByte(name, 0) >= 0 {
		return syscall.EINVAL
	}
	p := C.CString(name)
	defer C.free(unsafe.Pointer(p))
	n, e := C.ocwf_unlinkat(C.int(dir), p, 0)
	err := result(n, e)
	if err != syscall.EIO {
		return err
	}
	// Some filesystems reject FileDispositionInfoEx on a hard link.
	// Validate the component with winfs before using the pinned root's
	// ordinary file removal. Never retry a directory or a reparse point.
	fd, openErr := Openat(dir, name, os.O_RDONLY, 0)
	if openErr != nil {
		return err
	}
	f := os.NewFile(uintptr(fd), name)
	defer f.Close()
	info, statErr := f.Stat()
	if statErr != nil || !info.Mode().IsRegular() {
		return err
	}
	root, rootErr := Root(dir)
	if rootErr != nil {
		return rootErr
	}
	defer root.Close()
	current, statErr := root.Lstat(name)
	if statErr != nil || !os.SameFile(info, current) {
		return err
	}
	return root.Remove(name)
}
func Renameat(from int, old string, to int, name string) error {
	return publish(from, old, to, name, false)
}
func Link(dir *os.File, old, name string) error {
	return publish(int(dir.Fd()), old, int(dir.Fd()), name, true)
}
func publish(from int, old string, to int, name string, link bool) error {
	if strings.IndexByte(name, 0) >= 0 || strings.IndexByte(old, 0) >= 0 {
		return syscall.EINVAL
	}
	a, b := C.CString(old), C.CString(name)
	defer C.free(unsafe.Pointer(a))
	defer C.free(unsafe.Pointer(b))
	if link {
		n, e := C.ocwf_linkat(C.int(from), a, C.int(to), b)
		return result(n, e)
	}
	n, e := C.ocwf_renameat(C.int(from), a, C.int(to), b, 0)
	return result(n, e)
}
func Temp(dir *os.File, prefix string) (*os.File, error) {
	name := prefix + rand.Text()
	fd, e := Openat(int(dir.Fd()), name, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if e != nil {
		return nil, e
	}
	return os.NewFile(uintptr(fd), name), nil
}
func Stat(dir *os.File, name string) (os.FileInfo, error) {
	fd, e := Openat(int(dir.Fd()), name, os.O_RDONLY, 0)
	if e == syscall.ENOENT {
		return nil, os.ErrNotExist
	}
	if e != nil {
		return nil, e
	}
	f := os.NewFile(uintptr(fd), name)
	defer f.Close()
	return f.Stat()
}
func Regular(i os.FileInfo) bool   { return i.Mode().IsRegular() }
func Modified(i os.FileInfo) int64 { return i.ModTime().UnixMilli() }

// os.OpenRoot accepts only a path. Verify the pinned result, not a second path lookup.
func Root(dir int) (*os.Root, error) {
	buf := make([]uint16, 32768)
	n := C.GetFinalPathNameByHandleW(C.HANDLE(unsafe.Pointer(uintptr(dir))), (*C.WCHAR)(unsafe.Pointer(&buf[0])), C.DWORD(len(buf)), 0)
	if n == 0 || int(n) >= len(buf) {
		return nil, syscall.EINVAL
	}
	root, e := os.OpenRoot(syscall.UTF16ToString(buf[:n]))
	if e != nil {
		return nil, e
	}
	f, e := root.Open(".")
	if e != nil {
		root.Close()
		return nil, e
	}
	defer f.Close()
	dev, ino, e := ID(dir)
	if e != nil || !CheckDir(int(f.Fd()), dev, ino) {
		root.Close()
		return nil, syscall.EACCES
	}
	return root, nil
}

// Openat always sets OCWF_NOFOLLOW and creates non-inheritable handles.
const Safe = 0

func PushPrivate(fd int, directory bool) bool { return Private(fd, directory) }
func ReadKey(path string) (*os.File, error) {
	fd, e := Openat(C.OCWF_CWD, path, os.O_RDONLY, 0)
	if e != nil {
		return nil, e
	}
	return os.NewFile(uintptr(fd), path), nil
}
func KeyOwner(f *os.File, info os.FileInfo) bool { return Private(int(f.Fd()), false) }
func RelayFile(root *os.Root, name string) (*os.File, error) {
	before, e := root.Lstat(name)
	if e != nil {
		return nil, e
	}
	if !before.Mode().IsRegular() {
		return nil, syscall.EACCES
	}
	f, e := root.Open(name)
	if e != nil {
		return nil, e
	}
	after, e := f.Stat()
	if e != nil || !os.SameFile(before, after) {
		f.Close()
		return nil, syscall.EACCES
	}
	return f, nil
}
func RelayOwner(f *os.File, info os.FileInfo, identity bool) bool {
	if identity {
		return Private(int(f.Fd()), false)
	}
	return Shared(int(f.Fd()), false)
}
