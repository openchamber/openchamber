//go:build !windows

package main

import (
	"bufio"
	"context"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// The Unix entry point handles lifecycle commands before exec.
func runLifecycle([]string) bool { return false }

func stdoutTTY() bool {
	var term syscall.Termios
	request := uintptr(0x5401) // Linux TCGETS
	if runtime.GOOS == "darwin" {
		request = 0x40000000 | unsafe.Sizeof(term)<<16 | 't'<<8 | 19 // _IOR('t', 19, struct termios)
	}
	_, _, errno := syscall.Syscall(syscall.SYS_IOCTL, os.Stdout.Fd(), request, uintptr(unsafe.Pointer(&term)))
	return errno == 0
}

func lifecycle(ctx context.Context, args ...string) *exec.Cmd {
	self, err := os.Executable()
	if err != nil {
		return nil
	}
	return exec.CommandContext(ctx, filepath.Join(filepath.Dir(self), "..", "bin", "openchamber-native"), args...)
}

func owners(ctx context.Context, port int) ([]owner, error) {
	args := []string{"--session-owners"}
	if port != 0 {
		args = append(args, strconv.Itoa(port))
	}
	ctx, cancel := context.WithTimeout(ctx, 35*time.Second)
	defer cancel()
	cmd := lifecycle(ctx, args...)
	if cmd == nil {
		return nil, changed
	}
	raw, err := cmd.Output()
	var live []owner
	if err != nil || json.Unmarshal(raw, &live) != nil || live == nil {
		return nil, changed
	}
	return live, nil
}

// Match the accepted half of this exact connection to a descriptor of the
// registered process before HTTP writes. A server on :: has its IPv4
// connections in the IPv6 table.
func (o owner) accepted(ctx context.Context, clientPort int) bool {
	if runtime.GOOS == "darwin" {
		cmd := lifecycle(ctx, "--session-accepted", strconv.Itoa(o.PID), strconv.Itoa(o.Port), strconv.Itoa(clientPort))
		return cmd != nil && cmd.Run() == nil
	}
	for _, path := range []string{"/proc/net/tcp", "/proc/net/tcp6"} {
		if socket := acceptedSocket(path, net.ParseIP(o.address()), o.Port, clientPort); socket != "" {
			return holdsSocket(o.PID, socket) || o.supervisedServerHolds(socket)
		}
	}
	return false
}

func acceptedSocket(path string, address net.IP, serverPort, clientPort int) string {
	table, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer table.Close()
	rows := bufio.NewScanner(table)
	for rows.Scan() {
		fields := strings.Fields(rows.Text())
		if len(fields) < 10 || fields[3] != "01" || fields[9] == "0" {
			continue
		}
		// A connection to an own address starts from the same one, to any 127.x from 127.0.0.1.
		if tableEnd(fields[1], address, serverPort) && (tableEnd(fields[2], address, clientPort) ||
			address.IsLoopback() && tableEnd(fields[2], net.IPv4(127, 0, 0, 1), clientPort)) {
			return "socket:[" + fields[9] + "]"
		}
	}
	return ""
}

// The kernel prints each 32-bit word of an address in the order of the machine.
func tableEnd(field string, address net.IP, port int) bool {
	raw, number, ok := strings.Cut(field, ":")
	if !ok || number != fmt.Sprintf("%04X", port) {
		return false
	}
	words, err := hex.DecodeString(raw)
	if err != nil || len(words) != net.IPv4len && len(words) != net.IPv6len {
		return false
	}
	for i := 0; i < len(words); i += 4 {
		binary.NativeEndian.PutUint32(words[i:], binary.BigEndian.Uint32(words[i:]))
	}
	return address.Equal(net.IP(words))
}

func holdsSocket(pid int, socket string) bool {
	dir := fmt.Sprintf("/proc/%d/fd", pid)
	fds, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, fd := range fds {
		if link, err := os.Readlink(filepath.Join(dir, fd.Name())); err == nil && link == socket {
			return true
		}
	}
	return false
}

// A direct archive server or a global npm install registers its supervisor.
// Only its direct server child from the same package may accept the connection.
func (o owner) supervisedServerHolds(socket string) bool {
	self, err := os.Executable()
	if err != nil {
		return false
	}
	libexec := filepath.Dir(self)
	matches := func(pid int, name string) bool {
		exe, err := os.Stat(fmt.Sprintf("/proc/%d/exe", pid))
		if err != nil {
			return false
		}
		expected, err := os.Stat(filepath.Join(libexec, name))
		return err == nil && os.SameFile(exe, expected)
	}
	if !matches(o.PID, "npm-owner") && !matches(o.PID, "server") {
		return false
	}
	children := fmt.Sprintf("/proc/%d/task/%d/children", o.PID, o.PID)
	raw, err := os.ReadFile(children)
	if err != nil {
		return false
	}
	for _, field := range strings.Fields(string(raw)) {
		pid, err := strconv.Atoi(field)
		if err == nil && matches(pid, "server") && holdsSocket(pid, socket) {
			live, err := os.ReadFile(children)
			return err == nil && slices.Contains(strings.Fields(string(live)), field) && matches(pid, "server")
		}
	}
	return false
}

func discoveredPassword(int) (string, bool, bool) { return "", false, false }
