package plat

import (
	"bytes"
	"context"
	"strings"
	"syscall"
	"testing"
)

func leader(c *Cmd) int { return c.pid }

func TestLostGuardianEndsTheProgram(t *testing.T) {
	cmd, program, child := start(t, context.Background())
	if cmd.pid == program {
		t.Fatal("no guardian")
	}
	syscall.Kill(cmd.pid, syscall.SIGKILL)
	if err := cmd.Wait(); code(err) != -1 {
		t.Fatal(err)
	}
	if !gone(program) || !gone(child) {
		t.Fatal("program survived its guardian")
	}
}

func TestProgramGetsOnlyItsStreams(t *testing.T) {
	leak, err := syscall.Dup(0)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Close(leak)
	var out bytes.Buffer
	cmd := shell(context.Background(), `for fd in 3 4 5 6 7 8 9; do if (: <&$fd) 2>/dev/null; then echo $fd; fi; done; ps -o pgid= -p $$`)
	cmd.Stdout = &out
	if err = cmd.Run(); err != nil {
		t.Fatal(err)
	}
	if rows := strings.Fields(out.String()); len(rows) != 1 {
		t.Fatal(rows)
	}
}

func TestOwnEnvironmentIsRequired(t *testing.T) {
	cmd := Command(context.Background(), "/bin/sh")
	if cmd.Start() != syscall.EINVAL {
		t.Fatal("inherited environment")
	}
	cmd = Command(context.Background(), "sh")
	cmd.Env = []string{}
	if cmd.Start() != syscall.EINVAL {
		t.Fatal("search path")
	}
}
