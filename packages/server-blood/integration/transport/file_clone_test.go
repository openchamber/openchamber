package main

import (
	"bytes"
	"encoding/json"
	"encoding/pem"
	"net"
	"net/http"
	"net/http/cgi"
	"net/http/httptest"
	"net/netip"
	"os"
	"os/exec"
	"strings"
	"testing"
)

func TestCloneOriginPin(t *testing.T) {
	const instance = "http://192.168.10.2:3000"
	for _, row := range []struct{ endpoint, approved, address string }{
		{instance, "", ""},
		{instance, "http://192.168.10.2:3001", ""},
		{"http://192.168.10.3:3000", instance, ""},
		{"http://203.0.113.1", "http://203.0.113.1", ""},
		{instance, instance, "192.168.10.2:3000"},
		{"http://[fd00::42]", "http://[fd00::42]", "[fd00::42]:80"},
		{"http://localhost", "", "127.0.0.1:80"},
		{"http://127.23.45.67:3001", "", "127.23.45.67:3001"},
		{"http://[::1]:8000", "", "[::1]:8000"},
	} {
		r := cloneRPC(row.endpoint+"/group/repo.git", row.approved)
		if r == nil {
			if row.address != "" {
				t.Errorf("refused %s", row.endpoint)
			}
			continue
		}
		r.cancel()
		pinned, err := netip.ParseAddrPort(r.address)
		if err != nil || row.address == "" || netip.AddrPortFrom(pinned.Addr().Unmap(), pinned.Port()).String() != row.address || r.via != nil {
			t.Errorf("%s approved as %s dialed %s", row.endpoint, row.approved, r.address)
		}
	}
}

func TestCloneCredentialScope(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", home)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	if err := os.WriteFile(home+"/.gitconfig", []byte("[credential]\nhelper = store\nuseHttpPath = true\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(home+"/.git-credentials", []byte("https://alice:synthetic@127.0.0.1:3080/team/app.git\n"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, row := range []struct {
		endpoint string
		allowed  bool
	}{
		{"https://alice@127.0.0.1:3080/team/app.git", true},
		{"https://bob@127.0.0.1:3080/team/app.git", false},
		{"https://127.0.0.1:3080/team/other.git", false},
		{"https://127.0.0.1:3081/team/app.git", false},
		{"http://127.0.0.1:3080/team/app.git", false},
	} {
		r := cloneRPC(row.endpoint, "")
		if r == nil {
			t.Fatal("invalid fixture endpoint")
		}
		got := r.cloneCredential()
		r.cancel()
		if got != row.allowed || (got && (r.user != "alice" || r.secret != "synthetic")) {
			t.Errorf("unexpected credential decision for %s", row.endpoint)
		}
	}
}

func TestFileCloneRemote(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	const profile = "/tmp/opencode/oc-profile-clone"
	if err := os.MkdirAll(profile, 0700); err != nil {
		t.Fatal(err)
	}
	root, base := t.TempDir(), t.TempDir()
	seed := base + "/app.git"
	git := func(dir string, args ...string) string {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %s", args, out)
		}
		return strings.TrimSpace(string(out))
	}
	git(base, "init", "-b", "trunk", seed)
	if err := os.WriteFile(seed+"/note", []byte("private fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	git(seed, "add", "note")
	git(seed, "-c", "user.name=Test", "-c", "user.email=t@example.invalid", "commit", "-m", "seed")
	backend := &cgi.Handler{Path: "/usr/bin/git", Args: []string{"http-backend"},
		Env: []string{"GIT_PROJECT_ROOT=" + base, "GIT_HTTP_EXPORT_ALL=1"}}
	peer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			t.Error("credentials on plain HTTP")
		}
		if strings.HasPrefix(r.URL.Path, "/denied/") {
			w.WriteHeader(401)
			return
		}
		backend.ServeHTTP(w, r)
	}))
	defer peer.Close()
	secure := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, password, ok := r.BasicAuth()
		if !ok {
			w.Header().Set("WWW-Authenticate", `Basic realm="fixture"`)
			w.WriteHeader(401)
			return
		}
		if user != "alice" || password != "synthetic" {
			t.Error("wrong credential")
			w.WriteHeader(403)
			return
		}
		backend.ServeHTTP(w, r)
	}))
	defer secure.Close()
	for file, value := range map[string]string{
		"ca.pem":              string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: secure.Certificate().Raw})),
		".gitconfig":          "[user]\nname = Global\nemail = global@example.invalid\n[credential]\nhelper = store\n",
		".git-credentials":    strings.Replace(secure.URL, "://", "://alice:synthetic@", 1) + "\n",
		"git-identities.json": `{"profiles":[{"id":"work","userName":"Work","userEmail":"work@example.invalid"}]}`,
	} {
		if err := os.WriteFile(profile+"/"+file, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	token := strings.Repeat("x", 40)
	startNative(t, root, profile, token, "HOME="+profile, "XDG_CONFIG_HOME="+profile,
		"OPENCHAMBER_DATA_DIR="+profile, "GIT_CONFIG_NOSYSTEM=1", "SSL_CERT_FILE="+profile+"/ca.pem", "PATH=")
	clone := func(source, dest string, confirmed bool, status int, identity ...string) syncMap {
		t.Helper()
		input := syncMap{"remoteUrl": source, "destinationPath": dest, "unverifiedConfirmed": confirmed}
		if len(identity) > 0 {
			input["gitIdentityId"] = identity[0]
		}
		body := syncJSON(input)
		req, err := http.NewRequest("POST", nativeBase+"/api/fs/clone", bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		req.Header.Set("Content-Type", "application/json")
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var reply syncMap
		if err := json.NewDecoder(res.Body).Decode(&reply); err != nil || res.StatusCode != status {
			t.Fatalf("%s: %v %d %v", source, err, res.StatusCode, reply)
		}
		return reply
	}
	url := peer.URL + "/app.git"
	clone(url, root, false, 409)
	clone("https://name:password@example.invalid/app", root, true, 400)
	clone("http://example.invalid/app", root, true, 400)
	clone(url, base+"/outside", true, 403)
	clone(url, root, true, 400, "unknown")
	clone(peer.URL+"/denied/app.git", root, true, 500)
	clone(peer.URL+"/missing.git", root, true, 500)
	if entries, err := os.ReadDir(root); err != nil || len(entries) != 0 {
		t.Fatalf("failed clone left files: %v %v", entries, err)
	}
	target := root + "/app"
	reply := clone(url, root, true, 200)
	if reply["path"] != target || reply["success"] != true ||
		git(target, "remote", "get-url", "origin") != url ||
		git(target, "branch", "--show-current") != "trunk" ||
		git(target, "rev-parse", "HEAD") != git(seed, "rev-parse", "HEAD") ||
		git(target, "status", "--porcelain") != "" {
		t.Fatalf("invalid checkout: %v", reply)
	}
	clone(url, root+"/", true, 409)
	if err := os.WriteFile(root+"/kept", []byte("existing"), 0600); err != nil {
		t.Fatal(err)
	}
	clone(url, root+"/kept", true, 409)
	if data, err := os.ReadFile(root + "/kept"); err != nil || string(data) != "existing" {
		t.Fatalf("clone replaced existing file: %q %v", data, err)
	}
	clone(target, root+"/local", true, 200)
	if git(root+"/local", "rev-parse", "HEAD") != git(seed, "rev-parse", "HEAD") {
		t.Fatal("local clone lost the source commit")
	}
	clone(strings.Replace(url, "127.0.0.1", "localhost", 1), root+"/work", true, 200, "work")
	clone(secure.URL+"/app.git", root+"/global", true, 200, "global")
	for dest, name := range map[string]string{"work": "Work", "global": "Global"} {
		dir := root + "/" + dest
		if git(dir, "config", "--local", "user.name") != name ||
			git(dir, "config", "--local", "user.email") != dest+"@example.invalid" {
			t.Fatalf("wrong author for %s", dest)
		}
	}
	for _, host := range []string{"127.0.0.2", "::1"} {
		t.Run(host, func(t *testing.T) {
			listener, err := net.Listen("tcp", net.JoinHostPort(host, "0"))
			if err != nil {
				t.Skipf("loopback unavailable: %v", err)
			}
			server := &http.Server{Handler: backend}
			go server.Serve(listener)
			defer server.Close()
			clone("http://"+listener.Addr().String()+"/app.git", root+"/other-"+host, true, 200)
		})
	}
}
