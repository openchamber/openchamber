package plat

/*
#cgo LDFLAGS: -lws2_32
#include <winsock2.h>
static int departed(int fd) {
    WSAPOLLFD p = { (SOCKET)(uintptr_t)fd, POLLRDNORM, 0 };
    return WSAPoll(&p, 1, 0) < 0 || (p.revents & (POLLERR | POLLHUP | POLLNVAL));
}
*/
import "C"

import (
	"context"
	"io"
	"net"
	"os/exec"
	"syscall"
)

const (
	Docker = `C:\Program Files\Docker\Docker\resources\bin\docker.exe`
	Daemon = `npipe:////./pipe/docker_engine`
)

// The transport overrides this fallback at startup for a machine installation.
var Git = `C:\Program Files\Git\cmd\git.exe`

type Cmd = exec.Cmd

func Command(ctx context.Context, path string, args ...string) *Cmd {
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd
}
func DockerEnv(cmd *Cmd) {
	cmd.Dir = `C:\`
	cmd.Env = []string{`PATH=C:\Windows\System32`, "LANG=C", `HOME=C:\nonexistent`, `DOCKER_CONFIG=C:\nonexistent`}
}
func Executable(path string) bool { _, err := exec.LookPath(path); return err == nil }
func Departed(fd int) bool        { return C.departed(C.int(fd)) != 0 }

// Docker for Windows expects ordinary inherited pipes, not Winsock handles.
// Keep the HTTP side deadline-capable without opening a loopback listener.
func Bridge(cmd *Cmd, ended func(error)) (net.Conn, error) {
	in, e := cmd.StdinPipe()
	if e != nil {
		return nil, e
	}
	out, e := cmd.StdoutPipe()
	if e != nil {
		in.Close()
		return nil, e
	}
	if e = cmd.Start(); e != nil {
		in.Close()
		out.Close()
		return nil, e
	}
	client, stream := net.Pipe()
	go func() { io.Copy(in, stream); in.Close() }()
	go func() { io.Copy(stream, out); ended(cmd.Wait()); stream.Close(); out.Close() }()
	return client, nil
}
