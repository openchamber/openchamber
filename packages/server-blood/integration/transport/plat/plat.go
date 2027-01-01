// Package plat holds the calls whose names, types or guarantees differ
// between Linux and Darwin. Directories stay pinned by descriptor on both.
package plat

import (
	"crypto/rand"
	"net"
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

func Openat(dir int, name string, flags int, mode uint32) (int, error) {
	return unix.Openat(dir, name, flags, mode)
}

func Mkdirat(dir int, name string, mode uint32) error { return unix.Mkdirat(dir, name, mode) }

func Unlinkat(dir int, name string) error { return unix.Unlinkat(dir, name, 0) }

func Renameat(from int, old string, to int, name string) error {
	return unix.Renameat(from, old, to, name)
}

// Link publishes a finished file only if the name is still free.
func Link(dir *os.File, old, name string) error {
	return unix.Linkat(int(dir.Fd()), old, int(dir.Fd()), name, 0)
}

// Temp returns a private file whose Name is relative to dir.
func Temp(dir *os.File, prefix string) (*os.File, error) {
	for range 16 {
		name := prefix + rand.Text()
		fd, err := unix.Openat(int(dir.Fd()), name, unix.O_RDWR|unix.O_CREAT|unix.O_EXCL|unix.O_NOFOLLOW|unix.O_CLOEXEC, 0600)
		if err == unix.EEXIST {
			continue
		}
		if err != nil {
			return nil, err
		}
		return os.NewFile(uintptr(fd), name), nil
	}
	return nil, unix.EEXIST
}

// Stat never follows a link in the last component.
func Stat(dir *os.File, name string) (unix.Stat_t, error) {
	var st unix.Stat_t
	err := unix.Fstatat(int(dir.Fd()), name, &st, unix.AT_SYMLINK_NOFOLLOW)
	if err == unix.ENOENT {
		return st, os.ErrNotExist
	}
	return st, err
}

func Regular(st unix.Stat_t) bool { return uint32(st.Mode)&unix.S_IFMT == unix.S_IFREG }

func Modified(st unix.Stat_t) int64 {
	return int64(st.Mtim.Sec)*1000 + int64(st.Mtim.Nsec)/1000000
}

// Device matches the identifier the server takes from the C library.
func Device(st *syscall.Stat_t) uint64 { return uint64(st.Dev) }

func Mode(st *syscall.Stat_t) uint32 { return uint32(st.Mode) }

const (
	Directory = syscall.O_DIRECTORY
	Safe      = syscall.O_NOFOLLOW | syscall.O_CLOEXEC | syscall.O_NONBLOCK
	Docker    = "/usr/bin/docker"
	Daemon    = "unix:///var/run/docker.sock"
	Git       = "/usr/bin/git"
)

func DockerEnv(cmd *Cmd) {
	cmd.Dir = "/"
	cmd.Env = []string{"PATH=/usr/bin:/bin", "LANG=C", "HOME=/nonexistent"}
}
func Executable(path string) bool { return syscall.Access(path, 1) == nil }
func OpenDir(path string) (int, error) {
	return syscall.Open(path, Directory|syscall.O_NOFOLLOW|syscall.O_CLOEXEC|syscall.O_RDONLY, 0)
}
func Close(fd int) error   { return syscall.Close(fd) }
func Sync(fd int) error    { return syscall.Fsync(fd) }
func TryLock(fd int) error { return syscall.Flock(fd, syscall.LOCK_EX|syscall.LOCK_NB) }
func Lock(fd int) (*os.File, error) {
	// The duplicate keeps the same open-file description and flock lifetime.
	d, e := unix.FcntlInt(uintptr(fd), unix.F_DUPFD_CLOEXEC, 0)
	if e != nil {
		return nil, e
	}
	if e = TryLock(d); e != nil {
		syscall.Close(d)
		return nil, e
	}
	return os.NewFile(uintptr(d), "directory lock"), nil
}
// The folder can be a container volume of another owner. The files in it are checked one by one.
func CheckDir(fd int, dev, ino uint64) bool {
	var st syscall.Stat_t
	return syscall.Fstat(fd, &st) == nil && Device(&st) == dev && st.Ino == ino && Mode(&st)&syscall.S_IFMT == syscall.S_IFDIR
}
func Private(fd int, directory bool) bool {
	var st syscall.Stat_t
	if syscall.Fstat(fd, &st) != nil || os.Geteuid() != 0 && st.Uid != uint32(os.Geteuid()) || Mode(&st)&0077 != 0 {
		return false
	}
	if directory {
		return Mode(&st)&syscall.S_IFMT == syscall.S_IFDIR
	}
	return Mode(&st)&syscall.S_IFMT == syscall.S_IFREG && st.Nlink == 1
}
func PushPrivate(fd int, directory bool) bool {
	var st syscall.Stat_t
	if directory {
		return syscall.Fstat(fd, &st) == nil && Mode(&st)&syscall.S_IFMT == syscall.S_IFDIR
	}
	return Private(fd, false) && syscall.Fstat(fd, &st) == nil && Mode(&st)&0777 == 0600
}
func SameEntry(dir int, name string, fd int) bool {
	var a syscall.Stat_t
	var b unix.Stat_t
	return syscall.Fstat(fd, &a) == nil && unix.Fstatat(dir, name, &b, unix.AT_SYMLINK_NOFOLLOW) == nil && a.Dev == b.Dev && a.Ino == b.Ino
}
func RelayFile(root *os.Root, name string) (*os.File, error) {
	return root.OpenFile(name, os.O_RDONLY|Safe, 0)
}
// The old server asked nothing of the rights of these files, and a restored copy leaves 0644.
func RelayOwner(_ *os.File, info os.FileInfo, _ bool) bool {
	st := info.Sys().(*syscall.Stat_t)
	return st.Nlink == 1 && (os.Geteuid() == 0 || st.Uid == uint32(os.Geteuid()))
}

// Bridge starts cmd and joins its input and output into one stream. `ended`
// hears how it ended, before the stream says so.
func Bridge(cmd *Cmd, ended func(error)) (net.Conn, error) {
	pair, err := Pair()
	if err != nil {
		return nil, err
	}
	parent := os.NewFile(uintptr(pair[0]), "space-parent")
	child := os.NewFile(uintptr(pair[1]), "space-child")
	defer parent.Close()
	defer child.Close()
	conn, err := net.FileConn(parent)
	if err != nil {
		return nil, err
	}
	cmd.Stdin, cmd.Stdout = child, child
	if err = cmd.Start(); err != nil {
		conn.Close()
		return nil, err
	}
	go func() { ended(cmd.Wait()) }()
	return conn, nil
}

func ID(fd int) (uint64, uint64, error) {
	var st syscall.Stat_t
	err := syscall.Fstat(fd, &st)
	return Device(&st), st.Ino, err
}
