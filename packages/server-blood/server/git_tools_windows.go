package main

/*
#include <windows.h>

static int transport_system(WCHAR *system) {
    UINT n = GetSystemWindowsDirectoryW(system, MAX_PATH);
    return n && n < MAX_PATH;
}
*/
import "C"

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"
)

func init() {
	windowsTransportRoots = machineRoots
}

// The system folder, and Git in the folders host_programs.blood looks in.
func machineRoots(needGit bool) (string, string) {
	var system [C.MAX_PATH]uint16
	if C.transport_system((*C.WCHAR)(unsafe.Pointer(&system[0]))) == 0 {
		return "", ""
	}
	git := ""
	if needGit {
		git = installedGit()
	}
	return syscall.UTF16ToString(system[:]), git
}

func installedGit() string {
	var files []string
	for _, name := range []string{"GIT_BINARY", "OPENCHAMBER_GIT_BINARY"} {
		files = append(files, strings.TrimSpace(os.Getenv(name)))
	}
	for _, folder := range filepath.SplitList(os.Getenv("PATH")) {
		files = append(files, filepath.Join(strings.TrimSpace(folder), "git.exe"))
	}
	for _, name := range []string{"ProgramFiles", "ProgramFiles(x86)", "LocalAppData"} {
		for _, rest := range []string{`Git\cmd`, `Git\bin`, `Git\mingw64\bin`, `Programs\Git\cmd`, `Programs\Git\bin`} {
			files = append(files, filepath.Join(os.Getenv(name), rest, "git.exe"))
		}
	}
	for _, file := range files {
		if info, err := os.Stat(file); filepath.IsAbs(file) && err == nil && !info.IsDir() {
			return file
		}
	}
	return ""
}
