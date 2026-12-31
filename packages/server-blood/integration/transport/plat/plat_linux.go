package plat

import (
	"os"
	"strconv"
	"syscall"

	"golang.org/x/sys/unix"
)

const (
	Name   = "linux"
	Policy = "/etc/openchamber/policy.json"
)

func Changed(st *syscall.Stat_t) syscall.Timespec { return st.Ctim }

func Pair() ([2]int, error) {
	return syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_STREAM|syscall.SOCK_CLOEXEC, 0)
}

func Departed(fd int) bool {
	p := []unix.PollFd{{Fd: int32(fd), Events: unix.POLLRDHUP}}
	for {
		n, err := unix.Poll(p, 0)
		if err != syscall.EINTR {
			return err != nil || n > 0
		}
	}
}

// Root opens the directory that dir already pins.
func Root(dir int) (*os.Root, error) { return os.OpenRoot("/proc/self/fd/" + strconv.Itoa(dir)) }
