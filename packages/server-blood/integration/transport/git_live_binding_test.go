package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"
)

func TestGitLiveBinding(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const home, profile, root = "/home/test/user", "/home/test/data", "/home/test/project"
	const global = "[user]\n\tname = Fixture\n"
	for _, path := range []string{home + "/.ssh", profile, root} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(home+"/.gitconfig", []byte(global), 0600); err != nil {
		t.Fatal(err)
	}
	run := func(name string, args ...string) string {
		t.Helper()
		cmd := exec.Command(name, args...)
		cmd.Dir = root
		cmd.Env = []string{"HOME=" + home, "PATH=/usr/bin:/bin"}
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("%s: %v: %s", name, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	run("git", "init", "-q", "-b", "main")
	run("git", "remote", "add", "origin", "git@forge.invalid:team/original.git")
	run("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", home+"/.ssh/id_ed25519")
	token := strings.Repeat("x", 40)
	start := func() func() {
		return startNative(t, root, profile, token, "HOME="+home, "OPENCHAMBER_DATA_DIR="+profile,
			"OPENCHAMBER_LOCAL_PERSISTENT=1", "OPENCHAMBER_LOCAL_GIT_WRITES=1")
	}
	stop := start()
	client := http.Client{Timeout: 5 * time.Second}
	call := func(path string, body syncMap, want int) map[string]any {
		t.Helper()
		method := "GET"
		var payload io.Reader
		if body != nil {
			method, payload = "POST", bytes.NewReader(syncJSON(body))
		}
		if body == nil || strings.HasPrefix(path, "git/") {
			path += "?directory=" + url.QueryEscape(root)
		}
		req, err := http.NewRequest(method, nativeBase+"/api/"+path, payload)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		if strings.HasPrefix(path, "git/") {
			req.Header.Set("X-OpenCode-Directory", root)
		} else {
			req.Header.Set("X-OpenCode-Directory", url.QueryEscape(root))
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		var reply map[string]any
		if err != nil || res.StatusCode != want || json.Unmarshal(raw, &reply) != nil {
			t.Fatalf("%s: %d %s", path, res.StatusCode, raw)
		}
		return reply
	}
	const ssh = "git/managed-ssh-credentials"
	const binding = "source-control/binding"
	const context = "source-control/repository-context"
	repo := call(context, nil, 200)
	endpoint := repo["remotes"].([]any)[0].(map[string]any)["fetch"].(map[string]any)
	key := call(ssh, syncMap{"operation": "discover"}, 200)["candidates"].([]any)[0].(map[string]any)
	imported := call(ssh, syncMap{"operation": "import", "candidateId": key["candidateId"],
		"expectedFingerprint": key["fingerprint"], "confirmed": true}, 200)
	write := syncMap{"directory": root, "expectedRepositoryId": repo["repositoryId"], "expectedRevision": 0,
		"expectedConfigRevision": repo["configRevision"], "remote": "origin", "transport": "ssh",
		"expectedFetchFingerprint": endpoint["fingerprint"], "expectedPushFingerprint": endpoint["fingerprint"],
		"sshCredentialId": imported["selectedCredential"].(map[string]any)["credentialId"]}
	call(binding+"/transport", write, 200)
	if !strings.HasSuffix(run("git", "config", "--local", "core.sshCommand"), " git-credential-openchamber '"+profile+"' ssh") {
		t.Fatal("terminal SSH command does not resolve the current profile")
	}
	terminal := func(path string, bound bool) {
		t.Helper()
		// A refused network connection alone says nothing about key selection.
		// Watch only this Git call, since inventory also verifies key material.
		fd, err := syscall.InotifyInit1(syscall.IN_NONBLOCK | syscall.IN_CLOEXEC)
		if err != nil {
			t.Fatal(err)
		}
		defer syscall.Close(fd)
		if _, err := syscall.InotifyAddWatch(fd, profile+"/git-ssh-private-keys", syscall.IN_OPEN); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command("git", "ls-remote", "origin")
		cmd.Dir = root
		cmd.Env = []string{"HOME=" + home, "PATH=/usr/bin:/bin", "GIT_TRACE=1", "LD_LIBRARY_PATH=/native/lib:/kit"}
		out, err := cmd.CombinedOutput()
		if err == nil || !bytes.Contains(out, []byte(path)) || bytes.Contains(out, []byte("/git-ssh-private-keys/")) ||
			!bytes.Contains(out, []byte("OpenChamber: managed SSH unavailable")) {
			t.Fatalf("unexpected terminal SSH result: %s", out)
		}
		buf := make([]byte, 4096)
		n, err := syscall.Read(fd, buf)
		if err != nil && err != syscall.EAGAIN {
			t.Fatal(err)
		}
		if opened := n > 0 && bytes.Contains(buf[:n], []byte(".key")); opened != bound {
			t.Fatalf("terminal access to the bound key for %s: %v, want %v", path, opened, bound)
		}
	}
	terminal("team/original.git", true)
	run("git", "remote", "set-url", "origin", "git@forge.invalid:team/moved.git")
	terminal("team/moved.git", false)
	reset := syncMap{"directory": root, "expectedRepositoryId": repo["repositoryId"], "expectedRevision": 1,
		"expectedConfigRevision": repo["configRevision"], "confirmed": true}
	if call(binding+"/reset", reset, 409)["code"] != "SOURCE_CONTROL_BINDING_STALE" {
		t.Fatal("reset accepted the previous remote revision")
	}
	write["expectedRevision"] = 1
	if call(binding+"/transport", write, 409)["code"] != "SOURCE_CONTROL_BINDING_STALE" {
		t.Fatal("old config revision was not rejected")
	}
	check := func() {
		t.Helper()
		fresh := call(context, nil, 200)
		view := call(binding, nil, 200)
		terminal("team/moved.git", false)
		if fresh["repositoryId"] != repo["repositoryId"] || fresh["configRevision"] == repo["configRevision"] ||
			view["revision"] != float64(1) || view["binding"].(map[string]any)["state"] != "needs-attention" {
			t.Fatal("remote change reused the old binding")
		}
		plan := syncMap{"operation": "fetch", "directory": root, "repositoryId": fresh["repositoryId"],
			"configRevision": fresh["configRevision"], "bindingRevision": 1, "transportMode": "system",
			"remote": syncMap{"name": "origin", "endpoint": fresh["remotes"].([]any)[0].(map[string]any)["fetch"]}, "fetchScope": "remote"}
		if call("git/network-operations", plan, 403)["code"] != "RUNTIME_UNSUPPORTED" {
			t.Fatal("local binding authorized a transfer")
		}
	}
	check()
	stop()
	start()
	terminal("team/moved.git", false)
	check()
	if raw, err := os.ReadFile(home + "/.gitconfig"); err != nil || string(raw) != global {
		t.Fatal("global Git configuration changed")
	}
	run("git", "config", "include.path", home+"/.gitconfig")
	call(context, nil, 503)
}
