package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

func TestGitEncryptedKey(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const root, profile = "/tmp/opencode/oc-project-key", "/tmp/opencode/oc-profile-key"
	const phrase = `synthetic $ with "quotes" \ and spaces`
	for _, path := range []string{root, profile, profile + "/.ssh"} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	key := profile + "/.ssh/id_ed25519"
	generate := exec.Command("ssh-keygen", "-q", "-t", "ed25519", "-f", key)
	generate.Stdin = strings.NewReader(phrase + "\n" + phrase + "\n")
	generate.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := generate.Run(); err != nil {
		t.Fatal(err)
	}
	const remote = "/tmp/encrypted.git"
	const endpoint = "ssh://git@127.0.0.1:48301" + remote
	sshLog := startGitSSHFixture(t, key)
	runGit := func(t *testing.T, dir string, args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-c", "user.name=Test", "-c", "user.email=t@example.invalid"}, args...)...)
		cmd.Dir = dir
		cmd.Env = []string{"PATH=/usr/bin:/bin", "HOME=" + profile, "LD_LIBRARY_PATH=/native/lib:/kit", "GIT_TERMINAL_PROMPT=0"}
		out, err := cmd.CombinedOutput()
		if bytes.Contains(out, []byte("synthetic")) {
			t.Fatal("SSH credential exposed")
		}
		if err != nil {
			t.Fatalf("git %s: %v: %s", args[0], err, out)
		}
		return strings.TrimSpace(string(out))
	}
	git := func(dir string, args ...string) string {
		t.Helper()
		return runGit(t, dir, args...)
	}
	git(root, "init", "-b", "main")
	git(root, "remote", "add", "origin", endpoint)
	git(root, "init", "--bare", "-b", "main", remote)
	git(root, "commit", "--allow-empty", "-m", "first")
	first := git(root, "rev-parse", "HEAD")
	var mu sync.Mutex
	var saved map[string]any
	reject := true
	store := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if r.Header.Get("Authorization") != "Basic Zml4dHVyZQ==" {
			t.Error("unsigned request")
			w.WriteHeader(403)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		var data any
		switch {
		case r.URL.Path == "/api/credential" && r.Method == "POST":
			if json.NewDecoder(r.Body).Decode(&saved) != nil || saved["integrationID"] != "openchamber-git-ssh" ||
				saved["activate"] != false || saved["value"].(map[string]any)["key"] != phrase {
				t.Error("invalid credential creation")
				w.WriteHeader(400)
				return
			}
			saved["active"] = false
			if reject {
				w.WriteHeader(503)
				return
			}
			data = saved
		case r.URL.Path == "/api/credential" && r.Method == "GET":
			data = []any{saved}
		case saved != nil && r.Method == "DELETE" && r.URL.Path == "/api/credential/"+saved["id"].(string):
			saved = nil
			data = true
		default:
			w.WriteHeader(404)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"data": data})
	}))
	defer store.Close()
	token := strings.Repeat("x", 40)
	start := func() func() {
		return startNative(t, root, profile, token, "HOME="+profile, "XDG_CONFIG_HOME="+profile, "OPENCHAMBER_DATA_DIR="+profile,
			"GIT_CONFIG_NOSYSTEM=1", "OPENCHAMBER_LOCAL_GIT_WRITES=1", "OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS=1", "PATH=",
			"OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE=1", "OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION=Basic Zml4dHVyZQ==",
			"OPENCHAMBER_LOCAL_OPENCODE_PORT="+strings.TrimPrefix(store.URL, "http://127.0.0.1:"))
	}
	stop := start()
	api := func(path string, body map[string]any, status int) map[string]any {
		t.Helper()
		method, directory := "POST", root
		if body == nil {
			method = "GET"
		}
		if strings.HasPrefix(path, "source-control/") {
			directory = url.QueryEscape(root)
		}
		if body == nil || strings.HasPrefix(path, "git/") {
			path += "?directory=" + url.QueryEscape(root)
		}
		var payload io.Reader
		if body != nil {
			payload = bytes.NewReader(syncJSON(body))
		}
		req, err := http.NewRequest(method, nativeBase+"/api/"+path, payload)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("x-opencode-directory", directory)
		req.Header.Set("Content-Type", "application/json")
		client := http.Client{Timeout: 8 * time.Second}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		var result map[string]any
		if err != nil || bytes.Contains(raw, []byte("synthetic")) || json.Unmarshal(raw, &result) != nil || res.StatusCode != status {
			t.Fatalf("unexpected %s %v response %d, code %v", path, body["operation"], res.StatusCode, result["code"])
		}
		return result
	}
	call := func(body map[string]any, status int) map[string]any {
		return api("git/managed-ssh-credentials", body, status)
	}
	discovery := call(map[string]any{"operation": "discover", "passphrase": phrase}, 200)
	candidate := discovery["candidates"].([]any)[0].(map[string]any)
	if candidate["candidateId"] == nil || candidate["fingerprint"] == nil {
		t.Fatal("encrypted key unavailable despite correct passphrase")
	}
	body := map[string]any{"operation": "import", "candidateId": candidate["candidateId"], "expectedFingerprint": candidate["fingerprint"], "confirmed": true, "passphrase": phrase}
	call(body, 500)
	mu.Lock()
	rolledBack := saved == nil
	reject = false
	mu.Unlock()
	files, err := os.ReadDir(profile + "/git-ssh-private-keys")
	if err != nil || len(files) != 0 || !rolledBack {
		t.Fatal("failed import retained key or credential")
	}
	lock := profile + "/git-ssh-credentials.json.lock"
	if err := os.WriteFile(lock, nil, 0600); err != nil {
		t.Fatal(err)
	}
	call(body, 500)
	mu.Lock()
	rolledBack = saved == nil
	mu.Unlock()
	files, err = os.ReadDir(profile + "/git-ssh-private-keys")
	if err != nil || len(files) != 0 || !rolledBack {
		t.Fatal("inventory contention retained key or credential")
	}
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	imported := call(body, 200)
	if imported["status"] != "imported" {
		t.Fatal("import failed")
	}
	repo := api("source-control/repository-context", nil, 200)
	point := repo["remotes"].([]any)[0].(map[string]any)["fetch"].(map[string]any)
	api("source-control/binding/transport", syncMap{"directory": root, "expectedRepositoryId": repo["repositoryId"],
		"expectedConfigRevision": repo["configRevision"], "expectedRevision": 0, "remote": "origin", "transport": "ssh",
		"expectedFetchFingerprint": point["fingerprint"], "expectedPushFingerprint": point["fingerprint"],
		"sshCredentialId": imported["selectedCredential"].(map[string]any)["credentialId"]}, 200)
	stop()
	if _, err := os.Lstat(profile + "/git-ssh.sock"); !os.IsNotExist(err) {
		t.Fatal("SSH socket survived stop")
	}
	if err := os.Remove(key); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{profile + "/git-ssh-credentials.json", root + "/.git/config"} {
		if raw, err := os.ReadFile(file); err != nil || bytes.Contains(raw, []byte("synthetic")) {
			t.Fatal("missing or unsafe metadata")
		}
	}
	defer start()()
	if st, err := os.Lstat(profile + "/git-ssh.sock"); err != nil || st.Mode()&os.ModeSocket == 0 || st.Mode().Perm() != 0600 {
		t.Fatal("missing or non-private terminal socket")
	}
	inventory := func() any {
		result := call(map[string]any{"operation": "inventory"}, 200)
		return result["credentials"].([]any)[0].(map[string]any)["capability"].(map[string]any)["status"]
	}
	if inventory() != "ready" {
		t.Fatal("encrypted key failed after restart")
	}
	git(root, "push", "origin", "main", "main:topic")
	if git(remote, "rev-parse", "main") != first {
		t.Fatal("terminal did not publish the commit")
	}
	revision := 1
	run := func(action, want string) {
		t.Helper()
		plan := syncMap{"operation": action, "directory": root, "repositoryId": repo["repositoryId"],
			"configRevision": repo["configRevision"], "bindingRevision": revision, "transportMode": "managed",
			"remote": syncMap{"name": "origin", "endpoint": point}}
		switch action {
		case "checkout-hydration":
			delete(plan, "transportMode")
		case "fetch-ref":
			plan["operation"], plan["fetchScope"] = "fetch", "ref"
			plan["sourceRef"], plan["destinationRef"] = "refs/heads/main", "refs/remotes/origin/main"
		case "fetch":
			plan["fetchScope"] = "remote"
		case "delete-remote-branch":
			plan["destinationRef"] = "refs/heads/topic"
		default:
			plan["sourceRef"], plan["destinationRef"] = "refs/heads/main", "refs/heads/main"
		}
		id := api("git/network-operations", plan, 201)["operationId"].(string)
		result := api("git/network-operations/"+id+"/execute", syncMap{}, 200)
		if result["state"] != want {
			log, _ := os.ReadFile(sshLog)
			t.Fatalf("%s: %v, error %v, accepted keys %d, connections %d", action, result["state"], result["error"],
				bytes.Count(log, []byte("Accepted publickey")), bytes.Count(log, []byte("Connection from ")))
		}
		if action == "checkout-hydration" && want == "succeeded" {
			checkCheckoutAudit(t, profile, id, want, point["fingerprint"].(string))
		}
	}
	git(root, "update-ref", "-d", "refs/remotes/origin/main")
	run("fetch-ref", "succeeded")
	if git(root, "rev-parse", "origin/main") != first {
		t.Fatal("single-ref SSH download did not install the advertised tip")
	}
	git(root, "update-ref", "-d", "refs/remotes/origin/topic")
	run("fetch", "succeeded")
	if git(root, "rev-parse", "origin/topic") != first {
		t.Fatal("missing SSH tracking ref")
	}
	git(root, "commit", "--allow-empty", "-m", "next")
	second := git(root, "rev-parse", "HEAD")
	run("push", "succeeded")
	if git(remote, "rev-parse", "main") != second {
		t.Fatal("app did not publish the commit")
	}
	run("delete-remote-branch", "succeeded")
	if git(remote, "branch", "--list", "topic") != "" {
		t.Fatal("topic was not removed")
	}
	git(root, "reset", "--hard", first)
	run("pull", "succeeded")
	if git(root, "rev-parse", "HEAD") != second {
		t.Fatal("app pull did not integrate")
	}
	t.Run("managed-clone", func(t *testing.T) {
		checkSSHClone(t, root, profile, token, endpoint, imported["selectedCredential"].(map[string]any)["credentialId"].(string), second,
			func(dir string, args ...string) string { return runGit(t, dir, args...) })
	})
	if err := os.WriteFile(root+"/.gitmodules", []byte("[submodule \"child\"]\npath = child\nurl = "+endpoint+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	git(root, "add", ".gitmodules")
	git(root, "update-index", "--add", "--cacheinfo", "160000,"+first+",child")
	git(root, "commit", "-m", "older module")
	if err := os.MkdirAll(root+"/child", 0700); err != nil {
		t.Fatal(err)
	}
	connections := func() int {
		log, err := os.ReadFile(sshLog)
		if err != nil {
			t.Fatal(err)
		}
		return bytes.Count(log, []byte("Connection from "))
	}
	before := connections()
	run("checkout-hydration", "failed")
	if connections() != before {
		t.Fatal("parent key contacted SSH without a submodule grant")
	}
	api("source-control/binding/auxiliary", syncMap{"directory": root, "expectedRepositoryId": repo["repositoryId"],
		"expectedConfigRevision": repo["configRevision"], "expectedRevision": revision, "parentRemote": "origin", "transport": "ssh",
		"expectedParentFingerprint": point["fingerprint"], "expectedEndpointFingerprint": point["fingerprint"],
		"kind": "submodule", "operation": "configure", "path": "child", "sshCredentialId": imported["selectedCredential"].(map[string]any)["credentialId"]}, 200)
	revision++
	if err := os.WriteFile(root+"/.gitmodules", []byte("[submodule \"child\"]\npath = child\nurl = "+endpoint+"-changed\n"), 0600); err != nil {
		t.Fatal(err)
	}
	git(root, "commit", "-am", "change the approved endpoint")
	run("checkout-hydration", "failed")
	if connections() != before {
		t.Fatal("changed endpoint borrowed the old SSH grant")
	}
	git(root, "revert", "--no-edit", "HEAD")
	run("checkout-hydration", "succeeded")
	if connections() <= before || git(root+"/child", "rev-parse", "HEAD") != first {
		t.Fatal("SSH hydration did not install the pinned commit")
	}
	mu.Lock()
	saved["value"] = map[string]any{"type": "key", "key": "wrong"}
	mu.Unlock()
	if inventory() != "unavailable" {
		t.Fatal("incorrect saved phrase accepted")
	}
	mu.Lock()
	saved = nil
	mu.Unlock()
	cmd := exec.Command("git", "-C", root, "ls-remote", "origin")
	cmd.Env = []string{"PATH=/usr/bin:/bin", "HOME=" + profile, "LD_LIBRARY_PATH=/native/lib:/kit"}
	if out, err := cmd.CombinedOutput(); err == nil || !bytes.Contains(out, []byte("managed SSH unavailable")) || bytes.Contains(out, []byte("synthetic")) {
		t.Fatal("terminal did not reject revoked SSH credential cleanly")
	}
	run("fetch", "failed")
}

// check.sh supplies a disposable passwd file, network namespace and /home/test.
func startGitSSHFixture(t *testing.T, key string) string {
	t.Helper()
	passwd, err := os.ReadFile("/etc/passwd")
	if err != nil || !bytes.HasPrefix(passwd, []byte("test:x:")) || bytes.Count(passwd, []byte("\n")) != 1 {
		t.Fatal("expected isolated transport namespace")
	}
	write := func(path string, data []byte) {
		t.Helper()
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("/etc/passwd", append(bytes.Clone(passwd), []byte(fmt.Sprintf("git:x:%d:%d::/home/test:/bin/sh\n", os.Getuid(), os.Getgid()))...))
	t.Cleanup(func() { write("/etc/passwd", passwd) })
	dir := t.TempDir()
	if err := exec.Command("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", dir+"/host").Run(); err != nil {
		t.Fatal(err)
	}
	pub, err := os.ReadFile(dir + "/host.pub")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll("/home/test/.ssh", 0700); err != nil {
		t.Fatal(err)
	}
	write("/home/test/.ssh/known_hosts", append([]byte("[127.0.0.1]:48301 "), pub...))
	write(dir+"/sshd_config", []byte("ListenAddress 127.0.0.1\nPort 48301\nHostKey "+dir+"/host\nAuthorizedKeysFile "+key+".pub\nPidFile "+dir+"/pid\nPasswordAuthentication no\nStrictModes no\nUsePAM no\nDisableForwarding yes\n"))
	cmd := exec.Command("/usr/sbin/sshd", "-D", "-E", dir+"/log", "-o", "LogLevel=VERBOSE", "-f", dir+"/sshd_config")
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { cmd.Process.Kill(); cmd.Wait() })
	return dir + "/log"
}
