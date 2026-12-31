package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

const sim = runtime.GOOS == "linux"
const fixtures = "../darwin-image/"

func compile(path, options string, args ...string) string {
	flags := []string{"-std=gnu11", "-Wall", "-Wextra", "-Werror", "-O2", "-o", path}
	if sim {
		flags = append(flags, "-I"+fixtures+"sim", "-D_GNU_SOURCE", "-Wno-deprecated-declarations")
	} else {
		flags = append(flags, "-I..", "-arch", "arm64", "-mmacosx-version-min=15.0")
	}
	flags = append(flags, args...)
	flags = append(flags, "-pthread")
	if sim {
		flags = append(flags, "-l:libcrypto.so.3")
	}
	run("clang", flags...)
	check(os.Chmod(path, 0700))
	if !sim {
		run("codesign", "-s", "-", "-f", "-o", options, path)
	}
	return path
}

const hardened = "runtime,hard,kill"

func testID(path string) identity {
	if sim {
		d := sha256.Sum256(read(path))
		return identity{d[:], d[:20]}
	}
	id := identify(path, false)
	report := get(exec.Command("codesign", "-dvvv", path).CombinedOutput())
	need(bytes.Contains(report, fmt.Appendf(nil, "CDHash=%x", id.cdhash)), "codesign cdhash mismatch")
	return id
}
func stage(t *testing.T, vm, engine string, id identity, flags ...string) string {
	root := get(filepath.EvalSymlinks(t.TempDir()))
	put(root+"/oc-workflow-vm", read(vm), 0700)
	var other *identity
	if engine != "" {
		put(root+"/oc-workflow-engine", read(engine), 0700)
		v := testID(engine)
		other = &v
	}
	put(root+"/automation_digest.h", header(id, other), 0600)
	for _, name := range []string{"automation_vm.c", "darwin_code.h"} {
		put(root+"/"+name, read("../../server/"+name), 0600)
	}
	if sim {
		flags = append(flags, "-include")
	}
	return compile(root+"/probe", hardened, append(flags, root+"/automation_vm.c", "../native-workflow-host/probe.c")...)
}
func probe(path string, data []byte, env ...string) []byte {
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, path)
	cmd.Stdin = bytes.NewReader(data)
	cmd.Env = append(os.Environ(), env...)
	if string(data) == "f" {
		extra := get(os.Open(os.DevNull))
		defer extra.Close()
		cmd.ExtraFiles = make([]*os.File, 98)
		cmd.ExtraFiles[97] = extra
	}
	out, err := cmd.Output()
	need(ctx.Err() == nil && (err == nil) == (len(out) > 0), "unexpected probe status")
	return out
}

func TestImage(t *testing.T) {
	work := get(filepath.EvalSymlinks(t.TempDir()))
	const source = fixtures + "image.c"
	vm := compile(work+"/vm", hardened, source)
	vmID := testID(vm)
	images := []string{vm}
	if sim {
		for _, limit := range []string{"1", "2"} {
			images = append(images, compile(work+"/vm"+limit, hardened, "-DSIM_DATA_LIMIT="+limit, source))
		}
	}
	for _, path := range images {
		for _, op := range []string{"eok", "n", "m"} {
			cmd := exec.CommandContext(t.Context(), path)
			cmd.Args[0] = "oc-workflow-vm"
			cmd.Stdin = strings.NewReader(op)
			out, err := cmd.Output()
			if op == "m" {
				need((cmd.ProcessState.ExitCode() == 4 || cmd.ProcessState.ExitCode() == 76) && len(out) == 0, "over budget")
				continue
			}
			check(err)
			need(op == "n" && bytes.HasPrefix(out, []byte("worked")) || op == "eok" && string(out) == "ok", "image failed")
		}
	}
	p := stage(t, vm, "", vmID)
	big := bytes.Repeat([]byte("abcd"), 5<<20)
	need(bytes.HasPrefix(probe(p, []byte("n")), []byte("worked")) && string(probe(p, []byte("ehello"))) == "hello" && bytes.Equal(probe(p, append([]byte("e"), big...)), big), "round trip")
	report := string(probe(p, []byte("f"), "OC_SECRET=leak"))
	fds := strings.Fields(strings.Split(report, "|")[0])
	need(len(fds) >= 3 && len(fds) <= 5 && fds[1] == "0" && fds[2] == "1" && !slices.Contains(fds, "3") && !slices.Contains(fds, "100"), report)
	need(strings.Contains(report, "|limits 10 0 33554432|") && strings.HasSuffix(report, "|env HOME=/nonexistent PATH=/nonexistent BUN_JSC_gcMaxHeapSize=268435456|fork blocked|file blocked|net blocked|exec blocked"), report)
	for _, op := range []string{"x", "q", "o", "m"} {
		need(len(probe(p, []byte(op))) == 0, "accepted invalid result "+op)
	}
	marker := work + "/vm-ran"
	marked := compile(work+"/marked", hardened, `-DMARKER="`+marker+`"`, source)
	id := testID(marked)
	ok := []byte("eok")
	good := stage(t, marked, "", id)
	need(string(probe(good, ok)) == "ok" && exists(marker), "missing marker")
	check(os.Remove(marker))
	for _, part := range [][]byte{id.digest, id.cdhash} {
		part[0] ^= 1
		bad := stage(t, marked, "", id)
		part[0] ^= 1
		need(len(probe(bad, ok)) == 0 && !exists(marker), "wrong identity accepted")
	}
	if sim {
		for _, flags := range strings.Fields("0x10101 0x10201 0x301 0x10305 0x10010301") {
			need(len(probe(good, ok, "SIM_CS_FLAGS="+flags)) == 0, "invalid signing flags")
		}
	} else {
		// The kernel can enforce hard and kill even when the CodeDirectory
		// omits them. Check the signed flags at the actual pinning boundary.
		runtimeOnly := compile(work+"/runtime-only", "runtime", `-DMARKER="`+marker+`"`, source)
		func() {
			defer func() {
				if got := recover(); got != "sign with runtime,hard,kill" {
					t.Fatalf("runtime-only pinning: expected signing flags rejection, got %v", got)
				}
			}()
			identify(runtimeOnly, false)
		}()
		// Force a matching pin for a process without hardened runtime.
		// The suspended-process check must reject it before its constructor.
		weak := compile(work+"/weak", "hard,kill", `-DMARKER="`+marker+`"`, source)
		data := read(weak)
		h := sha256.Sum256(data)
		cd := inspect(data).signature
		pos := be.Uint32(cd[16:])
		directory := cd[pos : pos+be.Uint32(cd[pos+4:])]
		need(be.Uint32(cd[12:]) == 0 && be.Uint32(directory[12:])&0x10300 == 0x300, "expected hard,kill without runtime")
		dir := sha256.Sum256(directory)
		need(len(probe(stage(t, weak, "", identity{h[:], dir[:20]}), ok)) == 0 && !exists(marker), "weak signature")
		// Keep the original cdhash but pin the changed bytes. The kernel alone
		// can reject this image after the launcher's digest check.
		body := read(vm)
		need(bytes.Count(body, []byte("no engine")) == 1, "missing test string")
		body = bytes.ReplaceAll(body, []byte("no engine"), []byte("no Engine"))
		put(work+"/patched", body, 0700)
		h = sha256.Sum256(body)
		need(len(probe(stage(t, work+"/patched", "", identity{h[:], vmID.cdhash}), []byte("g"))) == 0, "changed page ran")
	}
	installed := filepath.Dir(good) + "/oc-workflow-vm"
	data := read(installed)
	data[len(data)-1] ^= 1
	check(os.WriteFile(installed, data, 0700))
	need(len(probe(good, ok)) == 0 && !exists(marker), "modified image ran")
	engine := compile(work+"/engine", hardened, "-DENGINE", `-DMARKER="`+work+`/engine-ran"`, source)
	paired := stage(t, vm, engine, vmID)
	need(string(probe(paired, []byte("eno"))) == "no" && !exists(work+"/engine-ran"), "engine started early")
	big[0] = 'g'
	need(bytes.Equal(probe(paired, big), big) && exists(work+"/engine-ran"), "engine exchange")
	need(string(probe(paired, []byte("replay"))) == "replay", "nested search and fresh engine")
	need(len(probe(paired, []byte("X"))) == 0 && string(probe(p, []byte("g"))) == "no engine", "unexpected engine result")
	for _, scenario := range []string{"server", "guardian", "server-first", "guardian-first", "server-stopped", "guardian-stopped"} {
		t.Run(scenario, func(t *testing.T) { loseParent(t, p, scenario) })
	}
	deadline := stage(t, vm, "", vmID, "-DOCWF_DEADLINE_MS=1000")
	start := time.Now()
	need(len(probe(deadline, []byte("s"))) == 0 && time.Since(start) > 900*time.Millisecond && time.Since(start) < 4*time.Second && len(processes(filepath.Dir(deadline))) == 0, "deadline")
}

type child struct {
	parent          int
	status, command string
}

func processes(root string) map[int]child {
	result := map[int]child{}
	for row := range strings.Lines(run("ps", "-ax", "-o", "pid=", "-o", "ppid=", "-o", "stat=", "-o", "command=")) {
		fields := strings.Fields(row)
		if len(fields) < 4 || strings.HasPrefix(fields[2], "Z") || !strings.HasPrefix(fields[3], "oc-workflow-") && !strings.Contains(row, root) {
			continue
		}
		result[get(strconv.Atoi(fields[0]))] = child{get(strconv.Atoi(fields[1])), fields[2], strings.Join(fields[3:], " ")}
	}
	return result
}
func until(timeout time.Duration, reason string, fn func() bool) {
	end := time.Now().Add(timeout)
	for !fn() {
		need(time.Now().Before(end), reason)
		time.Sleep(20 * time.Millisecond)
	}
}
func loseParent(t *testing.T, p, scenario string) {
	root := filepath.Dir(p)
	server := exec.CommandContext(t.Context(), p)
	server.Stdin = strings.NewReader("s")
	server.SysProcAttr = &syscall.SysProcAttr{Setsid: sim}
	check(server.Start())
	defer func() {
		if server.ProcessState == nil {
			server.Process.Kill()
			server.Wait()
		}
	}()
	var guardian, image int
	pid := server.Process.Pid
	const wait = 3 * time.Second
	until(wait, "image not spinning", func() bool {
		rows := processes(root)
		for id, r := range rows {
			if strings.HasPrefix(r.command, "oc-workflow-vm") && strings.HasPrefix(r.status, "R") && rows[r.parent].parent == pid {
				image, guardian = id, r.parent
				return true
			}
		}
		return false
	})
	if scenario != "server" {
		// Go's BSD WaitStatus treats a SIGSTOP report as Continued.
		// Confirm the actual stopped state before touching any child PID.
		waitStopped := func(id int) {
			until(wait, fmt.Sprintf("process %d not stopped", id), func() bool {
				row, alive := processes(root)[id]
				need(alive, fmt.Sprintf("process %d ended before stop", id))
				return strings.HasPrefix(row.status, "T")
			})
		}
		check(server.Process.Signal(syscall.SIGSTOP))
		waitStopped(pid)
		// Only signal a child of a stopped process: its PID cannot be reused.
		freeze := func(id, parent int) {
			need(processes(root)[id].parent == parent, "child ended early")
			check(syscall.Kill(id, syscall.SIGSTOP))
			waitStopped(id)
		}
		if strings.HasPrefix(scenario, "server-") || strings.HasSuffix(scenario, "-stopped") {
			freeze(guardian, pid)
		}
		if strings.HasSuffix(scenario, "-stopped") {
			freeze(image, guardian)
		}
		if strings.HasPrefix(scenario, "guardian") {
			need(processes(root)[guardian].parent == pid, "guardian exited early")
			start := time.Now()
			check(syscall.Kill(guardian, syscall.SIGKILL))
			if scenario == "guardian" {
				check(server.Process.Signal(syscall.SIGCONT))
				server.Wait()
				need(server.ProcessState.ExitCode() == 70 && time.Since(start) < 2*time.Second && len(processes(root)) == 0, "guardian loss")
				return
			}
			until(wait, "image outlived guardian", func() bool { return len(processes(root)) == 1 })
		}
	}
	check(server.Process.Kill())
	server.Wait()
	until(wait, "orphan after "+scenario, func() bool { return len(processes(root)) == 0 })
}

func TestSupervisor(t *testing.T) {
	root := get(filepath.EvalSymlinks(t.TempDir()))
	source := fixtures + "owner.c"
	managed := compile(root+"/managed", hardened, source)
	id := testID(managed)
	peer := func(name, path, digest, code string) string {
		return compile(root+"/"+name, hardened, "-DPEER", `-DOC_OWNER_IMAGE="`+path+`"`, `-DOC_OWNER_SHA256="`+digest+`"`, `-DOC_OWNER_CDHASH="`+code+`"`, source)
	}
	digest, code := fmt.Sprintf("%x", id.digest), fmt.Sprintf("%x", id.cdhash)
	good := peer("peer", managed, digest, code)
	other := peer("other", "", "", "")
	session := func(owner, server string, fn func(*os.Process, func(string) string)) {
		ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, owner, server, other)
		in := get(cmd.StdinPipe())
		out := bufio.NewReader(get(cmd.StdoutPipe()))
		check(cmd.Start())
		defer func() { in.Close(); cmd.Process.Kill(); cmd.Wait() }()
		fn(cmd.Process, func(op string) string {
			if op != "" {
				_, err := fmt.Fprintln(in, op)
				check(err)
			}
			return strings.TrimSpace(get(out.ReadString('\n')))
		})
	}
	session(managed, good, func(_ *os.Process, ask func(string) string) {
		need(ask("")+ask("c")+ask("c")+ask("a")+ask("c") == "11100", "attach and revoke")
	})
	reject := func(_ *os.Process, ask func(string) string) { need(ask("")+ask("c") == "00", "unexpected owner") }
	for _, bad := range []string{peer("sha", managed, strings.Repeat("0", 64), code), peer("code", managed, digest, strings.Repeat("0", 40)), peer("short", managed, digest, code[:39])} {
		session(managed, bad, reject)
	}
	copy := root + "/copy"
	put(copy, read(managed), 0700)
	session(copy, good, reject)
	check(os.Chmod(managed, 0777))
	session(managed, good, reject)
	check(os.Chmod(managed, 0700))
	check(os.Link(managed, root+"/link"))
	session(managed, good, reject)
	check(os.Remove(root + "/link"))
	session(managed, good, func(_ *os.Process, ask func(string) string) {
		need(ask("") == "1", "initial owner")
		check(os.Rename(managed, root+"/old"))
		put(managed, read(copy), 0700)
		need(ask("c") == "0", "changed owner")
		check(os.Rename(root+"/old", managed))
		need(ask("c") == "0", "owner regained access")
	})
	for _, sig := range []syscall.Signal{syscall.SIGUSR1, syscall.SIGKILL} {
		session(managed, good, func(p *os.Process, ask func(string) string) {
			need(ask("") == "1", "initial owner")
			check(p.Signal(sig))
			until(3*time.Second, "owner not revoked", func() bool { return ask("c") == "0" })
		})
	}
}
