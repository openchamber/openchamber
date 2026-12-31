//go:build !windows

package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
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

// Linux OFF binds IPv4 loopback. Match the accepted half of this exact
// connection to a descriptor of the registered process before HTTP writes.
func (o owner) accepted(ctx context.Context, clientPort int) bool {
	if runtime.GOOS == "darwin" {
		cmd := lifecycle(ctx, "--session-accepted", strconv.Itoa(o.PID), strconv.Itoa(o.Port), strconv.Itoa(clientPort))
		return cmd != nil && cmd.Run() == nil
	}
	table, err := os.Open("/proc/net/tcp")
	if err != nil {
		return false
	}
	defer table.Close()
	server := fmt.Sprintf("0100007F:%04X", o.Port)
	client := fmt.Sprintf("0100007F:%04X", clientPort)
	rows := bufio.NewScanner(table)
	for rows.Scan() {
		fields := strings.Fields(rows.Text())
		if len(fields) < 10 || fields[1] != server || fields[2] != client || fields[3] != "01" || fields[9] == "0" {
			continue
		}
		socket := "socket:[" + fields[9] + "]"
		return holdsSocket(o.PID, socket) || o.npmServerHolds(socket)
	}
	return false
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

// A global npm install registers its supervisor. Only its direct server
// child from the same package may accept the connection on its behalf.
func (o owner) npmServerHolds(socket string) bool {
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
	if !matches(o.PID, "npm-owner") {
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
