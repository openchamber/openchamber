package main

/*
#include <windows.h>

// Match index_process.c: only the machine installation's launcher sets up
// Git for Windows' helper paths. SSH needs no Git installation.
static int transport_roots(WCHAR *system, WCHAR *install, int need_git) {
    UINT n = GetSystemWindowsDirectoryW(system, MAX_PATH);
    if (!n || n >= MAX_PATH) return 0;
    if (!need_git) return 1;
    DWORD size = MAX_PATH * sizeof(WCHAR);
    return RegGetValueW(HKEY_LOCAL_MACHINE, L"SOFTWARE\\GitForWindows", L"InstallPath",
        RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY, NULL, install, &size) == ERROR_SUCCESS;
}
*/
import "C"

import (
	"syscall"
	"unsafe"
)

func init() {
	windowsTransportRoots = machineRoots
}

func machineRoots(needGit bool) (string, string) {
	var system, install [C.MAX_PATH]uint16
	var git C.int
	if needGit {
		git = 1
	}
	if C.transport_roots((*C.WCHAR)(unsafe.Pointer(&system[0])), (*C.WCHAR)(unsafe.Pointer(&install[0])), git) == 0 {
		return "", ""
	}
	return syscall.UTF16ToString(system[:]), syscall.UTF16ToString(install[:])
}
