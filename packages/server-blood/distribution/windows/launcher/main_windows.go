// Native entry points for the direct server and its private Node runtime.
package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Join before spawn. The handle is not inherited, so even termination during
// CreateProcess cannot leave an unowned server or one of its descendants.
func ownTree() error {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return err
	}
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	_, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits)))
	if err == nil {
		err = windows.AssignProcessToJobObject(job, windows.CurrentProcess())
	}
	if err != nil {
		windows.CloseHandle(job)
	}
	// On success the kernel closes our sole handle on process exit.
	return err
}

func discover(root string) error {
	if os.Getenv("OPENCHAMBER_LOCAL_DIRECTORY") == "" || len(os.Getenv("OPENCHAMBER_LOCAL_TOKEN")) < 32 ||
		(os.Getenv("OPENCHAMBER_LOCAL_PROFILE") == "" && os.Getenv("OPENCHAMBER_LOCAL_PERSISTENT") == "") {
		return nil
	}
	for _, key := range []string{"OPENCHAMBER_HANDOFF", "OPENCHAMBER_LOCAL_OPENCODE_BINARY",
		"OPENCHAMBER_LOCAL_OPENCODE_PORT", "OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION",
		"OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE", "OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS"} {
		if _, ok := os.LookupEnv(key); ok {
			return nil
		}
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		return err
	}
	if _, err := os.Lstat(filepath.Join(data, "OpenChamber", "policy.json")); !os.IsNotExist(err) {
		return err
	}
	for _, key := range []string{"OPENCODE_BINARY", "OPENCODE_PATH", "OPENCHAMBER_OPENCODE_PATH", "OPENCHAMBER_OPENCODE_BIN"} {
		path := os.Getenv(key)
		if filepath.IsAbs(path) && strings.EqualFold(filepath.Ext(path), ".exe") {
			if st, err := os.Lstat(path); err == nil && st.Mode().IsRegular() {
				return os.Setenv("OPENCHAMBER_LOCAL_OPENCODE_BINARY", path)
			}
		}
	}
	return os.Setenv("OPENCHAMBER_LOCAL_OPENCODE_BINARY", filepath.Join(root, "libexec", "opencode-server", "launch.exe"))
}

func run() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	dir := filepath.Dir(exe)
	args := os.Args[1:]
	var cmd *exec.Cmd
	switch strings.ToLower(filepath.Base(exe)) {
	case "openchamber-server.exe":
		root := filepath.Dir(dir)
		if err := verify(root); err != nil {
			return err
		}
		version, err := os.ReadFile(filepath.Join(root, "libexec", "version"))
		if err != nil {
			return err
		}
		if os.Getenv("OPENCHAMBER_VERSION") == "" {
			if err := os.Setenv("OPENCHAMBER_VERSION", strings.TrimSpace(string(version))); err != nil {
				return err
			}
		}
		if err := discover(root); err != nil {
			return err
		}
		if len(args) == 4 && args[2] == "--embedded" {
			args[3], err = embedded(args[3])
			if err != nil {
				return err
			}
		}
		cmd = exec.Command(filepath.Join(root, "libexec", "server.exe"), args...)
	case "launch.exe":
		cmd = exec.Command(filepath.Join(dir, "node.exe"), append([]string{filepath.Join(dir, "serve.mjs")}, args...)...)
	default:
		return fmt.Errorf("unexpected Windows entry point")
	}
	if err := ownTree(); err != nil {
		return err
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	return cmd.Run()
}

func main() {
	if err := run(); err != nil {
		if exited, ok := err.(*exec.ExitError); ok {
			os.Exit(exited.ExitCode())
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
