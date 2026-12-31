package main

import (
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

// kqueue reports that the directory itself went away. Unlike inotify it
// neither names nor counts the entries that changed, so compare the document.
type consentMark struct {
	dir  *os.File
	file consentFile
}

// Any write, replacement or metadata change moves the change time. While the
// document is absent, the directory records that one came and went.
type consentFile struct {
	present bool
	ino     uint64
	size    int64
	changed unix.Timespec
}

func (m consentMark) close() {
	if m.dir != nil {
		m.dir.Close()
	}
}

func (m consentMark) read() (f consentFile, err error) {
	var st unix.Stat_t
	err = unix.Fstatat(int(m.dir.Fd()), "kinds.json", &st, unix.AT_SYMLINK_NOFOLLOW)
	if err == nil {
		return consentFile{true, st.Ino, st.Size, st.Ctim}, nil
	}
	if err != unix.ENOENT {
		return f, err
	}
	if err = unix.Fstat(int(m.dir.Fd()), &st); err == nil && st.Nlink == 0 {
		err = unix.ENOENT
	}
	return consentFile{changed: st.Ctim}, err
}

func consentWatch(dir *os.File) (int, consentMark, error) {
	fail := func(err error) (int, consentMark, error) { return -1, consentMark{}, err }
	pin, err := unix.FcntlInt(dir.Fd(), unix.F_DUPFD_CLOEXEC, 0)
	if err != nil {
		return fail(err)
	}
	mark := consentMark{dir: os.NewFile(uintptr(pin), "account-sync")}
	syscall.ForkLock.RLock()
	queue, err := unix.Kqueue()
	if err == nil {
		unix.CloseOnExec(queue)
	}
	syscall.ForkLock.RUnlock()
	if err != nil {
		mark.close()
		return fail(err)
	}
	var watch unix.Kevent_t
	unix.SetKevent(&watch, pin, unix.EVFILT_VNODE, unix.EV_ADD|unix.EV_CLEAR)
	watch.Fflags = unix.NOTE_DELETE | unix.NOTE_RENAME | unix.NOTE_REVOKE
	if _, err = unix.Kevent(queue, []unix.Kevent_t{watch}, nil, nil); err == nil {
		mark.file, err = mark.read()
	}
	if err != nil {
		unix.Close(queue)
		mark.close()
		return fail(err)
	}
	return queue, mark, nil
}

// The number of publications is unknowable here, so any change counts as
// several and every grant is renewed.
func (c *syncConsent) changes() (int, bool) {
	var events [1]unix.Kevent_t
	n, err := unix.Kevent(c.fd, nil, events[:], &unix.Timespec{})
	if err != nil || n != 0 {
		return 0, false
	}
	now, err := c.mark.read()
	if err != nil {
		return 0, false
	}
	if now == c.mark.file {
		return 0, true
	}
	c.mark.file = now
	return 2, true
}
