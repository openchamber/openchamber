package main

/*
#include "local.h"

static int paired_open(void) {
	if (!oc_local_peer(15, OC_PACKET, OC_SIBLING)) return -1;
	return fcntl(15, F_DUPFD_CLOEXEC, 16);
}

static int paired_ready(int fd, int64_t end) {
	for (;;) {
		int64_t left = end - oc_packet_clock();
		struct pollfd p = {fd, POLLIN, 0};
		if (left <= 0) return 0;
		int n = poll(&p, 1, left > 5000 ? 5000 : (int)left);
		if (n > 0) return p.revents == POLLIN;
		if (n < 0 && errno != EINTR) return 0;
	}
}

// The kernel names the last process that used the other end. After a whole
// packet arrived, that has to be Core itself, not only a sibling.
static int64_t paired_receive(int fd, pid_t core, int64_t end, void *out, size_t cap) {
	if (!paired_ready(fd, end)) return -1;
	ssize_t n = oc_packet_recv(fd, out, cap);
	if (n <= 0 || n > (ssize_t)cap || oc_local_pid(fd) != core ||
		!oc_local_peer(15, OC_PACKET, OC_SIBLING)) return -1;
	return n;
}

// Returns our end of a pair whose other end the supervisor now holds.
static int paired_offer(int pair[2], const char *generation, size_t size, int64_t end) {
	char reply;
	int sent = oc_local_peer(14, OC_PACKET, OC_SUPERVISOR) &&
		oc_packet_send_fds(14, generation, size, &pair[1], 1);
	close(pair[1]);
	if (sent && paired_ready(pair[0], end) && oc_packet_recv(pair[0], &reply, 1) == 1 &&
		reply == 1 && oc_local_pid(pair[0]) == getppid()) return pair[0];
	close(pair[0]);
	return -1;
}
*/
import "C"

import (
	"os"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

type statusSocket struct {
	fd  C.int
	end C.int64_t
}

func openStatusSocket() *statusSocket {
	fd := C.paired_open()
	if fd < 0 {
		return nil
	}
	return &statusSocket{fd: fd}
}

func (s *statusSocket) deadline(at time.Time) bool {
	s.end = C.oc_packet_clock() + C.int64_t(time.Until(at).Milliseconds())
	return s.fd >= 0
}

func (s *statusSocket) send(packet []byte) bool {
	return s.fd >= 0 && len(packet) > 0 &&
		C.oc_packet_send(s.fd, unsafe.Pointer(&packet[0]), C.size_t(len(packet))) == 1
}

func (s *statusSocket) retire() {
	syscall.Shutdown(15, syscall.SHUT_RDWR)
	if s.fd >= 0 {
		syscall.Close(int(s.fd))
	}
	s.fd = -1
}

func (s *statusSocket) receive(instance string) []byte {
	prefix, _, _ := strings.Cut(instance, "-")
	core, err := strconv.ParseInt(prefix, 10, 32)
	if err != nil || core <= 1 || s.fd < 0 {
		return nil
	}
	data := make([]byte, 128<<10)
	n := C.paired_receive(s.fd, C.pid_t(core), s.end, unsafe.Pointer(&data[0]), C.size_t(len(data)))
	if n <= 0 {
		return nil
	}
	return data[:n]
}

// The own end of a fresh pair, after the supervisor accepted the other one.
func offerLifetime(generation string) *os.File {
	if generation == "" {
		return nil
	}
	text := []byte(generation)
	var pair [2]C.int
	// A child must not inherit either end before both have FD_CLOEXEC.
	syscall.ForkLock.RLock()
	failed := C.oc_packet_pair(&pair[0], 0)
	syscall.ForkLock.RUnlock()
	if failed != 0 {
		return nil
	}
	fd := C.paired_offer(&pair[0], (*C.char)(unsafe.Pointer(&text[0])), C.size_t(len(text)), C.oc_packet_clock()+3000)
	if fd < 0 {
		return nil
	}
	return os.NewFile(uintptr(fd), "account-lifetime")
}
