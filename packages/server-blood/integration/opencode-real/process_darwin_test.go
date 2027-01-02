package opencodereal

import (
	"encoding/binary"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"unsafe"
)

// The program, the arguments and the environment of a process, as the server reads them too. The output of ps
// cannot be told apart once the process has a new title.
func launch(pid int, room []byte) (string, []string, []string) {
	query := [3]int32{1, 49, int32(pid)} // CTL_KERN, KERN_PROCARGS2
	size := uintptr(len(room))
	_, _, code := syscall.Syscall6(syscall.SYS___SYSCTL, uintptr(unsafe.Pointer(&query[0])), 3,
		uintptr(unsafe.Pointer(&room[0])), uintptr(unsafe.Pointer(&size)), 0, 0)
	if code != 0 || size < 4 {
		return "", nil, nil
	}
	count := int(binary.LittleEndian.Uint32(room))
	exe, rest, _ := strings.Cut(string(room[4:size]), "\x00")
	rest = strings.TrimLeft(rest, "\x00")
	args := []string{}
	for ; count > 0; count-- {
		var word string
		word, rest, _ = strings.Cut(rest, "\x00")
		args = append(args, word)
	}
	for len(args) > 1 && args[len(args)-1] == "" {
		args = args[:len(args)-1]
	}
	env, _, _ := strings.Cut(strings.TrimLeft(rest, "\x00"), "\x00\x00")
	if real, err := filepath.EvalSymlinks(exe); err == nil {
		exe = real
	}
	return exe, args, strings.Split(env, "\x00")
}

func parent(pid int) int {
	out, _ := exec.Command("/bin/ps", "-o", "ppid=,stat=", "-p", strconv.Itoa(pid)).Output()
	fields := strings.Fields(string(out))
	if len(fields) < 2 || strings.HasPrefix(fields[1], "Z") {
		return 0
	}
	n, _ := strconv.Atoi(fields[0])
	return n
}

func table() []process {
	rows, _ := exec.Command("/bin/ps", "-axo", "pid=,uid=,stat=").Output()
	out, room := []process{}, make([]byte, 1<<20+4)
	for _, row := range strings.Split(string(rows), "\n") {
		fields := strings.Fields(row)
		if len(fields) < 3 || fields[1] != strconv.Itoa(os.Geteuid()) || strings.HasPrefix(fields[2], "Z") {
			continue
		}
		pid, _ := strconv.Atoi(fields[0])
		exe, args, env := launch(pid, room)
		out = append(out, process{pid, exe, args, env})
	}
	return out
}

// launchd knows services by the user, not by HOME, so the one of the person is visible from a stand. The stand never
// installs or restarts one, and this number proves it. Empty when there is no such service.
func personal() string {
	out, err := exec.Command("/bin/launchctl", "list", "dev.openchamber.web").Output()
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(out), "\n") {
		if strings.Contains(line, `"PID"`) {
			return strings.TrimSpace(line)
		}
	}
	return fmt.Sprint("loaded without a process")
}
