// Native entry points for the direct server and its private Node runtime.
package main

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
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
// line (busy port, unavailable profile) is not restarted. The port on the
// line is kept so a restart listens on the address the first one was given.
type readyDetector struct {
	mu   sync.Mutex
	seen bool
	port int
	line []byte
}

func (d *readyDetector) Write(p []byte) (int, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.seen {
		return len(p), nil
	}
	const marker = "Listening on http://"
	d.line = append(d.line, p...)
	for {
		nl := bytes.IndexByte(d.line, '\n')
		if nl < 0 {
			if idx := bytes.Index(d.line, []byte(marker)); idx >= 0 {
				if idx > 0 {
					d.line = d.line[idx:]
				}
			} else if len(d.line) > len(marker)-1 {
				d.line = d.line[len(d.line)-(len(marker)-1):]
			}
			break
		}
		line := d.line[:nl]
		d.line = d.line[nl+1:]
		idx := bytes.Index(line, []byte(marker))
		if idx < 0 {
			continue
		}
		rest := line[idx+len(marker):]
		colon := bytes.LastIndexByte(rest, ':')
		if colon < 0 {
			continue
		}
		port, err := strconv.Atoi(string(rest[colon+1:]))
		if err == nil && port > 0 && port <= 65535 {
			d.seen = true
			d.port = port
			d.line = nil
			return len(p), nil
		}
	}
	return len(p), nil
}

func (d *readyDetector) Seen() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.seen
}

func (d *readyDetector) Port() int {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.port
}

func boundArgs(args []string, port int) []string {
	next := append([]string(nil), args...)
	value := strconv.Itoa(port)
	for i := 0; i+1 < len(next); i++ {
		if next[i] == "--port" {
			next[i+1] = value
			return next
		}
	}
	return append(next, "--port", value)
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
		// Our own pipe around stderr keeps cmd.Wait independent of descendants.
		// Go's copy goroutine would wait for every writer, and killing the job's
		// other processes to make it finish would also kill OpenCode. This pipe
		// stays open while the surviving OpenCode writes; the server process
		// exit alone ends Wait, and the job still ends descendants when the
		// launcher itself exits.
		readPipe, writePipe, err := os.Pipe()
		if err != nil {
			return err
		}
		cmd := exec.Command(server, args...)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
		detector := &readyDetector{}
		cmd.Stdin, cmd.Stdout = os.Stdin, os.Stdout
		cmd.Stderr = writePipe
		err = cmd.Start()
		if err != nil {
			readPipe.Close()
			writePipe.Close()
			return err
		}
		writePipe.Close()
		go func() {
			defer readPipe.Close()
			buf := make([]byte, 4096)
			for {
				n, err := readPipe.Read(buf)
				if n > 0 {
					_, _ = os.Stderr.Write(buf[:n])
					_, _ = detector.Write(buf[:n])
				}
				if err != nil {
					return
				}
			}
		}()
		err = cmd.Wait()
		if !detector.Seen() {
			// Let the copier consume the last bytes written before exit.
			deadline := time.Now().Add(300 * time.Millisecond)
			for !detector.Seen() && time.Now().Before(deadline) {
				time.Sleep(10 * time.Millisecond)
			}
		}
		code := 0
		if err != nil {
			var exited *exec.ExitError
			if !errors.As(err, &exited) {
				return err
			}
			code = exited.ExitCode()
		}
		if detector.Seen() {
			listened = true
			args = boundArgs(args, detector.Port())
		}
		if code == 0 {
			return nil
		}
		if !listened {
			fmt.Fprintf(os.Stderr, "OpenChamber server failed before it began listening (%s)\n", serverText(code))
			return exitCodeError(code)
		}
		// A crash signal arrives as NTSTATUS (0x80000000 and above), and a Blood
		// trap is exit code 101. Other codes below NTSTATUS, including 1 from
		// taskkill or an older command, are deliberate stops and do not restart.
		if uint32(code) < 0x80000000 && code != 101 {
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
