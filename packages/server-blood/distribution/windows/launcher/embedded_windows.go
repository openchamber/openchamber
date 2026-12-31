package main

import (
	"encoding/hex"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Node's socketPath opens a named pipe on Windows. Blood's reactor polls
// Winsock sockets, so carry the byte stream over a private AF_UNIX socket.
// Neither side parses or rewrites any HTTP here.
func embedded(dir string) (string, error) {
	const key = "OPENCHAMBER_EMBEDDED_PIPE"
	id := os.Getenv(key)
	os.Unsetenv(key)
	if _, err := hex.DecodeString(id); err != nil || len(id) != 64 || !filepath.IsAbs(dir) {
		return "", errors.New("invalid embedded endpoint")
	}
	parent := uint32(os.Getppid())
	process, err := windows.OpenProcess(windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, parent)
	if err != nil {
		return "", err
	}
	var created, started, end, kernel, cpu windows.Filetime
	if windows.GetProcessTimes(process, &created, &end, &kernel, &cpu) != nil ||
		windows.GetProcessTimes(windows.CurrentProcess(), &started, &end, &kernel, &cpu) != nil ||
		created.Nanoseconds() > started.Nanoseconds() {
		return "", errors.New("invalid embedding parent")
	}
	if os.Getenv("OPENCHAMBER_EMBEDDED_UPDATES") == "1" || os.Getenv("OPENCHAMBER_EMBEDDED_FORWARD") == "1" {
		for _, handle := range []windows.Handle{windows.Stdin, windows.Stdout} {
			var owner uint32
			if windows.GetNamedPipeServerProcessId(handle, &owner) != nil || owner != parent {
				return "", errors.New("invalid embedded control pipes")
			}
		}
		if err := os.Setenv("OPENCHAMBER_EMBEDDED_LAUNCHER", strconv.Itoa(os.Getpid())); err != nil {
			return "", err
		}
	}
	go func() {
		windows.WaitForSingleObject(process, windows.INFINITE)
		os.Exit(1) // Closing the job terminates Blood and Core too.
	}()
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return "", err
	}
	var token windows.Token
	if err := windows.OpenProcessToken(process, windows.TOKEN_QUERY, &token); err != nil {
		return "", err
	}
	defer token.Close()
	owner, err := token.GetTokenUser()
	if err != nil || !owner.User.Sid.Equals(user.User.Sid) {
		return "", errors.New("invalid embedding account")
	}
	sid := user.User.Sid.String()
	sd, err := windows.SecurityDescriptorFromString("O:" + sid + "D:P(A;OICI;GA;;;" + sid + ")")
	if err != nil {
		return "", err
	}
	sa := &windows.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(*sa))
	private := filepath.Join(dir, "ipc")
	target := filepath.Join(private, "http")
	if len(target) >= 108 {
		return "", errors.New("embedded socket path is too long")
	}
	path, err := windows.UTF16PtrFromString(private)
	if err != nil {
		return "", err
	}
	if err := windows.CreateDirectory(path, sa); err != nil {
		return "", err
	}
	name, err := windows.UTF16PtrFromString(`\\.\pipe\LOCAL\oc-http-` + id)
	if err != nil {
		return "", err
	}
	// Keep multiple instances available for concurrent fetches even when
	// the previous one is occupied indefinitely by SSE or WebSocket.
	// Reserve space for all acceptors under Windows' 255-instance cap.
	active := make(chan struct{}, 224)
	for i := range 16 {
		flags := uint32(windows.PIPE_ACCESS_DUPLEX | windows.FILE_FLAG_OVERLAPPED)
		if i == 0 {
			flags |= windows.FILE_FLAG_FIRST_PIPE_INSTANCE
		}
		h, err := windows.CreateNamedPipe(name, flags, windows.PIPE_REJECT_REMOTE_CLIENTS,
			windows.PIPE_UNLIMITED_INSTANCES, 65536, 65536, 0, sa)
		if err != nil {
			return "", err
		}
		go acceptPipe(h, name, sa, parent, target, active)
	}
	return filepath.ToSlash(private), nil
}

func acceptPipe(h windows.Handle, name *uint16, sa *windows.SecurityAttributes, parent uint32, target string, active chan struct{}) {
	event, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		os.Exit(1)
	}
	for {
		overlap := windows.Overlapped{HEvent: event}
		err := windows.ConnectNamedPipe(h, &overlap)
		if err == windows.ERROR_IO_PENDING {
			var n uint32
			err = windows.GetOverlappedResult(h, &overlap, &n, true)
		}
		var pid uint32
		if (err == nil || err == windows.ERROR_PIPE_CONNECTED) &&
			windows.GetNamedPipeClientProcessId(h, &pid) == nil && pid == parent {
			select {
			case active <- struct{}{}:
				go func(pipe *os.File) {
					defer func() { <-active }()
					relay(pipe, target)
				}(os.NewFile(uintptr(h), "embedded"))
			default:
				windows.CloseHandle(h)
			}
		} else {
			windows.CloseHandle(h)
		}
		h, err = windows.CreateNamedPipe(name, windows.PIPE_ACCESS_DUPLEX|windows.FILE_FLAG_OVERLAPPED,
			windows.PIPE_REJECT_REMOTE_CLIENTS, windows.PIPE_UNLIMITED_INSTANCES, 65536, 65536, 0, sa)
		if err != nil {
			os.Exit(1)
		}
	}
}

func relay(pipe *os.File, target string) {
	defer pipe.Close()
	socket, err := net.DialTimeout("unix", target, 5*time.Second)
	if err != nil {
		return
	}
	defer socket.Close()
	go func() {
		io.Copy(socket, pipe)
		socket.Close()
	}()
	io.Copy(pipe, socket)
}
