package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unicode/utf8"

	"ocplace/plat"
)

type setupObject = map[string]any

func (h *placeHandle) setupAction(c placeCall) (any, error) {
	if !placeHex.MatchString(h.Space) || !placeHex.MatchString(h.Gate) || h.Space == h.Gate || h.ID == "" || h.Workspace == "" {
		return nil, placeDenied
	}
	if c.Op == "setupRead" && (h.State == "running" || h.State == "stopped") {
		return setupRead(h)
	}
	if h.State != "running" || h.Start == "" {
		return nil, placeDenied
	}
	switch c.Op {
	case "setupStart":
		return setupStart(h, c.Reply)
	case "setupJournal":
		return readSetupJournal(h.Gate), nil
	case "setupReload":
		return setupReload(h.Space), nil
	}
	return nil, placeDenied
}

func setupCall(ctx context.Context, target string) *spaceCall {
	return &spaceCall{ctx: ctx, argv: []string{placeCLI, "--host", placeDaemon, "exec", "--interactive", "--user", "1000:1000", target}}
}

func setupError(code, message string) setupObject {
	return setupObject{"code": code, "message": message, "details": nil}
}

func setupReload(target string) setupObject {
	ctx, cancel := context.WithTimeout(context.Background(), 180*time.Second)
	defer cancel()
	c := setupCall(ctx, target)
	s := &spaceSession{lock: make(chan struct{}, 1)}
	cookie := ""
	for attempt := 0; attempt < 2; attempt++ {
		var code string
		cookie, code = c.login(s, cookie)
		if code != "" {
			return setupError(code, "Could not open a session inside the space.")
		}
		req, _ := http.NewRequestWithContext(ctx, "POST", "http://"+spaceHost+"/api/config/reload", nil)
		req.Header.Set("Accept", "application/json")
		req.Header.Set("Accept-Encoding", "identity")
		req.Header.Set("Cookie", cookie)
		res, err := c.roundTrip(req)
		if err != nil {
			break
		}
		if res.StatusCode == 401 && attempt == 0 {
			res.Body.Close()
			continue
		}
		var body setupObject
		if res.StatusCode == 200 {
			raw, e := io.ReadAll(io.LimitReader(res.Body, 65537))
			res.Body.Close()
			if e == nil && len(raw) <= 65536 && json.Unmarshal(raw, &body) == nil && body["success"] == true && body["requiresReload"] == true {
				return setupObject{"ok": true}
			}
		} else {
			res.Body.Close()
		}
		return setupError("opencode_restart_failed", fmt.Sprintf("OpenCode inside the space did not restart (status %d).", res.StatusCode))
	}
	return setupError("space_unreachable", "Could not reach the server inside the space.")
}

func setupNumber(v any) int64 {
	n, _ := v.(float64)
	if math.Abs(n) > 9007199254740991 || math.Trunc(n) != n {
		return 0
	}
	return int64(n)
}

func journalText(v any) string {
	var s string
	switch x := v.(type) {
	case string:
		s = x
	case float64:
		if x == 0 {
			return "0"
		}
		b, _ := json.Marshal(x)
		s = string(b)
	case bool:
		s = strconv.FormatBool(x)
	default:
		return ""
	}
	units := utf16.Encode([]rune(s))
	if len(units) > 256 {
		return string(utf16.Decode(units[:256]))
	}
	return s
}

func setupJournal(raw string) setupObject {
	bad := func(why string) setupObject {
		return setupError("gatekeeper_answer_unreadable", "The network filter of the space "+why)
	}
	head, body, ok := strings.Cut(raw, "\r\n\r\n")
	if len(head) > 65536 {
		return bad("answered with more than 65536 bytes of headers")
	}
	status := regexp.MustCompile(`^HTTP/[\d.]+ (\d{3})(?: |$|\r)`).FindStringSubmatch(head)
	if !ok || status == nil {
		return bad("answered with something that is not HTTP")
	}
	if strings.Count(head, "\r\n") > 200 {
		return bad("answered with more than 200 header lines")
	}
	if status[1] != "200" {
		return bad("answered " + status[1] + " for its journal")
	}
	if n := len(utf16.Encode([]rune(body))); n > 1048576 {
		return bad(fmt.Sprintf("answered with a journal of %d characters, more than the 1048576 the host reads", n))
	}
	var value any
	if json.Unmarshal([]byte(body), &value) != nil {
		return bad("answered with a journal that is not JSON")
	}
	data, _ := value.(setupObject)
	entries, ok := data["records"].([]any)
	if !ok {
		return bad("answered with a journal that holds no records")
	}
	records := make([]setupObject, 0, min(1000, len(entries)))
	for _, entry := range entries[:cap(records)] {
		m, _ := entry.(setupObject)
		records = append(records, setupObject{"at": journalText(m["at"]), "listener": journalText(m["listener"]),
			"host": journalText(m["host"]), "port": setupNumber(m["port"]), "decision": journalText(m["decision"])})
	}
	return setupObject{"records": records, "since": journalText(data["since"]), "dropped": max(0, setupNumber(data["dropped"]))}
}

type setupWindow struct {
	data  []byte
	limit int
	tail  bool
}

func (w *setupWindow) Write(p []byte) (int, error) {
	n := len(p)
	if len(w.data)+n > w.limit {
		if !w.tail {
			return 0, placeDenied
		}
		if n >= w.limit {
			w.data = w.data[:0]
			p = p[n-w.limit:]
		} else {
			w.data = w.data[:copy(w.data, w.data[len(w.data)+n-w.limit:])]
		}
	}
	w.data = append(w.data, p...)
	return n, nil
}

func readSetupJournal(target string) setupObject {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := setupCall(ctx, target).command(ctx, "/usr/bin/curl", "--disable", "--noproxy", "*", "--silent", "--show-error", "--include", "--max-time", "20", "--config", "-")
	cmd.Stdin = strings.NewReader("url = \"http://127.0.0.1:9099/journal\"\nrequest = \"GET\"\nheader = \"Expect:\"\n")
	out := &setupWindow{limit: 4 << 20}
	cmd.Stdout = out
	cmd.WaitDelay = time.Second
	if err := cmd.Run(); err != nil {
		if errors.Is(err, placeDenied) {
			return setupError("gatekeeper_answer_unreadable", "The network filter of the space answered with more data than the host accepts")
		}
		return setupError("gatekeeper_unreachable", "The request to the network filter did not finish.")
	}
	return setupJournal(string(out.data))
}

var setupEscape = regexp.MustCompile(`\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[@-_]?|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\x{202a}-\x{202e}\x{2066}-\x{2069}]`)
var setupRoot = regexp.MustCompile(`\$\{?ROOT_(?:PROJECT|WORKTREE)_PATH\}?`)

func setupOutput(s string) string {
	lines := strings.Split(s, "\n")
	for i, line := range lines {
		line = strings.TrimRight(line, "\r")
		lines[i] = setupEscape.ReplaceAllString(line[strings.LastIndexByte(line, '\r')+1:], "")
	}
	for len(lines) > 0 && strings.TrimSpace(lines[len(lines)-1]) == "" {
		lines = lines[:len(lines)-1]
	}
	units := utf16.Encode([]rune(strings.Join(lines[max(0, len(lines)-200):], "\n")))
	return string(utf16.Decode(units[max(0, len(units)-32768):]))
}

func setupOne(target, dir, command string) (any, bool, string) {
	began := time.Now()
	ctx, cancel := context.WithTimeout(context.Background(), 3660*time.Second)
	defer cancel()
	cmd := setupCall(ctx, target).command(ctx, "/usr/bin/timeout", "-k", "10", "3600", "/bin/sh", "-c", `cd -- "$1" || exit 1; exec /bin/bash -c "$2" 2>&1`, "openchamber-setup", dir, setupRoot.ReplaceAllLiteralString(command, dir))
	out, stderr := &setupWindow{limit: 256 << 10, tail: true}, &setupWindow{limit: 256 << 10, tail: true}
	cmd.Stdout, cmd.Stderr = out, stderr
	cmd.WaitDelay = time.Second
	err := cmd.Run()
	if err == nil {
		return 0, false, ""
	}
	var exit *exec.ExitError
	if ctx.Err() != nil || !errors.As(err, &exit) || exit.ExitCode() < 0 {
		return nil, ctx.Err() != nil, "The setup command did not finish."
	}
	text := string(out.data)
	if len(stderr.data) > 0 {
		if text != "" {
			text += "\n"
		}
		text += string(stderr.data)
	}
	return exit.ExitCode(), exit.ExitCode() == 124 && time.Since(began) >= time.Hour, setupOutput(text)
}

// The per-container lock survives release of the profile lease. A separate
// directory descriptor anchors atomic replacements until the last command.
var setupRuns sync.Map

func setupFile(h *placeHandle, lock bool) (*os.File, error) {
	name := "setup-" + h.Space
	flags := syscall.O_RDONLY
	if lock {
		name += ".lock"
		flags = syscall.O_RDWR | syscall.O_CREAT
	}
	fd, err := plat.Openat(int(h.dir.Fd()), name, flags|plat.Safe, 0600)
	if err != nil {
		return nil, err
	}
	f := os.NewFile(uintptr(fd), "setup")
	if st, e := f.Stat(); e != nil || !plat.Private(fd, false) || st.Size() > 262144 {
		f.Close()
		return nil, placeDenied
	}
	return f, nil
}

func setupRemember(dir *os.File, target string, record setupObject) error {
	raw, err := json.Marshal(record)
	if err != nil || len(raw) > 262144 {
		return placeDenied
	}
	d := int(dir.Fd())
	name := "setup-" + target
	tmp := name + ".next"
	if err = plat.Unlinkat(d, tmp); err != nil && !errors.Is(err, syscall.ENOENT) {
		return err
	}
	fd, err := plat.Openat(d, tmp, syscall.O_WRONLY|syscall.O_CREAT|syscall.O_EXCL|plat.Safe, 0600)
	if err != nil {
		return err
	}
	f := os.NewFile(uintptr(fd), "setup")
	defer f.Close()
	defer plat.Unlinkat(d, tmp)
	if _, err = f.Write(raw); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = plat.Renameat(d, tmp, d, name); err != nil {
		return err
	}
	return plat.Sync(int(dir.Fd()))
}

func setupRead(h *placeHandle) (any, error) {
	if current, ok := setupRuns.Load(h.Space); ok {
		return current, nil
	}
	f, err := setupFile(h, false)
	if errors.Is(err, syscall.ENOENT) {
		return setupObject{"setup": nil, "output": nil}, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, 262145))
	if err != nil || len(raw) > 262144 {
		return nil, placeDenied
	}
	if len(raw) == 0 {
		return setupObject{"setup": nil, "output": nil}, nil
	}
	var result setupObject
	if json.Unmarshal(raw, &result) != nil {
		return nil, placeDenied
	}
	state, _ := result["setup"].(setupObject)
	switch state["state"] {
	case "running":
		return setupObject{"setup": setupObject{"state": "interrupted", "total": state["total"]}, "output": nil}, nil
	case "failed", "done":
		return result, nil
	}
	return nil, placeDenied
}

func setupNow() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }

func setupStart(h *placeHandle, raw string) (any, error) {
	var items []any
	if json.Unmarshal([]byte(raw), &items) != nil || items == nil || len(items) > 100 {
		return nil, placeDenied
	}
	var commands []string
	for _, item := range items {
		command, ok := item.(string)
		if !ok || utf8.RuneCountInString(command) > 4000 {
			return nil, placeDenied
		}
		if strings.TrimSpace(command) != "" {
			commands = append(commands, command)
		}
	}
	f, err := setupFile(h, true)
	if err != nil {
		return nil, err
	}
	if err = plat.TryLock(int(f.Fd())); err != nil {
		f.Close()
		if !errors.Is(err, syscall.EWOULDBLOCK) {
			return nil, err
		}
		return setupError("space_setup_running", "The setup commands of this space are still running. Wait for them to finish."), nil
	}
	total := len(commands)
	if total == 0 {
		f.Close()
		return setupError("invalid_setup_commands", "There are no setup commands to run."), nil
	}
	target, dir, start := h.Space, h.Workspace, setupNow()
	running := func(index int) setupObject {
		return setupObject{"setup": setupObject{"state": "running", "total": total, "index": index, "command": commands[index]}, "output": nil}
	}
	first := running(0)
	fd, err := plat.Openat(int(h.dir.Fd()), ".", syscall.O_RDONLY|plat.Directory|plat.Safe, 0)
	if err != nil {
		f.Close()
		return nil, err
	}
	profile := os.NewFile(uintptr(fd), "setup-profile")
	if err = setupRemember(profile, target, setupObject{"setup": setupObject{"state": "running", "total": total, "startedAt": start}}); err != nil {
		profile.Close()
		f.Close()
		return nil, err
	}
	setupRuns.Store(target, first)
	setupNote(h.ID)
	go func(id string) {
		// Last, when the lock is free and the result is on disk.
		defer setupNote(id)
		defer f.Close()
		defer profile.Close()
		defer setupRuns.Delete(target)
		for i, command := range commands {
			if i != 0 {
				setupRuns.Store(target, running(i))
				setupNote(id)
			}
			code, timedOut, output := setupOne(target, dir, command)
			if code != 0 {
				_ = setupRemember(profile, target, setupObject{"setup": setupObject{"state": "failed", "total": total, "index": i, "command": command, "exitCode": code, "timedOut": timedOut, "startedAt": start, "finishedAt": setupNow()}, "output": output})
				return
			}
		}
		_ = setupRemember(profile, target, setupObject{"setup": setupObject{"state": "done", "total": total}, "output": nil})
	}(h.ID)
	return first, nil
}

func setupRemove(h *placeHandle) error {
	if !placeHex.MatchString(h.Space) {
		return placeDenied
	}
	lock, err := setupFile(h, true)
	if err != nil {
		return err
	}
	defer lock.Close()
	if plat.TryLock(int(lock.Fd())) != nil {
		return placeDenied
	}
	for _, suffix := range []string{"", ".next", ".lock"} {
		if err := plat.Unlinkat(int(h.dir.Fd()), "setup-"+h.Space+suffix); err != nil && !errors.Is(err, syscall.ENOENT) {
			return err
		}
	}
	return nil
}
