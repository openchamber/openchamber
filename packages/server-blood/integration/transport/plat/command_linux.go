package plat

import (
	"context"
	"os/exec"
	"syscall"
)

type Cmd = exec.Cmd

// Command returns a child in its own process group. The group ends with ctx,
// and the kernel kills the child when the server dies.
func Command(ctx context.Context, path string, args ...string) *Cmd {
	cmd := exec.CommandContext(ctx, path, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	return cmd
}
