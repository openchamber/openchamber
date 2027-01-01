//go:build !windows

package main

import "os/exec"

func hideMachineCommand(*exec.Cmd) {}
