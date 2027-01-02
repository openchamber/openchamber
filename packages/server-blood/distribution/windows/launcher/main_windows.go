// Native entry points for the direct server and its private Node runtime.
package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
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
	tree = job
	return err
}

// The job that owns this launcher and everything below it.
var tree windows.Handle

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

type exitCodeError int

func (e exitCodeError) Error() string { return fmt.Sprintf("exit code %d", int(e)) }

// The server reports readiness on stderr. A server that never reached that
// line (busy port, unavailable profile) is not restarted.
type readyDetector struct {
	seen bool
	tail []byte
}

func (d *readyDetector) Write(p []byte) (int, error) {
	if !d.seen {
		const marker = "Listening on http://"
		data := append(append([]byte(nil), d.tail...), p...)
		if bytes.Contains(data, []byte(marker)) {
			d.seen = true
			d.tail = nil
		} else if len(data) > len(marker) {
			d.tail = append([]byte(nil), data[len(data)-len(marker):]...)
		} else {
			d.tail = data
		}
	}
	return len(p), nil
}

// What the server started (OpenCode, terminals) outlives a crash and holds its stderr open, so
// Wait would never return. The job would end these processes only together with the launcher.
func endTreeAfter(pid int) (<-chan struct{}, error) {
	server, err := windows.OpenProcess(windows.SYNCHRONIZE, false, uint32(pid))
	if err != nil {
		return nil, err
	}
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		defer windows.CloseHandle(server)
		windows.WaitForSingleObject(server, windows.INFINITE)
		for endOthers() {
			time.Sleep(20 * time.Millisecond)
		}
	}()
	return ended, nil
}

// Ends every other process of the launcher's own job and says whether there was one.
func endOthers() bool {
	var list struct {
		Assigned, Listed uint32
		PIDs             [4096]uintptr
	}
	if windows.QueryInformationJobObject(tree, windows.JobObjectBasicProcessIdList,
		uintptr(unsafe.Pointer(&list)), uint32(unsafe.Sizeof(list)), nil) != nil {
		return false
	}
	found := false
	for _, pid := range list.PIDs[:list.Listed] {
		if int(pid) == os.Getpid() {
			continue
		}
		if h, err := windows.OpenProcess(windows.PROCESS_TERMINATE, false, uint32(pid)); err == nil {
			found = windows.TerminateProcess(h, 1) == nil || found
			windows.CloseHandle(h)
		}
	}
	return found
}

func serverText(code int) string {
	if code > 255 || code < 0 {
		return fmt.Sprintf("exit code 0x%08X", uint32(code))
	}
	return fmt.Sprintf("exit code %d", code)
}

func superviseServer(server string, args []string) error {
	var crashes []time.Time
	listened := false
	for {
		cmd := exec.Command(server, args...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
		detector := &readyDetector{}
		cmd.Stdin, cmd.Stdout = os.Stdin, os.Stdout
		cmd.Stderr = io.MultiWriter(os.Stderr, detector)
		err := cmd.Start()
		if err != nil {
			return err
		}
		ended, err := endTreeAfter(cmd.Process.Pid)
		if err != nil {
			return err
		}
		err = cmd.Wait()
		// The next server must not start while the processes of this one are still being ended.
		<-ended
		code := 0
		if err != nil {
			var exited *exec.ExitError
			if !errors.As(err, &exited) {
				return err
			}
			code = exited.ExitCode()
		}
		if detector.seen {
			listened = true
		}
		if code == 0 {
			return nil
		}
		if !listened {
			fmt.Fprintf(os.Stderr, "OpenChamber server failed before it began listening (%s)\n", serverText(code))
			return exitCodeError(code)
		}
		// A trap and a crash signal arrive as NTSTATUS (0x80000000 and above).
		// Codes below that, including 1 from taskkill or an older command, are
		// deliberate stops and must not be restarted.
		if uint32(code) < 0x80000000 {
			return exitCodeError(code)
		}
		now := time.Now()
		recent := make([]time.Time, 0, len(crashes)+1)
		for _, at := range crashes {
			if now.Sub(at) < 60*time.Second {
				recent = append(recent, at)
			}
		}
		recent = append(recent, now)
		crashes = recent
		if len(crashes) > 10 {
			fmt.Fprintf(os.Stderr, "OpenChamber server crashed %d times in 60 seconds (%s); stopping\n", len(crashes), serverText(code))
			return exitCodeError(1)
		}
		fmt.Fprintf(os.Stderr, "OpenChamber server crashed (%s); restarting (%d of 10 in 60 seconds)\n", serverText(code), len(crashes))
	}
}

func superviseEnabled(args []string) bool {
	for _, arg := range args {
		if arg == "--embedded" {
			return false
		}
	}
	value := os.Getenv("OPENCHAMBER_NO_SUPERVISOR")
	if value != "" && value != "0" {
		return false
	}
	for _, name := range []string{"OPENCHAMBER_UPDATE_OWNER", "OPENCHAMBER_HANDOFF"} {
		if _, ok := os.LookupEnv(name); ok {
			return false
		}
	}
	return true
}

func run() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	dir := filepath.Dir(exe)
	args := os.Args[1:]
	switch strings.ToLower(filepath.Base(exe)) {
	case "openchamber-server.exe":
		root := filepath.Dir(dir)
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
		embeddedCall := len(args) == 4 && args[2] == "--embedded"
		if embeddedCall {
			args[3], err = embedded(args[3])
			if err != nil {
				return err
			}
		}
		if err := ownTree(); err != nil {
			return err
		}
		server := filepath.Join(root, "libexec", "server.exe")
		if embeddedCall || !superviseEnabled(args) {
			cmd := exec.Command(server, args...)
			cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
			cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
			return cmd.Run()
		}
		return superviseServer(server, args)
	case "launch.exe":
		if err := ownTree(); err != nil {
			return err
		}
		cmd := exec.Command(filepath.Join(dir, "node.exe"), append([]string{filepath.Join(dir, "serve.mjs")}, args...)...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		return cmd.Run()
	default:
		return fmt.Errorf("unexpected Windows entry point")
	}
}

func main() {
	if err := run(); err != nil {
		if code, ok := err.(exitCodeError); ok {
			os.Exit(int(code))
		}
		if exited, ok := err.(*exec.ExitError); ok {
			os.Exit(exited.ExitCode())
		}
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
