package main

import (
	"bytes"
	"encoding/json"
	"encoding/pem"
	"io"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const managedOperations = "git/network-operations"

type managedHTTPSFixture struct {
	root, origin, first, second, instance, account string
	row, body                                      syncMap
	discovery, publish                             *atomic.Int32
	revoke                                         *atomic.Bool
	git                                            func(string, ...string) string
	save, stop                                     func()
	start                                          func(string) func()
	call                                           func(string, syncMap, int) syncMap
}

func managedHTTPS(t *testing.T, provider string) managedHTTPSFixture {
	t.Helper()
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const secret = "fixture-bound-access"
	account := "occred:v1:" + provider + ":bound"
	userName := "oauth2"
	if provider == "gerrit" {
		userName = "bound"
	}
	base, err := os.MkdirTemp("/home/test", "managed-https-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(base) })
	root, profile, home := base+"/project", base+"/data", base+"/user"
	auth := profile + "/source-control-auth.json"
	origin := base + "/origin.git"
	for _, path := range []string{root, profile, home, origin} {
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
	backend := cgi.Handler{Path: "/usr/bin/git", Args: []string{"http-backend"},
		Env: []string{"GIT_PROJECT_ROOT=" + base, "GIT_HTTP_EXPORT_ALL=1"}}
	var discovery, publish atomic.Int32
	var revoke atomic.Bool
	peer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, password, ok := r.BasicAuth()
		if !ok || user != userName || password != secret {
			t.Error("did not use the bound account")
			w.WriteHeader(401)
			return
		}
		switch r.Method + " " + r.RequestURI {
		case "GET /origin.git/info/refs?service=git-receive-pack":
			discovery.Add(1)
			if revoke.Load() {
				if err := os.Remove(auth); err != nil {
					t.Error(err)
				}
			}
		case "POST /origin.git/git-receive-pack":
			publish.Add(1)
		default:
			t.Error("unexpected Git endpoint")
			w.WriteHeader(404)
			return
		}
		backend.ServeHTTP(w, r)
	}))
	t.Cleanup(peer.Close)
	write := func(path string, data []byte) {
		t.Helper()
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(base+"/ca.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: peer.Certificate().Raw}))
	git(root, "init", "-b", "main")
	git(root, "remote", "add", "origin", peer.URL+"/origin.git")
	git(root, "commit", "--allow-empty", "-m", "first")
	first := git(root, "rev-parse", "HEAD")
	git(root, "push", origin, "main")
	if provider == "gerrit" {
		git(root, "update-ref", "refs/remotes/origin/main", first)
		git(root, "switch", "-c", "topic")
		git(root, "commit", "--allow-empty", "-m", "Review", "-m", "Change-Id: I"+strings.Repeat("a", 40))
	} else {
		git(root, "commit", "--allow-empty", "-m", "second")
	}
	second := git(root, "rev-parse", "HEAD")
	row := syncMap{"credentialId": account, "providerUserId": peer.URL + "#1", "source": "pat", "revision": 1,
		"user": syncMap{"id": 1, "login": "bound"}, "status": "valid", "token": secret}
	other := syncMap{"credentialId": "occred:v1:" + provider + ":other", "providerUserId": peer.URL + "#2", "source": "pat", "revision": 1,
		"user": syncMap{"id": 2, "login": "other"}, "status": "valid", "token": "fixture-other-access"}
	save := func() {
		item := syncMap{"activeCredentialId": other["credentialId"], "credentials": []syncMap{other, row}}
		write(auth, syncJSON(syncMap{"version": 4, "providers": syncMap{provider: syncMap{"instances": syncMap{peer.URL: item}}}}))
	}
	save()
	token := strings.Repeat("x", 40)
	write(home+"/.gitconfig", []byte("[user]\n\tname = Fixture\n"))
	start := func(limit string) func() {
		env := []string{"HOME=" + home, "OPENCHAMBER_DATA_DIR=" + profile, "OPENCHAMBER_LOCAL_PERSISTENT=1",
			"OPENCHAMBER_LOCAL_GIT_WRITES=1", "SSL_CERT_FILE=" + base + "/ca.pem"}
		if limit != "" {
			env = append(env, "OPENCHAMBER_LOCAL_GIT_LIVE_URL="+limit)
		}
		return startNative(t, root, profile, token, env...)
	}
	stop := start("")
	client := http.Client{Timeout: 10 * time.Second}
	call := func(path string, body syncMap, want int) syncMap {
		t.Helper()
		method, directory := "POST", url.QueryEscape(root)
		var payload io.Reader
		if body == nil {
			method = "GET"
			path += "?directory=" + directory
		} else {
			payload = bytes.NewReader(syncJSON(body))
		}
		if strings.HasPrefix(path, "git/") {
			path += "?directory=" + directory
			directory = root
		}
		req, err := http.NewRequest(method, nativeBase+"/api/"+path, payload)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-OpenCode-Directory", directory)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		var reply syncMap
		if bytes.Contains(raw, []byte(secret)) {
			t.Fatal("Git API exposed token")
		}
		if err != nil || json.Unmarshal(raw, &reply) != nil || res.StatusCode != want {
			t.Fatalf("%s: %d %s", path, res.StatusCode, raw)
		}
		return reply
	}
	repo := call("source-control/repository-context", nil, 200)
	point := repo["remotes"].([]any)[0].(map[string]any)["fetch"].(map[string]any)
	call("source-control/binding/transport", syncMap{"directory": root, "expectedRepositoryId": repo["repositoryId"],
		"expectedConfigRevision": repo["configRevision"], "expectedRevision": 0, "remote": "origin", "transport": "https",
		"expectedFetchFingerprint": point["fingerprint"], "expectedPushFingerprint": point["fingerprint"],
		"credentialAccount": syncMap{"provider": provider, "instance": peer.URL, "accountId": account}}, 200)
	body := syncMap{"operation": "push", "directory": root, "repositoryId": repo["repositoryId"], "bindingRevision": 1,
		"configRevision": repo["configRevision"], "transportMode": "managed", "sourceRef": "refs/heads/main",
		"destinationRef": "refs/heads/main", "remote": syncMap{"name": "origin", "endpoint": point}}
	return managedHTTPSFixture{root: root, origin: origin, first: first, second: second, instance: peer.URL, account: account,
		row: row, body: body, discovery: &discovery, publish: &publish, revoke: &revoke, git: git, save: save, stop: stop, start: start, call: call}
}

// Use a non-active account and revoke it during discovery. A successful
// advertisement alone must not authorize the receive-pack POST.
func TestGitManagedHTTPS(t *testing.T) {
	f := managedHTTPS(t, "gitlab")
	body, row, call, save, git := f.body, f.row, f.call, f.save, f.git
	discovery, publish, revoke := f.discovery, f.publish, f.revoke
	root, origin, first, second, start, stop := f.root, f.origin, f.first, f.second, f.start, f.stop
	const operations = managedOperations
	plan := func() string {
		t.Helper()
		return operations + "/" + call(operations, body, 201)["operationId"].(string) + "/execute"
	}
	id := plan()
	row["revision"] = 2
	save()
	if call(id, syncMap{}, 200)["state"] != "failed" || discovery.Load() != 0 {
		t.Fatal("rotated account was used")
	}
	row["revision"] = 1
	save()
	revoke.Store(true)
	if result := call(plan(), syncMap{}, 200); result["state"] == "succeeded" || discovery.Load() != 1 ||
		publish.Load() != 0 || git(origin, "rev-parse", "main") != first {
		t.Fatalf("revoked during discovery: %v, GET %d POST %d", result, discovery.Load(), publish.Load())
	}
	revoke.Store(false)
	save()
	if result := call(plan(), syncMap{}, 200); result["state"] != "succeeded" || discovery.Load() != 2 || publish.Load() != 1 ||
		git(origin, "rev-parse", "main") != second || git(root, "rev-parse", "origin/main") != second {
		t.Fatalf("bound push: %v, GET %d POST %d", result, discovery.Load(), publish.Load())
	}
	stop()
	stop = start(f.instance + "/other.git")
	if call(operations, body, 409)["code"] != "REMOTE_CHANGED" {
		t.Fatal("explicit launch restriction was ignored")
	}
	stop()
	start(f.instance + "/origin.git")
	id = plan()
	git(root, "remote", "set-url", "origin", f.instance+"/moved.git")
	if call(id, syncMap{}, 409)["code"] != "REMOTE_CHANGED" || discovery.Load() != 2 || publish.Load() != 1 {
		t.Fatal("changed endpoint received a request")
	}
}

func TestGerritReviewPush(t *testing.T) {
	f := managedHTTPS(t, "gerrit")
	body := f.body
	body["sourceRef"] = "refs/heads/topic"
	body["destinationRef"] = "refs/for/main"
	body["review"] = syncMap{"target": "main"}
	f.call(managedOperations, body, 400)
	binding := f.call("source-control/binding/provider", syncMap{
		"directory": f.root, "expectedRepositoryId": body["repositoryId"], "expectedRevision": 1, "operation": "add",
		"provider": syncMap{"provider": "gerrit", "instance": f.instance, "accountId": f.account, "primaryRemote": "origin"},
	}, 200)
	body["bindingRevision"] = binding["revision"]
	body["destinationRef"] = "refs/heads/main"
	f.call(managedOperations, body, 400)
	body["destinationRef"] = "refs/for/main"
	if f.discovery.Load() != 0 || f.publish.Load() != 0 {
		t.Fatal("invalid review reached Git")
	}
	push := func(ref string) {
		t.Helper()
		plan := f.call(managedOperations, body, 201)
		result := f.call(managedOperations+"/"+plan["operationId"].(string)+"/execute", syncMap{}, 200)
		if result["state"] != "succeeded" {
			t.Fatalf("review: %v", result)
		}
		for _, snapshot := range []syncMap{plan, result} {
			target := snapshot["target"].(map[string]any)
			if target["destinationRef"] != "refs/for/main" || bytes.Contains(syncJSON(snapshot), []byte("faster-sync")) {
				t.Fatalf("public review target: %v", snapshot)
			}
		}
		if f.git(f.origin, "rev-parse", ref) != f.second || f.git(f.origin, "rev-parse", "refs/heads/main") != f.first ||
			f.git(f.root, "rev-parse", "refs/heads/main") != f.first ||
			f.git(f.root, "for-each-ref", "--format=%(refname) %(objectname)", "refs/remotes") != "refs/remotes/origin/main "+f.first ||
			f.git(f.root, "for-each-ref", "--format=%(upstream)", "refs/heads/topic") != "" {
			t.Fatal("review changed the target, tracking refs or upstream, or sent the wrong commit")
		}
	}
	push("refs/for/main")
	// A review must send the requested source even when HEAD names the base.
	f.git(f.root, "switch", "main")
	body["review"] = syncMap{"target": "main", "topic": "faster-sync", "wip": true, "private": true, "hashtags": []string{"api", "git", "api"}}
	push("refs/for/main%topic=faster-sync,wip,private,t=api,t=git")
	if f.publish.Load() != 2 {
		t.Fatalf("receive-pack calls: %d", f.publish.Load())
	}
}
