package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"os"
	"syscall"
)

// inotify names every change, so nothing else is remembered.
type consentMark struct{}

func (consentMark) close() {}

func consentWatch(dir *os.File) (int, consentMark, error) {
	fd, err := syscall.InotifyInit1(syscall.IN_CLOEXEC | syscall.IN_NONBLOCK)
	if err != nil {
		return -1, consentMark{}, err
	}
	const changes = syscall.IN_ATTRIB | syscall.IN_CREATE | syscall.IN_DELETE | syscall.IN_MODIFY |
		syscall.IN_MOVE | syscall.IN_DELETE_SELF | syscall.IN_MOVE_SELF | syscall.IN_ONLYDIR
	if _, err = syscall.InotifyAddWatch(fd, fmt.Sprintf("/proc/self/fd/%d", dir.Fd()), changes); err != nil {
		syscall.Close(fd)
		return -1, consentMark{}, err
	}
	return fd, consentMark{}, nil
}

// One atomic publication lets us compare switches independently. With
// multiple or in-place edits the intervening values are unknowable.
func (c *syncConsent) changes() (int, bool) {
	var buf [8192]byte
	changes := 0
	for batch := 0; batch < 64; batch++ {
		n, err := syscall.Read(c.fd, buf[:])
		if err == syscall.EAGAIN {
			return changes, true
		}
		if err != nil || n <= 0 {
			return 0, false
		}
		for events := buf[:n]; len(events) > 0; {
			if len(events) < syscall.SizeofInotifyEvent {
				return 0, false
			}
			size := syscall.SizeofInotifyEvent + int(binary.NativeEndian.Uint32(events[12:16]))
			if size <= syscall.SizeofInotifyEvent || size > len(events) {
				// Includes overflow, removal of the watch and directory moves.
				return 0, false
			}
			if bytes.Equal(bytes.TrimRight(events[syscall.SizeofInotifyEvent:size], "\x00"), []byte("kinds.json")) {
				changes++
				if binary.NativeEndian.Uint32(events[4:8]) != syscall.IN_MOVED_TO {
					changes++
				}
			}
			events = events[size:]
		}
	}
	return 0, false
}

