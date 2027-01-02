// The real OpenCode renames its process, which no stand-in does, so only here is it seen
// whether a server finds its own again. The provider of the model is the only thing replaced.
package opencodereal

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

const password = "opencode-real-check"

type stand struct {
	t              *testing.T
	root, home     string
	port           int
	env            []string
	cookie         string
	mu             sync.Mutex
	asked, release chan struct{}
}

func (s *stand) gate() (chan struct{}, chan struct{}) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.asked, s.release
}

func (s *stand) arm() {
	s.mu.Lock()
	s.asked, s.release = make(chan struct{}), make(chan struct{})
	s.mu.Unlock()
}

// Says "first part", waits, then says "last part".
func (s *stand) provider(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	w.Header().Set("Content-Type", "text/event-stream")
	say := func(text, reason string) {
		delta, finish := map[string]any{"role": "assistant", "content": text}, any(nil)
		if reason != "" {
			delta, finish = map[string]any{}, reason
		}
		row, _ := json.Marshal(map[string]any{"id": "c", "object": "chat.completion.chunk", "created": 1, "model": "local",
			"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": finish}}})
		fmt.Fprintf(w, "data: %s\n\n", row)
		w.(http.Flusher).Flush()
	}
	if !bytes.Contains(body, []byte("Lab question")) || bytes.Contains(body, []byte("title")) && !bytes.Contains(body, []byte(`"tools"`)) {
		say("Lab", "")
		say("", "stop")
		fmt.Fprint(w, "data: [DONE]\n\n")
		return
	}
	asked, release := s.gate()
	say("first part, ", "")
	select {
	case <-asked:
	default:
		close(asked)
	}
	select {
	case <-release:
	case <-r.Context().Done():
		return
	}
	say("last part", "")
	say("", "stop")
	fmt.Fprint(w, "data: [DONE]\n\n")
}

func words(pid int, name string) []string {
	raw, _ := os.ReadFile(fmt.Sprintf("/proc/%d/%s", pid, name))
	return strings.Split(strings.Trim(string(raw), "\x00"), "\x00")
}

func parent(pid int) int {
	raw, _ := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	at := bytes.LastIndexByte(raw, ')')
	if at < 0 {
		return 0
	}
	fields := strings.Fields(string(raw[at+1:]))
	if fields[0] == "Z" {
		return 0
	}
	n, _ := strconv.Atoi(fields[1])
	return n
}

// Living processes of this stand.
func (s *stand) processes(want func(int, map[string]string) bool) []int {
	all, _ := os.ReadDir("/proc")
	found := []int{}
	for _, row := range all {
		pid, err := strconv.Atoi(row.Name())
		if err != nil || parent(pid) == 0 {
			continue
		}
		env := map[string]string{}
		for _, line := range words(pid, "environ") {
			if name, value, ok := strings.Cut(line, "="); ok {
				env[name] = value
			}
		}
		if env["HOME"] == s.home && want(pid, env) {
			found = append(found, pid)
		}
	}
	return found
}

func (s *stand) servers() []int {
	return s.processes(func(pid int, _ map[string]string) bool {
		exe, _ := os.Readlink(fmt.Sprintf("/proc/%d/exe", pid))
		return strings.HasPrefix(exe, s.root) && strings.HasSuffix(strings.TrimSuffix(exe, " (deleted)"), "/libexec/server")
	})
}

// Only the server gives this variable, and only to OpenCode, whose commands inherit it.
func (s *stand) opencodes() []int {
	all, known, top := s.processes(func(pid int, env map[string]string) bool { return env["OPENCODE_SERVER_PASSWORD"] != "" }), map[int]bool{}, []int{}
	for _, pid := range all {
		known[pid] = true
	}
	for _, pid := range all {
		if !known[parent(pid)] {
			top = append(top, pid)
		}
	}
	return top
}

func (s *stand) request(method, path string, body any) (int, []byte) {
	var in io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		in = bytes.NewReader(raw)
	}
	base := fmt.Sprintf("http://127.0.0.1:%d", s.port)
	r, _ := http.NewRequest(method, base+path, in)
	r.Header.Set("Origin", base)
	r.Header.Set("Sec-Fetch-Site", "same-origin")
	r.Header.Set("Content-Type", "application/json")
	if s.cookie != "" {
		r.Header.Set("Cookie", s.cookie)
	}
	client := http.Client{Timeout: 20 * time.Second}
	reply, err := client.Do(r)
	if err != nil {
		return 0, []byte(err.Error())
	}
	defer reply.Body.Close()
	if path == "/auth/session" && method == "POST" {
		for _, c := range reply.Cookies() {
			s.cookie = c.Name + "=" + c.Value
		}
	}
	out, _ := io.ReadAll(reply.Body)
	return reply.StatusCode, out
}

func (s *stand) until(what string, wait time.Duration, done func() bool) {
	s.t.Helper()
	for end := time.Now().Add(wait); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
		if done() {
			return
		}
	}
	_, health := s.request("GET", "/health", nil)
	log, _ := exec.Command("sh", "-c", "tail -n 25 "+s.home+"/.config/openchamber/logs/*.log "+s.root+"/out.txt").CombinedOutput()
	s.t.Fatalf("%s: not within %s\nOpenCode %v\nhealth %s\n%s", what, wait, s.opencodes(), health, log)
}

func (s *stand) ready(what string) {
	s.t.Helper()
	s.until(what, 60*time.Second, func() bool {
		_, body := s.request("GET", "/health", nil)
		var health struct{ OpenCodeRunning, IsOpenCodeReady bool }
		return json.Unmarshal(body, &health) == nil && health.OpenCodeRunning && health.IsOpenCodeReady
	})
	if code, body := s.request("POST", "/auth/session", map[string]string{"password": password}); code != 200 {
		s.t.Fatalf("%s: sign-in %d %s", what, code, body)
	}
}

func (s *stand) one(what string) int {
	s.t.Helper()
	now := s.opencodes()
	if len(now) != 1 {
		s.t.Fatalf("%s: %d OpenCode processes %v", what, len(now), now)
	}
	return now[0]
}

// A chat whose turn waits for the model.
func (s *stand) ask() string {
	s.t.Helper()
	s.arm()
	code, body := s.request("POST", "/api/session", map[string]any{"location": map[string]string{"directory": s.root + "/project"}, "model": map[string]string{"providerID": "fixture", "id": "local"}})
	var made struct{ Data struct{ ID string } }
	if json.Unmarshal(body, &made) != nil || made.Data.ID == "" {
		s.t.Fatalf("new chat: %d %s", code, body)
	}
	code, body = s.request("POST", "/api/session/"+made.Data.ID+"/prompt", map[string]any{"text": "Lab question"})
	if code/100 != 2 {
		s.t.Fatalf("prompt: %d %s", code, body)
	}
	asked, _ := s.gate()
	select {
	case <-asked:
	case <-time.After(30 * time.Second):
		_, body = s.request("GET", "/api/session/"+made.Data.ID+"/message", nil)
		s.t.Fatalf("the model was not asked: %s", body)
	}
	return made.Data.ID
}

func (s *stand) finish(what, chat string, wait time.Duration) {
	s.t.Helper()
	_, release := s.gate()
	close(release)
	s.until(what+": the answer in the chat", wait, func() bool {
		_, body := s.request("GET", "/api/session/"+chat+"/message", nil)
		return bytes.Contains(body, []byte("last part"))
	})
}

func (s *stand) command(args ...string) *exec.Cmd {
	c := exec.Command(filepath.Join(s.root, "npm/bin/openchamber"), args...)
	c.Env, c.Dir = s.env, s.root+"/project"
	return c
}

func (s *stand) run(args ...string) {
	s.t.Helper()
	out, err := s.command(args...).CombinedOutput()
	s.t.Logf("openchamber %s: %v\n%s", strings.Join(args, " "), err, out)
	if err != nil {
		s.t.FailNow()
	}
}

func put(t *testing.T, name, text string, mode os.FileMode) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(name), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(name, []byte(text), mode); err != nil {
		t.Fatal(err)
	}
}

func TestInstalledOpenCode(t *testing.T) { lives(t, os.Getenv("OPENCODE"), false) }

// The package brings this one and runs it with Node. It loses its command line.
func TestBundledOpenCode(t *testing.T) { lives(t, "", false) }

// A server started without npm has a supervisor, which starts the next one by itself.
func TestBundledOpenCodeUnderSupervisor(t *testing.T) { lives(t, "", true) }

func lives(t *testing.T, binary string, supervised bool) {
	root, err := os.MkdirTemp(os.Getenv("TMPDIR"), "opencode-real-")
	if err != nil {
		t.Fatal(err)
	}
	s := &stand{t: t, root: root, home: root + "/home"}
	s.arm()
	model := httptest.NewServer(http.HandlerFunc(s.provider))
	t.Cleanup(func() {
		model.CloseClientConnections()
		for range 3 {
			for _, pid := range s.processes(func(int, map[string]string) bool { return true }) {
				_ = syscall.Kill(pid, syscall.SIGKILL)
			}
			time.Sleep(200 * time.Millisecond)
		}
		if !t.Failed() {
			_ = os.RemoveAll(root)
		}
	})
	installed := root + "/npm/lib/node_modules/@openchamber/web"
	if err = os.MkdirAll(filepath.Dir(installed), 0o700); err != nil {
		t.Fatal(err)
	}
	if out, e := exec.Command("cp", "-a", "--reflink=auto", os.Getenv("PACKAGE"), installed).CombinedOutput(); e != nil {
		t.Fatalf("%s", out)
	}
	native := installed + "/node_modules/@openchamber/web-linux-x64"
	if out, e := exec.Command("cp", "--remove-destination", os.Getenv("SERVER"), native+"/libexec/server").CombinedOutput(); e != nil {
		t.Fatalf("%s", out)
	}
	put(t, root+"/npm/bin/.keep", "", 0o600)
	if err = os.Symlink("../lib/node_modules/@openchamber/web/bin/openchamber.exe", root+"/npm/bin/openchamber"); err != nil {
		t.Fatal(err)
	}
	// npm brings the next version: the same files under another number.
	put(t, root+"/tools/npm", "#!/bin/sh\necho \"$*\" >> '"+root+"/npm.log'\ncase \"$*\" in\n*install*|*add*) for f in '"+installed+"/package.json' '"+native+"/package.json'; do sed -i 's/\"2\\.[0-9.]*\"\\(,\\?\\)$/\"2.99.0\"\\1/' \"$f\"; done ;;\n--version) echo 11.0.0 ;;\n*prefix*) echo '"+root+"/npm' ;;\n*root*) echo '"+root+"/npm/lib/node_modules' ;;\n*view*) echo 2.99.0 ;;\n*) echo '{}' ;;\nesac\n", 0o755)
	registry := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/v1") {
			w.WriteHeader(404)
			return
		}
		fmt.Fprint(w, `{"version":"2.99.0","dist-tags":{"latest":"2.99.0"},"engines":{},"versions":{"2.99.0":{"version":"2.99.0","engines":{}}}}`)
	}))
	t.Cleanup(registry.Close)
	config, _ := json.Marshal(map[string]any{"model": "fixture/local", "providers": map[string]any{"fixture": map[string]any{
		"name": "Fixture", "package": "aisdk:@ai-sdk/openai-compatible", "settings": map[string]string{"baseURL": model.URL + "/v1", "apiKey": "fixture"},
		"models": map[string]any{"local": map[string]string{"modelID": "local", "name": "Local"}}}}})
	put(t, s.home+"/.config/opencode/opencode.json", string(config), 0o600)
	put(t, root+"/project/README.md", "Lab\n", 0o600)
	probe, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	s.port = probe.Addr().(*net.TCPAddr).Port
	_ = probe.Close()
	s.env = []string{"HOME=" + s.home, "PATH=" + root + "/tools:" + root + "/npm/bin:/usr/bin:/bin", "LANG=C.UTF-8", "TMPDIR=" + root, "SHELL=/bin/sh",
		"OPENCHAMBER_UI_PASSWORD=" + password, "OPENCODE_DISABLE_MODELS_FETCH=1", "OPENCODE_DISABLE_AUTOUPDATE=1", "DO_NOT_TRACK=1",
		"npm_config_registry=" + registry.URL, "OPENCHAMBER_UPDATE_API_URL=" + registry.URL + "/v1", "OPENCHAMBER_PACKAGE_MANAGER=npm"}
	if binary != "" {
		s.env = append(s.env, "OPENCODE_BINARY="+binary)
	}
	port := strconv.Itoa(s.port)
	server := s.servers

	serve := func() { s.run("serve", "--port", port) }
	if supervised {
		serve = func() {
			out, e := os.OpenFile(root+"/out.txt", os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
			if e != nil {
				t.Fatal(e)
			}
			defer out.Close()
			c := exec.Command(native+"/libexec/server", "--port", port)
			c.Dir, c.Stdout, c.Stderr = root+"/project", out, out
			c.Env = append([]string{"OPENCHAMBER_LOCAL_PERSISTENT=1", "OPENCHAMBER_LOCAL_CLI_UI=1", "OPENCHAMBER_LOCAL_OPENCODE_DISCOVER=1", "OPENCHAMBER_LOCAL_DIRECTORY=" + root + "/project",
				"OPENCHAMBER_LOCAL_UI_PASSWORD=" + password, "OPENCHAMBER_LOCAL_TOKEN=" + strings.Repeat("ab", 32), "OPENCHAMBER_LOCAL_DIST=" + native + "/dist", "OPENCHAMBER_VERSION=2.12.1"}, s.env...)
			if e = c.Start(); e != nil {
				t.Fatal(e)
			}
			go func() { _ = c.Wait() }()
		}
	}
	serve()
	s.ready("first start")
	before := s.one("first start")
	if name := words(before, "cmdline"); binary == "" && len(name) != 1 {
		t.Logf("the bundled OpenCode kept its command line: %q", name)
	}

	chat := s.ask()
	worker := 0
	for _, pid := range server() {
		if parent(before) == pid {
			worker = pid
		}
	}
	if worker == 0 {
		t.Fatalf("no server among %v started OpenCode", server())
	}
	_ = syscall.Kill(worker, syscall.SIGKILL)
	s.until("the killed server is gone", 10*time.Second, func() bool { return parent(worker) == 0 })
	if !supervised {
		serve()
	}
	s.ready("after the crash")
	if now := s.one("after the crash"); now != before {
		t.Fatalf("after the crash OpenCode is %d, it was %d", now, before)
	}
	s.finish("after the crash", chat, 30*time.Second)

	// The supervisor dies too, as when the whole group is killed or the command was started in the foreground.
	chat = s.ask()
	for _, pid := range server() {
		_ = syscall.Kill(pid, syscall.SIGKILL)
	}
	s.until("no server", 10*time.Second, func() bool { return len(server()) == 0 })
	serve()
	s.ready("started again")
	if now := s.one("started again"); now != before {
		t.Fatalf("started again OpenCode is %d, it was %d", now, before)
	}
	s.finish("started again", chat, 30*time.Second)

	leave := func() {
		for _, pid := range server() {
			if !contains(server(), parent(pid)) {
				_ = syscall.Kill(pid, syscall.SIGTERM)
			}
		}
		s.until("no server and no OpenCode after the end", 15*time.Second, func() bool { return len(server()) == 0 && len(s.opencodes()) == 0 })
	}
	steps := []string{"restart", "update"}
	if supervised {
		steps = []string{"ended and started"}
	}
	for _, name := range steps {
		chat = s.ask()
		if supervised {
			leave()
			serve()
		} else {
			s.run(name)
		}
		s.ready(name)
		s.one(name)
		s.finish(name, chat, 120*time.Second)
		s.one(name + ", later")
	}

	if supervised {
		leave()
	} else {
		s.run("stop")
	}
	s.until("nothing after stop", 10*time.Second, func() bool { return len(server()) == 0 && len(s.opencodes()) == 0 })
}

func contains(list []int, one int) bool {
	for _, item := range list {
		if item == one {
			return true
		}
	}
	return false
}
