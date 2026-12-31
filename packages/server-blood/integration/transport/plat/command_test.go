package plat

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

// Every child here is an inert system shell.
func shell(ctx context.Context, script string, args ...string) *Cmd {
	cmd := Command(ctx, "/bin/sh", append([]string{"-c", script, "inert"}, args...)...)
	cmd.Dir = "/"
	cmd.Env = []string{"PATH=/usr/bin:/bin", "LANG=C"}
	return cmd
}

const family = `sleep 60 & echo $$ $!; exec 1>&-; wait`

func gone(pid int) bool {
	for range 250 {
		if syscall.Kill(pid, 0) == syscall.ESRCH {
			return true
		}
		time.Sleep(20 * time.Millisecond)
	}
	return false
}

func pids(t *testing.T, r io.Reader) (program, child int) {
	t.Helper()
	if _, err := fmt.Fscan(r, &program, &child); err != nil {
		t.Fatal(err)
	}
	return
}

func code(err error) int {
	var exit *exec.ExitError
	if !errors.As(err, &exit) {
		return -2
	}
	return exit.ExitCode()
}

// The test binary plays the server that will be killed.
func TestMain(m *testing.M) {
	if os.Getenv("OC_INERT_SERVER") != "" {
		cmd := shell(context.Background(), family)
		cmd.Stdout = os.Stdout
		if cmd.Start() != nil {
			os.Exit(1)
		}
		cmd.Wait()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func TestCommandResult(t *testing.T) {
	input := bytes.Repeat([]byte("0123456789abcdef"), 64<<10)
	var out, stderr bytes.Buffer
	cmd := shell(context.Background(), `cat; pwd >&2; echo "$1|$HOME|$LANG" >&2; exit 3`, "a b")
	cmd.Stdin, cmd.Stdout, cmd.Stderr = bytes.NewReader(input), &out, &stderr
	if err := cmd.Run(); code(err) != 3 {
		t.Fatal(err)
	}
	if !bytes.Equal(out.Bytes(), input) || stderr.String() != "/\na b||C\n" {
		t.Fatal(out.Len(), stderr.String())
	}
	if err := shell(context.Background(), `kill -TERM $$`).Run(); code(err) != -1 {
		t.Fatal(err)
	}
	// No streams means the null device.
	if err := shell(context.Background(), `read x; test -z "$x" && echo lost && echo lost >&2`).Run(); err != nil {
		t.Fatal(err)
	}
	// An unread input is not an error.
	cmd = shell(context.Background(), `exec 0<&-; exit 0`)
	cmd.Stdin = bytes.NewReader(input)
	if err := cmd.Run(); err != nil {
		t.Fatal(err)
	}
}

type refusing struct{ error }

func (r refusing) Write([]byte) (int, error) { return 0, r.error }

func TestCommandRefusals(t *testing.T) {
	ctx := context.Background()
	if err := Command(ctx, "/nonexistent/inert").Start(); err == nil {
		t.Fatal("missing program")
	}
	missing := Command(ctx, "/nonexistent/inert")
	missing.Env = []string{}
	if err := missing.Start(); !errors.Is(err, syscall.ENOENT) {
		t.Fatal(err)
	}
	place := shell(ctx, `exit 0`)
	place.Dir = "/nonexistent"
	if err := place.Run(); !errors.Is(err, syscall.ENOENT) {
		t.Fatal(err)
	}
	if err := shell(ctx, `exit 0`, "a\x00b").Run(); err == nil || code(err) != -2 {
		t.Fatal(err)
	}
	limit := errors.New("limit")
	cmd := shell(ctx, `echo x`)
	cmd.Stdout = refusing{limit}
	if err := cmd.Run(); !errors.Is(err, limit) {
		t.Fatal(err)
	}
	over, cancel := context.WithCancel(ctx)
	cancel()
	if err := shell(over, `exit 0`).Run(); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func start(t *testing.T, ctx context.Context) (cmd *Cmd, program, child int) {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	defer w.Close()
	cmd = shell(ctx, family)
	cmd.Stdout = w
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	program, child = pids(t, r)
	return
}

func TestCommandCancel(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cmd, program, child := start(t, ctx)
	cancel()
	if err := cmd.Wait(); err == nil || code(err) >= 0 {
		t.Fatal(err)
	}
	if !gone(program) || !gone(child) {
		t.Fatal("group survived")
	}
}

func TestCommandWaitDelay(t *testing.T) {
	var out bytes.Buffer
	cmd := shell(context.Background(), `sleep 5 & echo $!`)
	cmd.Stdout, cmd.WaitDelay = &out, 100*time.Millisecond
	began := time.Now()
	if err := cmd.Run(); err != exec.ErrWaitDelay || time.Since(began) > 3*time.Second {
		t.Fatal(err, time.Since(began))
	}
}

func TestCommandSharedSocket(t *testing.T) {
	pair, err := Pair()
	if err != nil {
		t.Fatal(err)
	}
	ours, theirs := os.NewFile(uintptr(pair[0]), "ours"), os.NewFile(uintptr(pair[1]), "theirs")
	defer ours.Close()
	cmd := shell(context.Background(), `read x; echo "got $x"; exec 0<&- 1>&-; sleep 60`)
	cmd.Stdin, cmd.Stdout = theirs, theirs
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	theirs.Close()
	defer cmd.Wait()
	defer syscall.Kill(-leader(cmd), syscall.SIGKILL)
	ours.WriteString("ping\n")
	// EOF while the program still runs: nobody else kept the socket.
	done := make(chan string)
	go func() { raw, _ := io.ReadAll(ours); done <- string(raw) }()
	select {
	case raw := <-done:
		if raw != "got ping\n" {
			t.Fatal(raw)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("socket held")
	}
}

func TestCommandsInParallel(t *testing.T) {
	var all sync.WaitGroup
	for worker := range 8 {
		all.Go(func() {
			for i := range 25 {
				var out bytes.Buffer
				want := (worker + i) % 7
				cmd := shell(context.Background(), `echo "$1"; exit "$1"`, fmt.Sprint(want))
				cmd.Stdout = &out
				err := cmd.Run()
				if want == 0 && err != nil || want != 0 && code(err) != want || strings.TrimSpace(out.String()) != fmt.Sprint(want) {
					t.Error(want, err, out.String())
				}
			}
		})
	}
	all.Wait()
	var status syscall.WaitStatus
	if pid, err := syscall.Wait4(-1, &status, syscall.WNOHANG, nil); err != syscall.ECHILD {
		t.Fatal("uncollected child", pid, err)
	}
}

func TestServerKillEndsTheProgram(t *testing.T) {
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	server := exec.Command(os.Args[0])
	server.Env = append(os.Environ(), "OC_INERT_SERVER=1")
	server.Stdout = w
	if err = server.Start(); err != nil {
		t.Fatal(err)
	}
	w.Close()
	program, child := pids(t, r)
	group, err := syscall.Getpgid(program)
	if err != nil || group == server.Process.Pid {
		t.Fatal(group, err)
	}
	server.Process.Kill()
	server.Wait()
	if !gone(program) || !gone(group) {
		t.Fatal("program survived the server")
	}
	if Name == "linux" {
		// The parent-death signal reaches only the program itself.
		syscall.Kill(child, syscall.SIGKILL)
	} else if !gone(child) {
		t.Fatal("grandchild survived the server")
	}
}
