package plat

/*
#include <stdlib.h>
int oc_guard_start(const char *path, char **argv, char **env, const char *dir, const int fds[4]);
int oc_guard_wait(int pid);
*/
import "C"

import (
	"context"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// Cmd has the fields and results of exec.Cmd that the callers use. Darwin
// cannot kill a child when its parent dies, so the child runs under a guardian
// (guard_darwin.c). The guardian leads the process group and copies the exit
// code. Every failure of its own looks like a killed child, never a code.
type Cmd struct {
	Dir            string
	Env            []string
	Stdin          io.Reader
	Stdout, Stderr io.Writer
	WaitDelay      time.Duration

	ctx     context.Context
	args    []string
	pid     int
	lock    sync.Mutex // held to signal or reap, so the group number stays ours
	reaped  bool
	exited  chan struct{}
	stopped chan error
	pipes   []*os.File
	copies  []func() error
	copied  chan error
}

// Command returns a child in its own process group. The group ends with ctx
// or with the server.
func Command(ctx context.Context, path string, args ...string) *Cmd {
	return &Cmd{ctx: ctx, args: append([]string{path}, args...)}
}

func (c *Cmd) Run() error {
	if err := c.Start(); err != nil {
		return err
	}
	return c.Wait()
}

func closeAll(files []*os.File) {
	for _, f := range files {
		f.Close()
	}
}

// stdio returns the child's end of each stream and those to close after Start.
func (c *Cmd) stdio() (files [3]*os.File, ends []*os.File, err error) {
	pipe := func() (r, w *os.File) {
		if r, w, err = os.Pipe(); err != nil {
			return nil, nil
		}
		return r, w
	}
	null := func(flag int) (f *os.File) {
		if f, err = os.OpenFile(os.DevNull, flag, 0); err == nil {
			ends = append(ends, f)
		}
		return f
	}
	switch in := c.Stdin.(type) {
	case nil:
		files[0] = null(os.O_RDONLY)
	case *os.File:
		files[0] = in
	default:
		r, w := pipe()
		if err != nil {
			return
		}
		files[0], ends, c.pipes = r, append(ends, r), append(c.pipes, w)
		c.copies = append(c.copies, func() error {
			_, err := io.Copy(w, in)
			// A program may exit without reading all of its input.
			if errors.Is(err, syscall.EPIPE) {
				err = nil
			}
			return errors.Join(err, w.Close())
		})
	}
	for i, to := range []io.Writer{c.Stdout, c.Stderr} {
		if err != nil {
			return
		}
		switch out := to.(type) {
		case nil:
			files[i+1] = null(os.O_WRONLY)
		case *os.File:
			files[i+1] = out
		default:
			r, w := pipe()
			if err != nil {
				return
			}
			files[i+1], ends, c.pipes = w, append(ends, w), append(c.pipes, r)
			c.copies = append(c.copies, func() error {
				_, err := io.Copy(out, r)
				r.Close()
				return err
			})
		}
	}
	return
}

// strings0 returns a C array that ends with NULL.
func strings0(list []string) (**C.char, func()) {
	size := unsafe.Sizeof((*C.char)(nil))
	array := (**C.char)(C.calloc(C.size_t(len(list)+1), C.size_t(size)))
	items := unsafe.Slice(array, len(list)+1)
	for i, s := range list {
		items[i] = C.CString(s)
	}
	return array, func() {
		for _, s := range items[:len(list)] {
			C.free(unsafe.Pointer(s))
		}
		C.free(unsafe.Pointer(array))
	}
}

func (c *Cmd) Start() (err error) {
	if c.exited != nil {
		return errors.New("already started")
	}
	if err = c.ctx.Err(); err != nil {
		return err
	}
	// The child must never receive the server's own environment.
	if c.Env == nil || !filepath.IsAbs(c.args[0]) {
		return syscall.EINVAL
	}
	for _, s := range append(append([]string{c.Dir}, c.args...), c.Env...) {
		if strings.IndexByte(s, 0) >= 0 {
			return syscall.EINVAL
		}
	}
	files, ends, err := c.stdio()
	defer func() {
		closeAll(ends)
		if err != nil {
			closeAll(c.pipes)
		}
	}()
	if err != nil {
		return err
	}
	report, guard, err := os.Pipe()
	if err != nil {
		return err
	}
	defer report.Close()
	argv, freeArgs := strings0(c.args)
	defer freeArgs()
	env, freeEnv := strings0(c.Env)
	defer freeEnv()
	dir := C.CString(c.Dir)
	defer C.free(unsafe.Pointer(dir))
	fds := [4]C.int{C.int(files[0].Fd()), C.int(files[1].Fd()), C.int(files[2].Fd()), C.int(guard.Fd())}
	pid := int(C.oc_guard_start(*argv, argv, env, dir, &fds[0]))
	guard.Close()
	if pid < 0 {
		return syscall.Errno(-pid)
	}
	c.pid = pid
	// The guardian sends zero once the program runs.
	var result [4]byte
	_, err = io.ReadFull(report, result[:])
	if code := binary.NativeEndian.Uint32(result[:]); err == nil && code != 0 {
		err = syscall.Errno(code)
	}
	if err != nil {
		c.kill()
		c.reap()
		return err
	}
	c.exited, c.stopped = make(chan struct{}), make(chan error, 1)
	go func() {
		select {
		case <-c.exited:
			c.stopped <- nil
		case <-c.ctx.Done():
			if c.kill() {
				c.stopped <- c.ctx.Err()
			} else {
				c.stopped <- nil
			}
		}
	}()
	c.copied = make(chan error, len(c.copies))
	for _, run := range c.copies {
		go func() { c.copied <- run() }()
	}
	return nil
}

func (c *Cmd) kill() bool {
	c.lock.Lock()
	defer c.lock.Unlock()
	if c.reaped {
		return false
	}
	syscall.Kill(-c.pid, syscall.SIGKILL)
	return true
}

// reap waits without collecting first. Until then no other process can take
// the number, so a program that lost its guardian can still be killed.
func (c *Cmd) reap() (*os.ProcessState, error) {
	if C.oc_guard_wait(C.int(c.pid)) != 0 {
		c.kill()
	}
	c.lock.Lock()
	defer c.lock.Unlock()
	c.reaped = true
	process, err := os.FindProcess(c.pid)
	if err != nil {
		return nil, err
	}
	return process.Wait()
}

// Wait reports errors in the order of exec.Cmd: exit, context, then copying.
func (c *Cmd) Wait() error {
	if c.exited == nil || c.reaped {
		return errors.New("not running")
	}
	state, err := c.reap()
	if err == nil && !state.Success() {
		err = &exec.ExitError{ProcessState: state}
	}
	close(c.exited)
	if stop := <-c.stopped; err == nil {
		err = stop
	}
	var late <-chan time.Time
	if c.WaitDelay > 0 {
		timer := time.NewTimer(c.WaitDelay)
		defer timer.Stop()
		late = timer.C
	}
	// A descendant may still hold a stream after the program has exited.
	var failed error
	for range c.copies {
		select {
		case e := <-c.copied:
			if failed == nil {
				failed = e
			}
			continue
		case <-late:
		}
		late, failed = nil, exec.ErrWaitDelay
		closeAll(c.pipes)
		<-c.copied
	}
	if err == nil {
		err = failed
	}
	return err
}
