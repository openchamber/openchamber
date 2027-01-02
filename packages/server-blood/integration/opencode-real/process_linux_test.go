package opencodereal

import (
	"bytes"
	"fmt"
	"os"
	"strconv"
	"strings"
)

func words(pid int, name string) []string {
	raw, _ := os.ReadFile(fmt.Sprintf("/proc/%d/%s", pid, name))
	return strings.Split(strings.Trim(string(raw), "\x00"), "\x00")
}

func parent(pid int) int {
	raw, _ := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	at := bytes.LastIndexByte(raw, ')')
	if at < 0 {
		return 0
	}
	fields := strings.Fields(string(raw[at+1:]))
	if fields[0] == "Z" {
		return 0
	}
	n, _ := strconv.Atoi(fields[1])
	return n
}

func table() []process {
	all, _ := os.ReadDir("/proc")
	out := []process{}
	for _, row := range all {
		pid, err := strconv.Atoi(row.Name())
		if err != nil || parent(pid) == 0 {
			continue
		}
		exe, _ := os.Readlink(fmt.Sprintf("/proc/%d/exe", pid))
		out = append(out, process{pid, strings.TrimSuffix(exe, " (deleted)"), words(pid, "cmdline"), words(pid, "environ")})
	}
	return out
}

// This stand never asks systemd about a service of the person: it has no user session.
func personal() string { return "" }
