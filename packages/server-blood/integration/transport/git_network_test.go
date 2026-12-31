package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"syscall"
	"testing"
	"time"
)

// Use stock Git as the other endpoint. Pack validation alone cannot prove
// which refs changed, whether the working file survived, or what a retry did.
func TestGitNetworkRefs(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const root, profile = "/tmp/opencode/oc-project-git", "/tmp/opencode/oc-profile-git"
	base := t.TempDir()
	origin := base + "/origin.git"
	for _, path := range []string{origin, root, profile} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	git := func(dir string, args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-c", "user.name=Test", "-c", "user.email=t@example.invalid"}, args...)...)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %s", args, out)
		}
		return strings.TrimSpace(string(out))
	}
	git(origin, "init", "--bare", "-b", "main")
	git(origin, "config", "http.receivepack", "true")
	peer := httptest.NewServer(&cgi.Handler{Path: "/usr/bin/git", Args: []string{"http-backend"},
		Env: []string{"GIT_PROJECT_ROOT=" + base, "GIT_HTTP_EXPORT_ALL=1"}})
	defer peer.Close()
	endpoint := peer.URL + "/origin.git"
	git(root, "init", "-b", "main")
	git(root, "remote", "add", "origin", endpoint)
	write := func(text string) {
		if err := os.WriteFile(root+"/note", []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("original")
	git(root, "add", "note")
	git(root, "commit", "-m", "original")
	first := git(root, "rev-parse", "HEAD")
	git(root, "push", origin, "main", "main:topic")
	write("updated")
	git(root, "commit", "-am", "updated")
	second := git(root, "rev-parse", "HEAD")
	token := strings.Repeat("x", 40)
	start := func() func() {
		return startNative(t, root, profile, token, "HOME="+profile, "XDG_CONFIG_HOME="+profile, "OPENCHAMBER_DATA_DIR="+profile,
			"GIT_CONFIG_NOSYSTEM=1", "OPENCHAMBER_LOCAL_GIT_WRITES=1", "OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS=1", "PATH=")
	}
	stop := start()
	digest := func(s string) string {
		value := sha256.Sum256([]byte(s))
		return base64.RawURLEncoding.EncodeToString(value[:])
	}
	dir := root + "/.git"
	var st syscall.Stat_t
	if err := syscall.Stat(dir, &st); err != nil {
		t.Fatal(err)
	}
	repo := "repo_" + digest(fmt.Sprintf("%s\x00%d\x00%d", dir, st.Dev, st.Ino))
	fp := digest(endpoint)
	rev := digest("repository-config-v2\x00" + repo + "\x00" + fmt.Sprintf(`[{"name":"origin","fetch":%q,"push":%q}]`, fp, fp))
	client := http.Client{Timeout: 5 * time.Second}
	request := func(method, path string, body syncMap, want int) syncMap {
		t.Helper()
		req, err := http.NewRequest(method, nativeBase+"/api/git/"+path+"?directory="+url.QueryEscape(root), bytes.NewReader(syncJSON(body)))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenCode-Directory", root)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var reply syncMap
		if err := json.NewDecoder(res.Body).Decode(&reply); err != nil || res.StatusCode != want {
			t.Fatalf("%s: %v %d %v", path, err, res.StatusCode, reply)
		}
		return reply
	}
	run := func(action, want string) {
		t.Helper()
		plan := syncMap{"operation": action, "directory": root, "repositoryId": repo, "configRevision": rev, "bindingRevision": 0,
			"remote": syncMap{"name": "origin", "endpoint": syncMap{"displayUrl": endpoint, "fingerprint": fp}}, "transportMode": "system"}
		switch action {
		case "fetch":
			plan["fetchScope"] = "remote"
		case "delete-remote-branch":
			plan["destinationRef"] = "refs/heads/topic"
		default:
			plan["sourceRef"], plan["destinationRef"] = "refs/heads/main", "refs/heads/main"
		}
		id, _ := request("POST", "network-operations", plan, 201)["operationId"].(string)
		if result := request("POST", "network-operations/"+id+"/execute", syncMap{}, 200); result["state"] != want {
			t.Fatalf("%s: %v", action, result)
		}
	}
	run("push", "succeeded")
	run("fetch", "succeeded")
	if git(origin, "rev-parse", "main") != second || git(root, "rev-parse", "origin/topic") != first {
		t.Fatal("wrong remote or tracking tip")
	}
	git(origin, "symbolic-ref", "HEAD", "refs/heads/topic")
	run("delete-remote-branch", "conflicted")
	if git(origin, "rev-parse", "topic") != first {
		t.Fatal("deleted the default branch")
	}
	git(origin, "symbolic-ref", "HEAD", "refs/heads/main")
	run("delete-remote-branch", "succeeded")
	if git(origin, "branch", "--list", "topic") != "" || git(root, "branch", "-r", "--list", "origin/topic") != "" {
		t.Fatal("deleted branch still present")
	}
	git(root, "reset", "--hard", first)
	write("unsaved")
	run("pull", "conflicted")
	if data, err := os.ReadFile(root + "/note"); err != nil || string(data) != "unsaved" || git(root, "rev-parse", "HEAD") != first {
		t.Fatal("pull overwrote local changes")
	}
	git(root, "restore", "note")
	run("pull", "succeeded")
	if git(root, "rev-parse", "HEAD") != second || git(root, "for-each-ref", "refs/openchamber/network") != "" {
		t.Fatal("pull missed the new tip or leaked a temporary ref")
	}
	// A checkout of the pulled tip must keep new files until archived.
	{
		made := request("POST", "worktrees", syncMap{"branchName": "task", "worktreeName": "task"}, 200)
		tree, _ := made["path"].(string)
		if tree == "" || git(tree, "rev-parse", "HEAD") != second {
			t.Fatal("worktree did not start at the pulled tip")
		}
		if err := os.WriteFile(tree+"/new", []byte("mine"), 0600); err != nil {
			t.Fatal(err)
		}
		request("DELETE", "worktrees/checked", syncMap{"directory": tree}, 500)
		if data, err := os.ReadFile(tree + "/new"); err != nil || string(data) != "mine" {
			t.Fatal("checked deletion lost a file")
		}
		request("POST", "worktrees/archives", syncMap{"directory": tree, "id": "archive_001", "sessionIds": []string{}}, 200)
		if _, err := os.Stat(tree); !os.IsNotExist(err) || git(root, "show", "refs/openchamber/archive/archive_001:new") != "mine" {
			t.Fatal("archive did not retain the untracked file before removal")
		}
	}
	remote := syncMap{"name": "origin", "endpoint": syncMap{"displayUrl": endpoint, "fingerprint": fp}}
	syncPlan := syncMap{"operation": "sync", "directory": root, "repositoryId": repo, "configRevision": rev, "bindingRevision": 0,
		"fetch": syncMap{"remote": remote, "sourceRef": "refs/heads/main", "destinationRef": "refs/remotes/origin/main", "transportMode": "system"},
		"pull":  syncMap{"destinationRef": "refs/heads/main"},
		"push":  syncMap{"remote": remote, "sourceRef": "refs/heads/main", "destinationRef": "refs/heads/main", "transportMode": "system"}}
	syncRepo := func(want, pull, push string) string {
		t.Helper()
		result := cloneExecute(t, token, syncPlan)
		steps, ok := result["stepResults"].([]any)
		if !ok || len(steps) != 3 || result["state"] != want || result["target"].(map[string]any)["operation"] != "sync" {
			t.Fatalf("wrong sync result: %v", result)
		}
		for i, status := range []string{"succeeded", pull, push} {
			step := steps[i].(map[string]any)
			if step["step"] != []string{"fetch", "pull", "push"}[i] || step["status"] != status {
				t.Fatalf("wrong sync phase: %v", result)
			}
		}
		return result["operationId"].(string)
	}
	git(root, "reset", "--hard", first)
	write("unsaved")
	syncRepo("conflicted", "conflicted", "skipped")
	if data, err := os.ReadFile(root + "/note"); err != nil || string(data) != "unsaved" {
		t.Fatal("sync replaced uncommitted changes")
	}
	git(root, "restore", "note")
	syncRepo("succeeded", "succeeded", "skipped")
	syncRepo("succeeded", "skipped", "skipped")
	write("local commit")
	git(root, "commit", "-am", "local")
	syncRepo("succeeded", "skipped", "succeeded")
	if git(origin, "rev-parse", "main") != git(root, "rev-parse", "HEAD") {
		t.Fatal("sync did not publish the local tip")
	}
	git(root, "push", origin, "main:upstream")
	fetch := syncPlan["fetch"].(syncMap)
	push := syncPlan["push"].(syncMap)
	fetch["sourceRef"], fetch["destinationRef"] = "refs/heads/upstream", "refs/remotes/origin/upstream"
	push["destinationRef"] = "refs/heads/review"
	git(root, "reset", "--hard", second)
	syncRepo("succeeded", "succeeded", "succeeded")
	if git(root, "branch", "--show-current") != "main" || git(root, "rev-parse", "HEAD") != git(origin, "rev-parse", "review") ||
		git(root, "rev-parse", "origin/upstream") != git(origin, "rev-parse", "main") {
		t.Fatal("sync used a different branch than the approved fetch or push target")
	}
	fetch["sourceRef"], fetch["destinationRef"] = "refs/heads/main", "refs/remotes/origin/main"
	push["destinationRef"] = "refs/heads/main"
	pointer := "version https://git-lfs.github.com/spec/v1\noid sha256:" + strings.Repeat("a", 64) + "\nsize 10\n"
	if err := os.WriteFile(root+"/asset", []byte(pointer), 0600); err != nil {
		t.Fatal(err)
	}
	git(root, "add", "asset")
	git(root, "commit", "-m", "requires LFS")
	git(root, "push", origin, "main")
	git(root, "reset", "--hard", "HEAD~")
	syncID := syncRepo("partial", "failed", "skipped")
	dest := root + "/retained copy"
	clone := syncMap{"operation": "clone", "transportMode": "system", "unverifiedConfirmed": true, "remoteUrl": endpoint, "destinationPath": dest}
	aborted := cloneCall(t, token, "", clone, 201)["operationId"].(string)
	if got := cloneCall(t, token, "/"+aborted+"/cancel", syncMap{}, 200); got["state"] != "cancelled" {
		t.Fatalf("cancelled clone: %v", got)
	}
	if _, err := os.Stat(dest); !os.IsNotExist(err) {
		t.Fatal("cancelling a plan published a checkout")
	}
	result := cloneExecute(t, token, clone)
	if result["state"] != "partial" || !strings.Contains(fmt.Sprint(result["completedSteps"]), "checked-out") ||
		strings.Contains(string(syncJSON(result)), root) || git(dest, "rev-parse", "HEAD") != git(origin, "rev-parse", "main") {
		t.Fatalf("missing retained checkout: %v", result)
	}
	checkCloneGrant(t, profile, dest, "system", "")
	for _, path := range []string{dest, root} {
		if data, err := os.ReadFile(path + "/asset"); err != nil || string(data) != pointer {
			t.Fatal("missing LFS pointer after checkout")
		}
		if err := os.WriteFile(path+"/asset", []byte("mine"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	clone["destinationPath"] = root + "/unstarted"
	unstarted := cloneCall(t, token, "", clone, 201)["operationId"].(string)
	stop()
	start()
	if got := cloneCall(t, token, "/"+unstarted+"/execute", syncMap{}, 200); got["state"] != "cancelled" {
		t.Fatalf("unstarted clone after restart: %v", got)
	}
	if _, err := os.Stat(root + "/unstarted"); !os.IsNotExist(err) {
		t.Fatal("restart replayed an unconfirmed clone")
	}
	for id, path := range map[string]string{syncID: root, result["operationId"].(string): dest} {
		got := cloneCall(t, token, "/"+id+"/execute", syncMap{}, 200)
		if got["state"] != "partial" || got["operationId"] != id || got["hydration"] == nil {
			t.Fatalf("lost journal on restart: %v", got)
		}
		if data, err := os.ReadFile(path + "/asset"); err != nil || string(data) != "mine" {
			t.Fatal("replayed a completed transfer over local edits")
		}
	}
}
