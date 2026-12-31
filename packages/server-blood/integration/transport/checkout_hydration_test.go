package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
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

// An ordinary pull must keep its integrated commit when an auxiliary grant
// is missing. A later manual retry must never reset intervening user edits.
func TestCheckoutHydration(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const root, profile = "/tmp/opencode/oc-project-hydration", "/tmp/opencode/oc-profile-hydration"
	base := t.TempDir()
	for _, path := range []string{root, profile} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("/usr/bin/git", append([]string{"-c", "user.name=Test", "-c", "user.email=t@example.invalid"}, args...)...)
		cmd.Dir = root
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %s", args, out)
		}
		return strings.TrimSpace(string(out))
	}
	backend := &cgi.Handler{Path: "/usr/bin/git", Args: []string{"http-backend"},
		Env: []string{"GIT_PROJECT_ROOT=" + base, "GIT_HTTP_EXPORT_ALL=1"}}
	peer := httptest.NewTLSServer(backend)
	defer peer.Close()
	started, stopped := make(chan struct{}), make(chan struct{})
	block := make(chan struct{}, 1)
	module := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-block:
			close(started)
			select {
			case <-r.Context().Done():
				close(stopped)
			case <-time.After(8 * time.Second):
				t.Error("cancel did not disconnect the module transport")
			}
		default:
			backend.ServeHTTP(w, r)
		}
	}))
	defer module.Close()
	if err := os.WriteFile(base+"/ca.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: peer.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	endpoint := peer.URL + "/origin.git"
	git("init", "-b", "main")
	git("remote", "add", "origin", endpoint)
	git("commit", "--allow-empty", "-m", "base")
	first := git("rev-parse", "HEAD")
	write := func(name, text string) {
		t.Helper()
		if err := os.WriteFile(root+"/"+name, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(".lfsconfig", "[lfs]\nurl = https://assets.invalid/objects\n")
	write("asset", "version https://git-lfs.github.com/spec/v1\noid sha256:"+strings.Repeat("a", 64)+"\nsize 10\n")
	git("add", "asset", ".lfsconfig")
	git("commit", "-m", "new asset")
	second := git("rev-parse", "HEAD")
	git("clone", "--bare", ".", base+"/origin.git")
	git("reset", "--hard", first)
	if err := os.WriteFile(profile+"/.gitconfig", []byte("[filter \"lfs\"]\n\tclean = git-lfs clean -- %f\n"), 0600); err != nil {
		t.Fatal(err)
	}
	token := strings.Repeat("x", 40)
	startNative(t, root, profile, token, "HOME="+profile, "XDG_CONFIG_HOME="+profile, "OPENCHAMBER_DATA_DIR="+profile,
		"GIT_CONFIG_NOSYSTEM=1", "OPENCHAMBER_LOCAL_GIT_WRITES=1", "OPENCHAMBER_LOCAL_GIT_EMPTY_SESSIONS=1", "SSL_CERT_FILE="+base+"/ca.pem", "PATH=")
	digest := func(text string) string {
		sum := sha256.Sum256([]byte(text))
		return base64.RawURLEncoding.EncodeToString(sum[:])
	}
	var st syscall.Stat_t
	if err := syscall.Stat(root+"/.git", &st); err != nil {
		t.Fatal(err)
	}
	repo := "repo_" + digest(fmt.Sprintf("%s/.git\x00%d\x00%d", root, st.Dev, st.Ino))
	fp := digest(endpoint)
	rev := digest("repository-config-v2\x00" + repo + "\x00" + fmt.Sprintf(`[{"name":"origin","fetch":%q,"push":%q}]`, fp, fp))
	client := http.Client{Timeout: 15 * time.Second}
	request := func(method, path, directory string, body syncMap, want int) syncMap {
		t.Helper()
		var payload []byte
		if body != nil {
			payload = syncJSON(body)
		}
		req, err := http.NewRequest(method, nativeBase+"/api/git/"+path+"?directory="+url.QueryEscape(directory), bytes.NewReader(payload))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		if !strings.HasPrefix(path, "worktrees") {
			req.Header.Set("X-OpenCode-Directory", root)
		}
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
	post := func(path string, body syncMap, want int) syncMap {
		t.Helper()
		return request("POST", "network-operations"+path, root, body, want)
	}
	point := syncMap{"displayUrl": endpoint, "fingerprint": fp}
	revision := 1
	grant := func(auxiliary []any) {
		t.Helper()
		binding := syncMap{"repositoryId": repo, "revision": revision, "state": "bound", "configRevision": rev, "providers": []any{},
			"remotes":   []any{syncMap{"name": "origin", "mode": "anonymous", "readiness": "ready", "fetch": point, "push": point}},
			"auxiliary": auxiliary}
		store := syncMap{"version": 2, "repositories": syncMap{repo: syncMap{"revision": revision, "binding": binding}}}
		if err := os.WriteFile(profile+"/source-control-bindings.json", syncJSON(store), 0600); err != nil {
			t.Fatal(err)
		}
	}
	grant([]any{})
	plan := func(kind string, requirements int) string {
		t.Helper()
		body := syncMap{"operation": kind, "directory": root, "repositoryId": repo, "configRevision": rev, "bindingRevision": revision,
			"remote": syncMap{"name": "origin", "endpoint": syncMap{"displayUrl": endpoint, "fingerprint": fp}}}
		if kind == "pull" {
			body["transportMode"], body["sourceRef"], body["destinationRef"] = "anonymous", "refs/heads/main", "refs/heads/main"
		}
		reply := post("", body, 201)
		if kind != "pull" && len(reply["target"].(map[string]any)["requirements"].([]any)) != requirements {
			t.Fatalf("wrong requirements: %v", reply)
		}
		return "/" + reply["operationId"].(string) + "/execute"
	}
	const hydrate = "checkout-hydration"
	if got := post(plan(hydrate, 0), syncMap{}, 200); got["state"] != "succeeded" || got["hydration"].(map[string]any)["status"] != "not-needed" {
		t.Fatalf("ordinary checkout: %v", got)
	}
	stale := plan(hydrate, 0)
	if got := post(plan("pull", 0), syncMap{}, 200); got["state"] != "partial" || got["error"].(map[string]any)["code"] != "AUTHENTICATION_REQUIRED" {
		t.Fatalf("incomplete pull: %v", got)
	}
	if git("rev-parse", "HEAD") != second || git("for-each-ref", "refs/openchamber/network") != "" {
		t.Fatal("pull lost the integrated commit or leaked a private ref")
	}
	created := request("POST", "worktrees", root, syncMap{"branchName": "task", "worktreeName": "task", "startCommand": "true"}, 200)
	tree := created["path"].(string)
	status := request("GET", "worktrees/bootstrap-status", tree, nil, 200)
	detail, _ := status["hydration"].(map[string]any)
	if status["status"] != "failed" || status["errorCode"] != "LFS_SOURCE_LOCAL" ||
		detail["status"] != "authorization-required" || git("-C", tree, "rev-parse", "HEAD") != second {
		t.Errorf("checkout without upstream: %v", status)
	}
	write("asset", "local edit")
	write("untracked", "mine")
	if got := post(stale, syncMap{}, 200); got["state"] != "conflicted" {
		t.Fatalf("stale plan executed: %v", got)
	}
	if got := post(plan(hydrate, 1), syncMap{}, 200); got["state"] != "failed" || got["hydration"].(map[string]any)["status"] != "authorization-required" {
		t.Fatalf("retry without grant: %v", got)
	}
	for name, want := range map[string]string{"asset": "local edit", "untracked": "mine"} {
		if data, err := os.ReadFile(root + "/" + name); err != nil || string(data) != want {
			t.Fatalf("lost %s", name)
		}
	}
	git("rm", "-f", ".lfsconfig", "asset")
	childURL := module.URL + "/origin.git"
	write(".gitmodules", "[submodule \"child\"]\npath = child\nurl = "+childURL+"\n")
	git("add", ".gitmodules")
	git("update-index", "--add", "--cacheinfo", "160000,"+first+",child")
	git("commit", "-m", "pin module before remote tip")
	if err := os.MkdirAll(root+"/child", 0700); err != nil {
		t.Fatal(err)
	}
	if got := post(plan(hydrate, 1), syncMap{}, 200); got["state"] != "failed" {
		t.Fatalf("borrowed parent grant: %v", got)
	}
	revision++
	grant([]any{syncMap{"kind": "submodule", "mode": "system", "readiness": "ready",
		"endpoint": syncMap{"displayUrl": childURL, "fingerprint": digest(childURL)}}})
	write("child/keep", "local")
	if got := post(plan(hydrate, 1), syncMap{}, 200); got["state"] != "failed" {
		t.Fatalf("overwrote a populated directory: %v", got)
	}
	if data, err := os.ReadFile(root + "/child/keep"); err != nil || string(data) != "local" {
		t.Fatal("lost file at submodule destination")
	}
	if err := os.Remove(root + "/child/keep"); err != nil {
		t.Fatal(err)
	}
	block <- struct{}{}
	execution := plan(hydrate, 1)
	id := strings.TrimSuffix(execution, "/execute")
	result := make(chan syncMap, 1)
	go func() {
		defer close(result)
		result <- post(execution, syncMap{}, 200)
	}()
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("transfer never started")
	}
	write("child/local", "during download")
	got := post(id+"/cancel", syncMap{}, 200)
	completed := <-result
	if got["state"] != "cancelled" || completed["state"] != "cancelled" || completed["hydration"].(map[string]any)["status"] != "cancelled" {
		t.Fatalf("cancel snapshot: %v / %v", got, completed)
	}
	select {
	case <-stopped:
	case <-time.After(2 * time.Second):
		t.Fatal("module child survived cancellation")
	}
	if data, err := os.ReadFile(root + "/child/local"); err != nil || string(data) != "during download" {
		t.Fatal("cancellation lost an edit")
	}
	if err := os.Remove(root + "/child/local"); err != nil {
		t.Fatal(err)
	}
	checkCheckoutAudit(t, profile, id[1:], "cancelled", digest(childURL))
	if got := post(plan(hydrate, 1), syncMap{}, 200); got["state"] != "succeeded" || git("-C", "child", "rev-parse", "HEAD") != first {
		t.Fatalf("did not install exact gitlink: %v", got)
	}
	write("child/local", "keep")
	if got := post(plan(hydrate, 0), syncMap{}, 200); got["state"] != "succeeded" {
		t.Fatalf("could not reopen initialized module: %v", got)
	}
	if data, err := os.ReadFile(root + "/child/local"); err != nil || string(data) != "keep" {
		t.Fatal("lost module edit on re-entry")
	}
	copyPath := root + "/retained"
	input := syncMap{"remoteUrl": endpoint, "destinationPath": copyPath, "unverifiedConfirmed": true}
	req, err := http.NewRequest("POST", nativeBase+"/api/fs/clone", bytes.NewReader(syncJSON(input)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var retained syncMap
	if err := json.NewDecoder(res.Body).Decode(&retained); err != nil || res.StatusCode != 200 ||
		retained["state"] != "partial" || retained["success"] != false || retained["setupRequired"] != true ||
		retained["operationId"] == nil || retained["path"] != copyPath || git("-C", copyPath, "rev-parse", "HEAD") != second {
		t.Fatalf("clone did not keep its checkout after missing grant: %v %d %v", err, res.StatusCode, retained)
	}
}

func checkCheckoutAudit(t *testing.T, profile, id, state, fingerprint string) {
	t.Helper()
	raw, err := os.ReadFile(profile + "/source-control-audit.json")
	var log struct {
		Records map[string]struct {
			State              string
			Result             struct{ State, ErrorCode string }
			TransportReference struct {
				Entries []struct{ EndpointFingerprint string }
			}
		}
	}
	if err != nil || json.Unmarshal(raw, &log) != nil || bytes.Contains(raw, []byte("://")) ||
		bytes.Contains(raw, []byte("synthetic")) || bytes.Contains(raw, []byte(profile)) {
		t.Fatal("missing or unsafe checkout audit")
	}
	for key, record := range log.Records {
		if !strings.HasPrefix(key, "git:"+id+":auxiliary:") {
			continue
		}
		entries := record.TransportReference.Entries
		if record.State != state || record.Result.State != state || len(entries) != 1 || entries[0].EndpointFingerprint != fingerprint ||
			state == "cancelled" && record.Result.ErrorCode != "CANCELLED" {
			t.Fatal("wrong checkout audit result")
		}
		return
	}
	t.Fatal("no audit entry for checkout")
}
