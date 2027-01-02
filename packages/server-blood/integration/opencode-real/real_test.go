// The real OpenCode renames its process, which no stand-in does, so only here is it seen
// whether a server finds its own again. The provider of the model is the only thing replaced.
package opencodereal

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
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
	replies        []string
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
	send := func(delta map[string]any, finish any) {
		row, _ := json.Marshal(map[string]any{"id": "c", "object": "chat.completion.chunk", "created": 1, "model": "local",
			"choices": []any{map[string]any{"index": 0, "delta": delta, "finish_reason": finish}}})
		fmt.Fprintf(w, "data: %s\n\n", row)
		w.(http.Flusher).Flush()
	}
	say := func(text, reason string) {
		if reason != "" {
			send(map[string]any{}, reason)
			return
		}
		send(map[string]any{"role": "assistant", "content": text}, nil)
	}
	if bytes.Contains(body, []byte("Lab tool")) && bytes.Contains(body, []byte(`"tools"`)) {
		s.tool(body, send, say)
		fmt.Fprint(w, "data: [DONE]\n\n")
		return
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

// The model of a "Lab tool" chat: asks the server for the projects through the openchamber tool, then says "tool done".
func (s *stand) tool(body []byte, send func(map[string]any, any), say func(string, string)) {
	var ask struct {
		Messages []struct {
			Role    string
			Content json.RawMessage
		}
		Tools []struct{ Function struct{ Name string } }
	}
	_ = json.Unmarshal(body, &ask)
	if last := ask.Messages[len(ask.Messages)-1]; last.Role == "tool" {
		s.mu.Lock()
		s.replies = append(s.replies, string(last.Content))
		s.mu.Unlock()
		say("tool done", "")
		say("", "stop")
		return
	}
	// What comes after the call, such as the report of a run, only gets a word.
	for _, message := range ask.Messages {
		if message.Role == "tool" {
			say("noted", "")
			say("", "stop")
			return
		}
	}
	var call struct {
		Name  string
		Input json.RawMessage
	}
	if found := regexp.MustCompile(`Lab tool ([0-9a-f]+)`).FindSubmatch(body); found != nil {
		raw, _ := hex.DecodeString(string(found[1]))
		_ = json.Unmarshal(raw, &call)
	}
	// With Code Mode some tools are reached through a script.
	name, input := "execute", any(map[string]string{"code": "try { return await tools." + call.Name + "(" + string(call.Input) + `) } catch (e) { return "refused: " + e.message }`})
	for _, tool := range ask.Tools {
		if tool.Function.Name == call.Name {
			name, input = call.Name, call.Input
		}
	}
	arguments, _ := json.Marshal(input)
	send(map[string]any{"role": "assistant", "tool_calls": []any{map[string]any{"index": 0, "id": fmt.Sprintf("call_%d", time.Now().UnixNano()), "type": "function",
		"function": map[string]string{"name": name, "arguments": string(arguments)}}}}, nil)
	say("", "tool_calls")
}

type process struct {
	pid       int
	exe       string
	args, env []string
}

func (p process) variable(name string) string {
	for _, line := range p.env {
		if key, value, ok := strings.Cut(line, "="); ok && key == name {
			return value
		}
	}
	return ""
}

// Living processes of this stand.
func (s *stand) processes(want func(process) bool) []int {
	found := []int{}
	for _, p := range table() {
		if (p.variable("HOME") == s.home || strings.HasPrefix(p.exe, s.root+"/")) && want(p) {
			found = append(found, p.pid)
		}
	}
	return found
}

func (s *stand) programs(name string) []int {
	return s.processes(func(p process) bool {
		return strings.HasPrefix(p.exe, s.root+"/") && strings.HasSuffix(p.exe, "/libexec/"+name)
	})
}

func (s *stand) servers() []int { return s.programs("server") }

// Only the server gives this variable, and only to OpenCode, whose commands inherit it.
func (s *stand) opencodes() []int {
	all, known, top := s.processes(func(p process) bool { return p.variable("OPENCODE_PASSWORD") != "" }), map[int]bool{}, []int{}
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

func (s *stand) prompt(text string) string {
	s.t.Helper()
	code, body := s.request("POST", "/api/session", map[string]any{"location": map[string]string{"directory": s.root + "/project"}, "model": map[string]string{"providerID": "fixture", "id": "local"}})
	var made struct{ Data struct{ ID string } }
	if json.Unmarshal(body, &made) != nil || made.Data.ID == "" {
		s.t.Fatalf("new chat: %d %s", code, body)
	}
	code, body = s.request("POST", "/api/session/"+made.Data.ID+"/prompt", map[string]any{"text": text})
	if code/100 != 2 {
		s.t.Fatalf("prompt: %d %s", code, body)
	}
	return made.Data.ID
}

// An agent in an ordinary chat calls a tool, and this server answers it. The chat and the data of the answer.
func (s *stand) call(what, name, action string, parameters map[string]any) (string, map[string]any) {
	s.t.Helper()
	s.mu.Lock()
	s.replies = nil
	s.mu.Unlock()
	raw, _ := json.Marshal(map[string]any{"name": name, "input": map[string]any{"action": action, "parameters": parameters}})
	chat := s.prompt("Lab tool " + hex.EncodeToString(raw))
	s.until(what+": the end of the chat with "+action, 60*time.Second, func() bool {
		_, body := s.request("GET", "/api/session/"+chat+"/message", nil)
		return bytes.Contains(body, []byte("tool done"))
	})
	s.mu.Lock()
	reply := strings.Join(s.replies, "\n")
	s.mu.Unlock()
	text := reply
	for n := 0; n < 3 && strings.HasPrefix(text, `"`); n++ {
		_ = json.Unmarshal([]byte(text), &text)
	}
	var answer struct {
		Ok     bool
		Action string
		Data   map[string]any
	}
	if json.Unmarshal([]byte(text), &answer) != nil || !answer.Ok || answer.Action != action {
		s.t.Fatalf("%s: %s answered %s", what, action, reply)
	}
	s.t.Logf("%s: %s answered %.160s", what, action, text)
	return chat, answer.Data
}

func (s *stand) calls(what string) {
	s.t.Helper()
	s.call(what, "openchamber", "projects.list", nil)
}

func (s *stand) get(path string) map[string]any {
	s.t.Helper()
	code, body := s.request("GET", path, nil)
	var out map[string]any
	if code != 200 || json.Unmarshal(body, &out) != nil {
		s.t.Fatalf("GET %s: %d %s", path, code, body)
	}
	return out
}

// What an agent starts is there for the person too.
func (s *stand) shared() {
	s.t.Helper()
	what := "what an agent starts"
	chat, run := s.call(what, "openchamber_workflow", "workflow.run", map[string]any{"script": "export const meta = { name: 'lab', description: 'One sentence', phases: ['Work'] }\nreturn step('add', () => 1 + 1)"})
	id, _ := run["runId"].(string)
	rows, _ := json.Marshal(s.get("/api/openchamber/workflows?sessionId=" + chat))
	if id == "" || !bytes.Contains(rows, []byte(id)) || !bytes.Contains(rows, []byte("awaiting-approval")) {
		s.t.Fatalf("the person cannot see the proposed run %q: %s", id, rows)
	}
	at := "/api/openchamber/workflows/" + id
	s.get(at)
	if code, body := s.request("POST", at+"/approve", map[string]any{}); code/100 != 2 {
		s.t.Fatalf("approve: %d %s", code, body)
	}
	s.until("the end of the approved run", 60*time.Second, func() bool {
		now, _ := json.Marshal(s.get("/api/openchamber/workflows?sessionId=" + chat))
		return bytes.Contains(now, []byte(`"completed"`))
	})
	s.until("the report of the run in the chat", 30*time.Second, func() bool {
		_, body := s.request("GET", "/api/session/"+chat+"/message", nil)
		return bytes.Contains(body, []byte("noted"))
	})
	s.call(what, "openchamber_schedule", "schedule.create", map[string]any{"name": "Lab task", "prompt": "Look", "daily": "18:00", "model": "fixture/local"})
	tasks, _ := json.Marshal(s.get("/api/projects/lab/scheduled-tasks"))
	if !bytes.Contains(tasks, []byte("Lab task")) {
		s.t.Fatalf("the person cannot see the task: %s", tasks)
	}

	s.call(what, "openchamber", "squad.create", map[string]any{"title": "Lab squad", "approvedModels": []string{"fixture/local"},
		"squad": map[string]any{"goal": "Look", "tasks": []any{map[string]any{"key": "a", "title": "A", "outcome": "Seen", "authority": "All of it"}}}})
	s.call(what, "openchamber_render", "render.page", map[string]any{"title": "Lab page", "html": "<p>Lab</p>", "answerLater": true})
}

// A chat whose turn waits for the model.
func (s *stand) ask() string {
	s.t.Helper()
	s.arm()
	chat := s.prompt("Lab question")
	asked, _ := s.gate()
	select {
	case <-asked:
	case <-time.After(30 * time.Second):
		_, body := s.request("GET", "/api/session/"+chat+"/message", nil)
		s.t.Fatalf("the model was not asked: %s", body)
	}
	// The model said it, and OpenCode may still be reading.
	s.until("the first part in the chat", 30*time.Second, func() bool {
		_, body := s.request("GET", "/api/session/"+chat+"/message", nil)
		return bytes.Contains(body, []byte("first part"))
	})
	return chat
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

func TestInstalledOpenCode(t *testing.T) {
	if os.Getenv("OPENCODE") == "" {
		t.Skip("no installed OpenCode here")
	}
	lives(t, os.Getenv("OPENCODE"))
}

// The package brings this one and runs it with Node. It loses its command line.
func TestBundledOpenCode(t *testing.T) { lives(t, "") }

func lives(t *testing.T, binary string) {
	root, err := os.MkdirTemp(os.Getenv("TMPDIR"), "opencode-real-")
	if err != nil {
		t.Fatal(err)
	}
	// Processes report real paths.
	if root, err = filepath.EvalSymlinks(root); err != nil {
		t.Fatal(err)
	}
	s := &stand{t: t, root: root, home: root + "/home"}
	service := personal()
	s.arm()
	model := httptest.NewServer(http.HandlerFunc(s.provider))
	t.Cleanup(func() {
		model.CloseClientConnections()
		for range 3 {
			for _, pid := range s.processes(func(process) bool { return true }) {
				_ = syscall.Kill(pid, syscall.SIGKILL)
			}
			time.Sleep(200 * time.Millisecond)
		}
		if now := personal(); now != service {
			t.Errorf("the service of the person changed: %q, it was %q", now, service)
		}
		if !t.Failed() {
			_ = os.RemoveAll(root)
		}
	})
	platform := "@openchamber/web-" + runtime.GOOS + "-" + strings.Replace(runtime.GOARCH, "amd64", "x64", 1)
	installed := root + "/npm/lib/node_modules/@openchamber/web"
	if err = os.MkdirAll(filepath.Dir(installed), 0o700); err != nil {
		t.Fatal(err)
	}
	if out, e := exec.Command("cp", "-a", os.Getenv("PACKAGE"), installed).CombinedOutput(); e != nil {
		t.Fatalf("%s", out)
	}
	native := installed + "/node_modules/" + platform
	for _, name := range []string{"server", "npm-owner", "oc-workflow-vm"} {
		if os.Getenv("LIBEXEC") == "" {
			break
		}
		_ = os.Remove(native + "/libexec/" + name)
		if out, e := exec.Command("cp", os.Getenv("LIBEXEC")+"/"+name, native+"/libexec/"+name).CombinedOutput(); e != nil {
			t.Fatalf("%s", out)
		}
	}
	put(t, root+"/npm/bin/.keep", "", 0o600)
	if err = os.Symlink("../lib/node_modules/@openchamber/web/bin/openchamber.exe", root+"/npm/bin/openchamber"); err != nil {
		t.Fatal(err)
	}
	// npm brings the next version: the same files under another number.
	number := regexp.MustCompile(`("version": *"|"` + platform + `": *")2\.[0-9.]*"`)
	for _, file := range []string{installed + "/package.json", native + "/package.json"} {
		old, e := os.ReadFile(file)
		if e != nil {
			t.Fatal(e)
		}
		put(t, file+".next", number.ReplaceAllString(string(old), `${1}2.99.0"`), 0o644)
	}
	put(t, root+"/tools/npm", `#!/bin/sh
case "$*" in
*install*) for f in '`+installed+`/package.json' '`+native+`/package.json'; do cp "$f.next" "$f"; done ;;
--version) echo 11.0.0 ;;
prefix*) echo '`+root+`/npm' ;;
root*) echo '`+root+`/npm/lib/node_modules' ;;
list*) echo '`+root+`/npm/lib'; echo '└── @openchamber/web@2.99.0' ;;
view*) echo 2.99.0 ;;
esac
`, 0o755)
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
	put(t, s.home+"/.config/openchamber/settings.json", `{"agentWorkflowToolEnabled":true,"projects":[{"id":"lab","path":"`+root+`/project"}]}`, 0o600)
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
		// Played with a password and a port of the person. Their own variable has the other of the two names, so
		// only OpenCode and its commands have OPENCODE_PASSWORD.
		probe, e := net.Listen("tcp", "127.0.0.1:0")
		if e != nil {
			t.Fatal(e)
		}
		asked := probe.Addr().(*net.TCPAddr).Port
		_ = probe.Close()
		s.env = append(s.env, "OPENCODE_BINARY="+binary, "OPENCODE_SERVER_PASSWORD=chosen", "OPENCODE_PORT="+strconv.Itoa(asked))
	}
	if runtime.GOOS == "darwin" && binary == "" {
		// A login shell finds programs of the person outside HOME. The package has a Node of its own here.
		s.env = append(s.env, "OPENCODE_BINARY="+native+"/libexec/opencode-server/serve.mjs")
	}
	port := strconv.Itoa(s.port)
	server := s.servers

	serve := func() { s.run("serve", "--port", port) }
	serve()
	s.ready("first start")
	before := s.one("first start")
	for _, p := range table() {
		if p.pid == before && binary != "" && p.variable("OPENCODE_PASSWORD") != "chosen" {
			t.Fatal("OpenCode did not get the password of the person")
		}
		if p.pid != before || binary != "" {
			continue
		}
		t.Logf("the bundled OpenCode is %s %q", p.exe, p.args)
		if len(p.args) != 1 && runtime.GOOS == "linux" {
			t.Fatal("it kept its command line, so this proves nothing")
		}
	}
	s.calls("first start")
	s.shared()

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
	s.ready("after the crash")
	if now := s.one("after the crash"); now != before {
		t.Fatalf("after the crash OpenCode is %d, it was %d", now, before)
	}
	s.finish("after the crash", chat, 30*time.Second)
	s.calls("after the crash")

	// What starts the next server dies too, as when the memory runs out.
	chat = s.ask()
	for _, pid := range append(s.programs("npm-owner"), server()...) {
		_ = syscall.Kill(pid, syscall.SIGKILL)
	}
	s.until("no server", 10*time.Second, func() bool {
		// A dead process may still be giving its port back.
		free, e := net.Listen("tcp", "127.0.0.1:"+port)
		if e == nil {
			_ = free.Close()
		}
		return e == nil && len(server()) == 0
	})
	serve()
	s.ready("started again")
	if now := s.one("started again"); now != before {
		t.Fatalf("started again OpenCode is %d, it was %d", now, before)
	}
	s.finish("started again", chat, 30*time.Second)
	s.calls("started again")

	for _, name := range []string{"restart", "update"} {
		chat = s.ask()
		s.run(name)
		s.ready(name)
		s.one(name)
		// As before: the turn ends where it was and the chat says so. The next one works.
		s.until(name+": the interrupted turn in the chat", 30*time.Second, func() bool {
			_, body := s.request("GET", "/api/session/"+chat+"/message", nil)
			return bytes.Contains(body, []byte("first part")) && bytes.Contains(body, []byte("Step interrupted"))
		})
		s.finish(name, s.ask(), 30*time.Second)
		s.one(name + ", later")
	}

	s.run("stop", "--port", port)
	s.until("nothing after stop", 10*time.Second, func() bool { return len(server()) == 0 && len(s.opencodes()) == 0 })
}
