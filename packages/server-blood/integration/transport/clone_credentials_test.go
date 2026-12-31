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

func cloneCall(t *testing.T, token, suffix string, body syncMap, status int) syncMap {
	t.Helper()
	req, err := http.NewRequest("POST", nativeBase+"/api/"+managedOperations+suffix, bytes.NewReader(syncJSON(body)))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	res, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	var result syncMap
	if err != nil || bytes.Contains(raw, []byte("synthetic")) || json.Unmarshal(raw, &result) != nil || res.StatusCode != status {
		t.Fatalf("clone %s: HTTP %d, code %v", suffix, res.StatusCode, result["code"])
	}
	return result
}

func cloneExecute(t *testing.T, token string, body syncMap) syncMap {
	t.Helper()
	id := cloneCall(t, token, "", body, 201)["operationId"].(string)
	return cloneCall(t, token, "/"+id+"/execute", syncMap{}, 200)
}

func checkCloneGrant(t *testing.T, profile, dest, mode, reference string) {
	t.Helper()
	config, err := os.ReadFile(dest + "/.git/config")
	if err != nil || bytes.Contains(config, []byte("synthetic")) ||
		bytes.Contains(config, []byte("git-credential-openchamber")) != (mode == "managed") {
		t.Fatal("incorrect clone credential helper")
	}
	raw, err := os.ReadFile(profile + "/source-control-bindings.json")
	var store struct {
		Repositories map[string]struct {
			Revision int
			Binding  struct {
				Remotes []struct{ Name, Readiness, Mode, CredentialID string }
			}
		}
	}
	if err != nil || bytes.Contains(raw, []byte("synthetic")) || json.Unmarshal(raw, &store) != nil {
		t.Fatal("missing or unsafe binding")
	}
	for _, row := range store.Repositories {
		for _, grant := range row.Binding.Remotes {
			if row.Revision == 1 && grant.Name == "origin" && grant.Mode == mode &&
				grant.Readiness == "ready" && strings.HasPrefix(grant.CredentialID, reference) &&
				(grant.CredentialID == "") == (mode != "managed") {
				return
			}
		}
	}
	t.Fatal("clone did not persist the selected grant at revision 1")
}

func checkSSHClone(t *testing.T, root, profile, token, endpoint, key, tip string, git func(string, ...string) string) {
	t.Helper()
	dest := root + "/private-ssh-copy"
	body := syncMap{"operation": "clone", "transportMode": "managed", "remoteUrl": endpoint, "destinationPath": dest, "sshCredentialId": key}
	if result := cloneExecute(t, token, body); result["state"] != "succeeded" || git(dest, "rev-parse", "HEAD") != tip {
		t.Fatalf("SSH clone: %v", result["state"])
	}
	checkCloneGrant(t, profile, dest, "managed", key)
	if !strings.HasPrefix(git(dest, "ls-remote", "origin", "HEAD"), tip) {
		t.Fatal("SSH clone did not retain terminal access")
	}
	refused := func(dir string) {
		t.Helper()
		cmd := exec.Command("git", "-C", dir, "ls-remote", "origin", "HEAD")
		cmd.Env = []string{"PATH=/usr/bin:/bin", "HOME=" + profile, "LD_LIBRARY_PATH=/native/lib:/kit", "GIT_TERMINAL_PROMPT=0"}
		if out, err := cmd.CombinedOutput(); err == nil || !bytes.Contains(out, []byte("managed SSH unavailable")) || bytes.Contains(out, []byte("synthetic")) {
			t.Fatal("terminal used an unrelated SSH grant")
		}
	}
	other := root + "/unbound"
	git(root, "init", "-b", "main", other)
	git(other, "remote", "add", "origin", endpoint)
	git(other, "config", "core.sshCommand", git(dest, "config", "core.sshCommand"))
	refused(other)
	git(dest, "remote", "set-url", "origin", endpoint+"-changed")
	refused(dest)
	git(dest, "remote", "set-url", "origin", endpoint)
	if !strings.HasPrefix(git(dest, "ls-remote", "origin", "HEAD"), tip) {
		t.Fatal("restoring the bound endpoint did not restore terminal access")
	}
}

func TestCloneCredentials(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	base := t.TempDir()
	const profile = "/tmp/opencode/oc-profile-clone-access"
	root, seed := base+"/project", base+"/origin.git"
	for _, dir := range []string{profile, root, seed} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	write := func(path string, data []byte) {
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	git := func(args ...string) {
		cmd := exec.Command("git", args...)
		cmd.Dir = seed
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("seed: %s", out)
		}
	}
	git("init", "-b", "main")
	write(seed+"/note", []byte("only this peer"))
	git("add", "note")
	git("-c", "user.name=Test", "-c", "user.email=t@example.invalid", "commit", "-m", "seed")
	backend := cgi.Handler{Path: "/usr/bin/git", Args: []string{"http-backend"},
		Env: []string{"GIT_PROJECT_ROOT=" + base, "GIT_HTTP_EXPORT_ALL=1"}}
	var requests atomic.Int32
	peer := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if strings.HasPrefix(r.URL.Path, "/public/") {
			if r.Header.Get("Authorization") != "" {
				t.Error("anonymous clone sent a credential")
			}
			r.URL.Path = strings.TrimPrefix(r.URL.Path, "/public")
		} else if user, password, ok := r.BasicAuth(); !ok || user != "oauth2" || password != "synthetic-token" {
			w.WriteHeader(401)
			return
		}
		r.URL.Path = strings.TrimPrefix(r.URL.Path, "/team")
		backend.ServeHTTP(w, r)
	}))
	defer peer.Close()
	write(profile+"/ca.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: peer.Certificate().Raw}))
	write(profile+"/.gitconfig", []byte("[credential]\nhelper = !touch "+profile+"/system-used\n"))
	write(profile+"/git-identities.json", []byte(`{"profiles":[{"id":"work","userName":"Work","userEmail":"work@example.invalid"}]}`))
	const account = "occred:v1:gitlab:bound"
	save := func(revision int) {
		row := syncMap{"credentialId": account, "providerUserId": peer.URL + "#1", "source": "pat", "revision": revision,
			"user": syncMap{"id": 1, "login": "bound"}, "status": "valid", "token": "synthetic-token"}
		item := syncMap{"activeCredentialId": account, "credentials": []syncMap{row}}
		write(profile+"/source-control-auth.json", syncJSON(syncMap{"version": 4, "providers": syncMap{"gitlab": syncMap{"instances": syncMap{peer.URL: item}}}}))
	}
	save(1)
	token := strings.Repeat("x", 40)
	start := func(directory string) func() {
		return startNative(t, directory, profile, token, "HOME="+profile, "XDG_CONFIG_HOME="+profile, "OPENCHAMBER_DATA_DIR="+profile,
			"OPENCHAMBER_LOCAL_GIT_WRITES=1", "GIT_CONFIG_NOSYSTEM=1", "SSL_CERT_FILE="+profile+"/ca.pem")
	}
	stop := start(root)
	selection := syncMap{"provider": "gitlab", "instance": peer.URL, "accountId": account}
	body := syncMap{"operation": "clone", "transportMode": "managed", "remoteUrl": peer.URL + "/team/origin", "destinationPath": root + "/selected",
		"credentialAccount": selection, "providerAccount": selection, "gitIdentityId": "work"}
	id := cloneCall(t, token, "", body, 201)["operationId"].(string)
	save(2)
	if result := cloneCall(t, token, "/"+id+"/execute", syncMap{}, 200); result["state"] == "succeeded" || requests.Load() != 0 {
		t.Fatal("a replaced credential authorized the old plan")
	}
	if result := cloneExecute(t, token, body); result["state"] != "succeeded" {
		t.Fatalf("managed clone: %v", result["state"])
	}
	checkCloneGrant(t, profile, root+"/selected", "managed", "ocgit:v2:https:gitlab:")
	if out, err := exec.Command("git", "-C", root+"/selected", "config", "--local", "user.email").Output(); err != nil || strings.TrimSpace(string(out)) != "work@example.invalid" {
		t.Fatal("clone dropped the selected Git identity")
	}
	delete(body, "credentialAccount")
	delete(body, "providerAccount")
	delete(body, "gitIdentityId")
	body["remoteUrl"] = peer.URL + "/origin.git"
	body["transportMode"], body["destinationPath"] = "anonymous", root+"/denied"
	before := requests.Load()
	if result := cloneExecute(t, token, body); result["state"] != "failed" || requests.Load() != before+1 {
		t.Fatal("anonymous clone retried a credential challenge")
	}
	if _, err := os.Stat(profile + "/system-used"); !os.IsNotExist(err) {
		t.Fatal("system helper used without confirmation")
	}
	body["remoteUrl"], body["destinationPath"] = peer.URL+"/public/origin.git", root+"/public"
	if result := cloneExecute(t, token, body); result["state"] != "succeeded" {
		t.Fatalf("anonymous clone: %v", result["state"])
	}
	checkCloneGrant(t, profile, root+"/public", "anonymous", "")
	for _, name := range []string{"selected", "public"} {
		if note, err := os.ReadFile(root + "/" + name + "/note"); err != nil || string(note) != "only this peer" {
			t.Fatal("missing checkout")
		}
	}
	stop()
	dest := root + "/selected"
	defer start(dest)()
	req, err := http.NewRequest("GET", nativeBase+"/api/source-control/binding?directory="+url.QueryEscape(dest), nil)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("X-OpenCode-Directory", url.QueryEscape(dest))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var read struct {
		Binding struct {
			Providers []struct{ Provider, Instance, AccountID, PrimaryRemote, Readiness string }
		}
	}
	if err := json.NewDecoder(res.Body).Decode(&read); err != nil || res.StatusCode != 200 || len(read.Binding.Providers) != 1 {
		t.Fatalf("provider missing after restart: HTTP %d, %v", res.StatusCode, err)
	}
	p := read.Binding.Providers[0]
	if p.Provider != "gitlab" || p.Instance != peer.URL || p.AccountID != account || p.PrimaryRemote != "origin" || p.Readiness != "ready" {
		t.Fatal("clone reopened with the wrong provider account")
	}
}
