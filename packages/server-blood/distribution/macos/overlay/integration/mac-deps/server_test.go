package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"syscall"
	"testing"
	"time"
)

type localServer struct {
	cmd           *exec.Cmd
	origin, token string
}

func launch(t *testing.T, launcher, project string, env []string, token string) localServer {
	cmd := exec.CommandContext(t.Context(), launcher, "--port", "0")
	cmd.Env = append(env, "OPENCHAMBER_LOCAL_TOKEN="+token)
	cmd.Dir = project
	stderr := get(cmd.StderrPipe())
	check(cmd.Start())
	t.Cleanup(func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	})
	origin := make(chan string, 1)
	go func() {
		defer close(origin)
		scan := bufio.NewScanner(stderr)
		listening := regexp.MustCompile(`Listening on (http://127\.0\.0\.1:\d+)$`)
		for scan.Scan() {
			if m := listening.FindStringSubmatch(scan.Text()); m != nil {
				origin <- m[1]
				break
			}
		}
		io.Copy(io.Discard, stderr)
	}()
	select {
	case url := <-origin:
		need(url != "", "server exited before listening")
		return localServer{cmd, url, token}
	case <-time.After(time.Minute):
		panic("server did not start")
	}
}
func (s localServer) stop(sig syscall.Signal) {
	check(s.cmd.Process.Signal(sig))
	done := make(chan error, 1)
	go func() { done <- s.cmd.Wait() }()
	select {
	case err := <-done:
		if err != nil {
			need(s.cmd.ProcessState.Sys().(syscall.WaitStatus).Signal() == sig, "unexpected server exit")
		}
	case <-time.After(30 * time.Second):
		s.cmd.Process.Kill()
		<-done
		panic("server did not stop")
	}
}
func (s localServer) request(path string, auth bool, body []byte) (*http.Response, error) {
	method := "GET"
	if body != nil {
		method = "POST"
	}
	req := get(http.NewRequest(method, s.origin+path, bytes.NewReader(body)))
	if auth {
		req.Header.Set("Authorization", "Bearer "+s.token)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if path == "/" {
		req.Header.Set("Accept", "text/html")
	}
	client := http.Client{Timeout: 20 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return client.Do(req)
}
func (s localServer) response(path string, status int, auth bool, body []byte) []byte {
	reply := get(s.request(path, auth, body))
	defer reply.Body.Close()
	need(reply.StatusCode == status, fmt.Sprintf("%s returned %d, expected %d", path, reply.StatusCode, status))
	return get(io.ReadAll(reply.Body))
}
func localToken() string { var data [32]byte; rand.Read(data[:]); return fmt.Sprintf("%x", data) }
func TestServer(t *testing.T) {
	image := os.Getenv("OC_MAC_IMAGE")
	if image == "" {
		t.Skip("requires disposable OFF image")
	}
	const root = "/private/tmp/opencode"
	base := get(os.MkdirTemp(root, "oc-test-"))
	t.Cleanup(func() { os.RemoveAll(base) })
	profile := get(os.MkdirTemp(root, "oc-profile-"))
	t.Cleanup(func() { os.RemoveAll(profile) })
	project := base + "/root"
	check(os.Mkdir(project, 0700))
	check(os.Mkdir(base+"/home", 0700))
	check(os.CopyFS(base+"/dist", os.DirFS(image+"/dist")))
	key := localToken()
	id := fmt.Sprintf("%s-%s-4%s-a%s-%s", key[:8], key[8:12], key[13:16], key[17:20], key[20:32])
	env := []string{"PATH=/usr/bin:/bin", "HOME=" + base + "/home", "OPENCHAMBER_LOCAL_DIRECTORY=" + project, "OPENCHAMBER_LOCAL_PROFILE=" + profile, "OPENCHAMBER_LOCAL_DIST=" + base + "/dist", "OPENCHAMBER_LOCAL_SERVER_ID=" + id}
	token := localToken()
	start := func() localServer { return launch(t, image+"/bin/openchamber-server", project, env, token) }
	s := start()
	health := decode[map[string]any](s.response("/health", 200, false, nil))
	need(health["runtime"] == "blood" && health["status"] == "ok", "health")
	s.response("/api/config/settings", 401, false, nil)
	need(json.Valid(s.response("/api/config/settings", 200, true, nil)), "settings")
	need(bytes.Contains(bytes.ToLower(s.response("/", 200, true, nil)), []byte("<!doctype html")), "application shell")
	// A local Git fixture with no user config, hooks or remote transport.
	git := func(args ...string) {
		cmd := exec.Command("git", args...)
		cmd.Dir = project
		cmd.Env = []string{"HOME=" + base + "/home", "PATH=/usr/bin:/bin", "GIT_CONFIG_NOSYSTEM=1", "GIT_ALLOW_PROTOCOL=file"}
		check(cmd.Run())
	}
	git("init", "-b", "main", "source")
	put(project+"/source/note", []byte("local\n"), 0600)
	git("-C", "source", "add", "note")
	git("-C", "source", "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture")
	git("clone", "--bare", "source", "peer.git")
	check(os.Symlink(base, project+"/link"))
	clone := func(status int, dest string) {
		body := get(json.Marshal(metadata{"remoteUrl": project + "/peer.git", "destinationPath": project + "/" + dest, "unverifiedConfirmed": true}))
		s.response("/api/fs/clone?directory="+project, status, true, body)
	}
	clone(403, "link/outside")
	clone(200, "copy")
	note := project + "/copy/note"
	need(string(read(note)) == "local\n" && bytes.Contains(read(project+"/copy/.git/config"), []byte(project+"/peer.git")), "checkout or origin")
	check(os.WriteFile(note, []byte("keep"), 0600))
	clone(409, "copy")
	need(string(read(note)) == "keep" && !exists(base+"/outside"), "clone replaced destination")
	for _, entry := range get(os.ReadDir(project)) {
		need(!strings.HasPrefix(entry.Name(), ".oc-clone-"), "clone left stage")
	}
	res := get(s.request("/api/openchamber/events?heartbeat=15000", true, nil))
	need(res.StatusCode == 200, "event stream")
	scan := bufio.NewScanner(res.Body)
	for scan.Scan() && !strings.HasPrefix(scan.Text(), "data:") {
	}
	res.Body.Close()
	need(strings.Contains(scan.Text(), "openchamber:event-stream-ready"), "missing readiness")
	s.stop(syscall.SIGTERM)
	s = start()
	s.response("/health", 200, false, nil)
	s.stop(syscall.SIGTERM)
}
