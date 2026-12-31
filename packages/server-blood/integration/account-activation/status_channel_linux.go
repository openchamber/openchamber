package main

import (
	"net"
	"os"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type statusSocket struct{ *net.UnixConn }

func openStatusSocket() *statusSocket {
	const fd = 15
	peer, err := syscall.GetsockoptUcred(fd, syscall.SOL_SOCKET, syscall.SO_PEERCRED)
	kind, kerr := syscall.GetsockoptInt(fd, syscall.SOL_SOCKET, syscall.SO_TYPE)
	if err != nil || kerr != nil || kind != syscall.SOCK_SEQPACKET || int(peer.Pid) != os.Getppid() ||
		peer.Pid <= 1 || peer.Uid != uint32(os.Geteuid()) ||
		syscall.SetsockoptInt(fd, syscall.SOL_SOCKET, syscall.SO_PASSCRED, 1) != nil {
		return nil
	}
	n, _, errno := syscall.Syscall(syscall.SYS_FCNTL, fd, syscall.F_DUPFD_CLOEXEC, 16)
	if errno != 0 {
		return nil
	}
	file := os.NewFile(n, "paired-status")
	defer file.Close()
	conn, err := net.FileConn(file)
	if err != nil {
		return nil
	}
	socket, ok := conn.(*net.UnixConn)
	if !ok {
		conn.Close()
		return nil
	}
	return &statusSocket{socket}
}

func (s *statusSocket) deadline(at time.Time) bool { return s.SetDeadline(at) == nil }

func (s *statusSocket) send(packet []byte) bool {
	n, err := s.Write(packet)
	return err == nil && n == len(packet)
}

func (s *statusSocket) retire() {
	syscall.Shutdown(15, syscall.SHUT_RDWR)
	s.Close()
}

// The Unix peer credential at creation identifies the supervisor. For every
// packet also require the sender PID bound by the supervisor's live pidfd.
func (s *statusSocket) receive(instance string) []byte {
	data := make([]byte, 128<<10)
	control := make([]byte, syscall.CmsgSpace(syscall.SizeofUcred))
	n, m, flags, _, err := s.ReadMsgUnix(data, control)
	if err != nil || n == 0 || flags&(syscall.MSG_TRUNC|syscall.MSG_CTRUNC) != 0 {
		return nil
	}
	messages, err := syscall.ParseSocketControlMessage(control[:m])
	if err != nil || len(messages) != 1 {
		return nil
	}
	cred, err := syscall.ParseUnixCredentials(&messages[0])
	if err != nil || cred.Uid != uint32(os.Geteuid()) || !strings.HasPrefix(instance, strconv.Itoa(int(cred.Pid))+"-") {
		return nil
	}
	return data[:n]
}

// The own end of a fresh pair, after the supervisor accepted the other one.
func offerLifetime(generation string) *os.File {
	pair, err := syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_SEQPACKET|syscall.SOCK_CLOEXEC, 0)
	if err != nil {
		return nil
	}
	defer syscall.Close(pair[1])
	f := os.NewFile(uintptr(pair[0]), "account-lifetime")
	// Arm the deadline before transferring ownership to the supervisor.
	timeout := syscall.Timeval{Sec: 3}
	var reply [1]byte
	if syscall.SetsockoptTimeval(pair[0], syscall.SOL_SOCKET, syscall.SO_RCVTIMEO, &timeout) != nil ||
		syscall.Sendmsg(14, []byte(generation), syscall.UnixRights(pair[1]), nil, syscall.MSG_DONTWAIT|syscall.MSG_NOSIGNAL) != nil {
		f.Close()
		return nil
	}
	n, err := f.Read(reply[:])
	if err != nil || n != 1 || reply[0] != 1 {
		f.Close()
		return nil
	}
	return f
}
