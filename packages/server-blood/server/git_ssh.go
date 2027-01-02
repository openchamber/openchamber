package main

/*
#include <stdint.h>
*/
import "C"

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"runtime/cgo"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

// Only the server knows the OpenCode connection. The private terminal socket
// carries a Git service request and the pack stream, never a credential.
type sshOwner struct {
	Root, Profile, Place, Home, Auth string
	Port                             int
}

var gitSSH atomic.Pointer[sshOwner]
var sshListener net.Listener
var stopGitSSH context.CancelFunc

//export ocfetch_ssh_stop
func ocfetch_ssh_stop() {
	if sshListener != nil {
		sshListener.Close()
		stopGitSSH()
	}
	gitSSH.Store(nil)
}

type sshRequest struct {
	Endpoint, Direction, Expected string
}

var sshHost = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]*$`)
var sshRepo = regexp.MustCompile(`^[a-zA-Z0-9_.-][a-zA-Z0-9_./-]*$`)

func sshTarget(endpoint string) (host, port, path string, ok bool) {
	if strings.HasPrefix(endpoint, "ssh://") {
		u, err := url.Parse(endpoint)
		if err != nil || u.User != nil && u.User.String() != "git" || u.RawQuery != "" || u.Fragment != "" || u.RawPath != "" {
			return
		}
		host, port, path = u.Hostname(), u.Port(), u.Path
	} else {
		host, path, ok = strings.Cut(strings.TrimPrefix(endpoint, "git@"), ":")
		if !ok {
			return
		}
	}
	if port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 || strconv.Itoa(n) != port {
			return "", "", "", false
		}
	}
	ok = sshHost.MatchString(host) && sshRepo.MatchString(strings.TrimPrefix(path, "/")) && !strings.Contains("/"+path+"/", "/../")
	return
}

// Git calls the wrapper with -G to probe the OpenSSH command line.
// Never pass arbitrary options or a caller-provided shell command to ssh.
func terminalSSH(args []string) (sshRequest, bool) {
	var req sshRequest
	port := ""
	for len(args) > 2 {
		switch {
		case args[0] == "-o" && args[1] == "SendEnv=GIT_PROTOCOL":
		case args[0] == "-p" && port == "":
			port = ":" + args[1]
		default:
			return req, false
		}
		args = args[2:]
	}
	if len(args) != 2 {
		return req, false
	}
	service, quoted, _ := strings.Cut(args[1], " ")
	switch service {
	case "git-upload-pack":
		req.Direction = "fetch"
	case "git-receive-pack":
		req.Direction = "push"
	default:
		return req, false
	}
	if len(quoted) < 3 || quoted[0] != '\'' || quoted[len(quoted)-1] != '\'' {
		return req, false
	}
	path := quoted[1 : len(quoted)-1]
	host := strings.ToLower(args[0])
	if strings.HasPrefix(path, "/") {
		req.Endpoint = "ssh://" + strings.TrimPrefix(host, "git@") + port + path
	} else if port == "" {
		req.Endpoint = host + ":" + path
	}
	_, _, _, ok := sshTarget(req.Endpoint)
	return req, ok
}

//export ocfetch_ssh_terminal
func ocfetch_ssh_terminal(input *C.char, n C.uint64_t) C.int32_t {
	var argv []string
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), &argv) != nil || len(argv) < 4 {
		return 1
	}
	if argv[3] == "-G" {
		return 0
	}
	req, ok := terminalSSH(argv[3:])
	if !ok {
		return 1
	}
	root, err := os.Getwd()
	if err != nil {
		return 1
	}
	dir, err := os.Lstat(argv[1])
	// The folder can be a volume of another owner. Windows keeps the socket private by an access list, not by a mode.
	posix := runtime.GOOS != "windows"
	if err != nil || !dir.IsDir() {
		return 1
	}
	// Each server of the profile listens under its own name. Any of them can answer.
	names, _ := filepath.Glob(filepath.Join(argv[1], "server-*.git-ssh.sock"))
	var conn net.Conn
	for _, name := range append([]string{argv[1] + "/git-ssh.sock"}, names...) {
		socket, err := os.Lstat(name)
		if err != nil || socket.Mode()&os.ModeSocket == 0 || posix && socket.Mode().Perm() != 0600 {
			continue
		}
		if conn, err = net.DialTimeout("unix", name, 2*time.Second); err == nil {
			break
		}
	}
	if conn == nil {
		return 1
	}
	defer conn.Close()
	if json.NewEncoder(conn).Encode([]string{root, req.Endpoint, req.Direction}) != nil {
		return 1
	}
	go func() {
		io.Copy(conn, os.Stdin)
		conn.(*net.UnixConn).CloseWrite()
	}()
	nw, err := io.Copy(os.Stdout, conn)
	if err != nil || nw == 0 {
		os.Stderr.WriteString("OpenChamber: managed SSH unavailable\n")
		return 1
	}
	return 0
}

//export ocfetch_ssh_start
func ocfetch_ssh_start(input *C.char, n C.uint64_t) {
	owner := new(sshOwner)
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), owner) != nil || owner.Profile == "" {
		return
	}
	gitSSH.Store(owner)
	name := owner.Profile + "/" + owner.Place + "git-ssh.sock"
	if st, err := os.Lstat(name); err == nil {
		if st.Mode()&os.ModeSocket == 0 {
			return
		}
		if c, err := net.DialTimeout("unix", name, time.Second); err == nil {
			c.Close()
			return
		} else if !errors.Is(err, syscall.ECONNREFUSED) && !errors.Is(err, syscall.Errno(10061)) { // WSAECONNREFUSED
			return
		}
		now, err := os.Lstat(name)
		if err != nil || !os.SameFile(st, now) || os.Remove(name) != nil {
			return
		}
	}
	listener, err := net.Listen("unix", name)
	if err != nil {
		return
	}
	if os.Chmod(name, 0600) != nil {
		listener.Close()
		return
	}
	sshListener = listener
	lifetime, cancel := context.WithCancel(context.Background())
	stopGitSSH = cancel
	go func() {
		defer listener.Close()
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			go owner.serve(lifetime, conn)
		}
	}()
}

func (owner *sshOwner) serve(lifetime context.Context, conn net.Conn) {
	defer conn.Close()
	conn.SetDeadline(parityNow().Add(5 * time.Second))
	reader := bufio.NewReaderSize(conn, 16384)
	line, err := reader.ReadSlice('\n')
	var input []string
	if err != nil || json.Unmarshal(line, &input) != nil || len(input) != 3 {
		return
	}
	// Scope the resolver to the terminal's own checkout. A nested clone
	// must never inherit the launching repository's SSH grant.
	relative, err := filepath.Rel(owner.Root, input[0])
	if err != nil || !filepath.IsLocal(relative) || filepath.Join(owner.Root, relative) != input[0] {
		return
	}
	base, err := os.OpenRoot(owner.Root)
	if err != nil {
		return
	}
	defer base.Close()
	dir, err := base.Open(relative)
	if err != nil {
		return
	}
	defer dir.Close()
	pinned, canonical := input[0], ""
	if runtime.GOOS == "linux" {
		pinned = "/proc/self/fd/" + strconv.FormatUint(uint64(dir.Fd()), 10)
		canonical, err = os.Readlink(pinned)
	} else {
		canonical, err = filepath.EvalSymlinks(input[0])
	}
	if err != nil || canonical != input[0] {
		return
	}
	if st, err := os.Lstat(pinned + "/.git"); err != nil || !st.IsDir() {
		return
	}
	checkout := *owner
	checkout.Root = pinned
	ctx, cancel := context.WithTimeout(lifetime, 5*time.Minute)
	defer cancel()
	cmd, err := checkout.command(ctx, sshRequest{Endpoint: input[1], Direction: input[2]})
	if err != nil {
		return
	}
	conn.SetDeadline(parityNow().Add(5 * time.Minute))
	cmd.Stdout = conn
	in, err := cmd.StdinPipe()
	if err != nil || cmd.Start() != nil {
		return
	}
	go func() { io.Copy(in, reader); in.Close() }()
	cmd.Wait()
}

func (owner *sshOwner) command(ctx context.Context, req sshRequest) (*exec.Cmd, error) {
	refused := errors.New("managed SSH unavailable")
	host, port, path, ok := sshTarget(req.Endpoint)
	if !ok || owner == nil || (req.Direction != "fetch" && req.Direction != "push") {
		return nil, refused
	}
	req.Endpoint = strings.Replace(req.Endpoint, "ssh://git@", "ssh://", 1)
	tools, ok := transportPrograms(false)
	if !ok {
		return nil, refused
	}
	exe, err := os.Executable()
	if err != nil {
		return nil, refused
	}
	data, _ := json.Marshal(map[string]any{"endpoint": req.Endpoint, "direction": req.Direction, "expected": req.Expected, "port": owner.Port, "auth": owner.Auth})
	resolve := exec.CommandContext(ctx, exe, "git-credential-openchamber", owner.Profile, "ssh-resolve")
	resolve.Dir = owner.Root
	env := []string{"LC_ALL=C", tools.path, "LD_LIBRARY_PATH=" + os.Getenv("LD_LIBRARY_PATH")}
	if runtime.GOOS == "windows" {
		env = append(windowsVariables(), "LC_ALL=C", tools.path, "USERPROFILE="+owner.Home)
	}
	resolve.Env = append(env, "HOME="+owner.Home)
	resolve.Stdin = bytes.NewReader(data)
	raw, err := resolve.Output()
	var key struct{ Path, Phrase string }
	if err != nil || json.Unmarshal(raw, &key) != nil || key.Path == "" {
		return nil, refused
	}
	return managedSSHCommand(ctx, tools, env, exe, host, port, path, req.Direction, key.Path, key.Phrase), nil
}

func managedSSHCommand(ctx context.Context, tools transportTools, env []string, exe, host, port, path, direction, key, phrase string) *exec.Cmd {
	args := []string{"-F", "none", "-o", "IdentityFile=none", "-i", key, "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none",
		"-o", "StrictHostKeyChecking=yes", "-o", "PreferredAuthentications=publickey", "-o", "PasswordAuthentication=no", "-o", "NumberOfPasswordPrompts=1"}
	if phrase != "" {
		args = append(args, "-o", "BatchMode=no")
		env = append(env, "SSH_ASKPASS="+exe, "SSH_ASKPASS_REQUIRE=force", "DISPLAY=:0", "OC_GIT_SSH_UNLOCK="+phrase)
	} else {
		args = append(args, "-o", "BatchMode=yes")
	}
	if port != "" {
		args = append(args, "-p", port)
	}
	service := "git-upload-pack"
	if direction == "push" {
		service = "git-receive-pack"
	}
	cmd := exec.CommandContext(ctx, tools.ssh, append(args, "git@"+host, service+" '"+path+"'")...)
	if runtime.GOOS == "windows" {
		cmd.Dir = tools.dir
	}
	cmd.Env = env
	return cmd
}

// Before a checkout exists there is no repository helper to resolve a
// binding. Blood verifies the chosen inventory entry at execution instead.
func openCloneSSH(endpoint, key, phrase string) C.uintptr_t {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	cmd := cloneSSHCommand(ctx, endpoint, key, phrase)
	if cmd == nil {
		cancel()
		return 0
	}
	return startSSHStream(ctx, cancel, cmd)
}

// What programs on Windows expect beside their own settings. Without ProgramData
// ssh and ssh-keygen end with 255 and say nothing.
func windowsVariables() []string {
	out := []string{}
	for _, name := range []string{"SystemRoot", "windir", "SystemDrive", "ComSpec", "PATHEXT", "TEMP", "TMP", "USERPROFILE",
		"HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "ProgramData", "ALLUSERSPROFILE", "ProgramFiles",
		"ProgramFiles(x86)", "ProgramW6432", "CommonProgramFiles", "USERNAME", "USERDOMAIN", "COMPUTERNAME",
		"NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS"} {
		if value, ok := os.LookupEnv(name); ok {
			out = append(out, name+"="+value)
		}
	}
	return out
}

func cloneSSHCommand(ctx context.Context, endpoint, key, phrase string) *exec.Cmd {
	host, port, path, ok := sshTarget(endpoint)
	if !ok || !filepath.IsAbs(key) || (runtime.GOOS == "windows" && len(filepath.VolumeName(key)) != 2) {
		return nil
	}
	tools, ok := transportPrograms(false)
	exe, err := os.Executable()
	if !ok || err != nil {
		return nil
	}
	env := []string{"LC_ALL=C", tools.path, "LD_LIBRARY_PATH=" + os.Getenv("LD_LIBRARY_PATH")}
	if runtime.GOOS == "windows" {
		env = append(windowsVariables(), "LC_ALL=C", tools.path)
	}
	return managedSSHCommand(ctx, tools, env, exe, host, port, path, "fetch", key, phrase)
}

//export oc_rpc_open_ssh
func oc_rpc_open_ssh(address, ref *C.char, push C.int) C.uintptr_t {
	req := sshRequest{Endpoint: C.GoString(address), Expected: C.GoString(ref), Direction: "fetch"}
	if !strings.HasPrefix(req.Expected, "ocgit:v1:ssh:") {
		return 0
	}
	if push != 0 {
		req.Direction = "push"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	cmd, err := gitSSH.Load().command(ctx, req)
	if err != nil {
		cancel()
		return 0
	}
	return startSSHStream(ctx, cancel, cmd)
}

func startSSHStream(ctx context.Context, cancel context.CancelFunc, cmd *exec.Cmd) C.uintptr_t {
	in, e1 := cmd.StdinPipe()
	out, e2 := cmd.StdoutPipe()
	if e1 != nil || e2 != nil || cmd.Start() != nil {
		cancel()
		return 0
	}
	return C.uintptr_t(cgo.NewHandle(&fetchRPC{ctx: ctx, cancel: cancel, reader: out, ssh: cmd, send: in, left: 1 << 30}))
}

//export oc_rpc_stateful
func oc_rpc_stateful(id C.uintptr_t) C.int {
	if id != 0 && cgo.Handle(id).Value().(*fetchRPC).ssh != nil {
		return 1
	}
	return 0
}
