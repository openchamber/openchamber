package main

import (
	"os/exec"
	"syscall"
)

// A console program would flash a window over the desktop app.
func hideMachineCommand(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true} }
