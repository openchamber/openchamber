package main

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

func TestPortable(t *testing.T) {
	const base = "/tmp/opencode"
	cwd, _ := os.Getwd()
	if cwd != base || os.Getenv("HOME") != base || os.Getenv("ARCHIVE_SHA256") == "" {
		t.Fatal("requires disposable OFF namespace")
	}
	for _, name := range []string{"/usr/bin/npm", "/usr/bin/node"} {
		if _, err := os.Stat(name); !os.IsNotExist(err) {
			t.Fatal(name)
		}
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	root := base + "/Приватна інсталяція"
	must(install(root, "/archive", os.Getenv("ARCHIVE_SHA256"), true))
	info, err := os.Stat(root)
	must(err)
	if info.Mode().Perm() != 0700 {
		t.Fatal(info.Mode())
	}
	if _, err := os.Stat(root + "/package.tgz"); !os.IsNotExist(err) {
		t.Fatal("snapshot left behind")
	}
	project := base + "/project"
	must(os.Mkdir(project, 0700))
	profile, err := os.MkdirTemp(base, "oc-profile-")
	must(err)
	var token [32]byte
	rand.Read(token[:])
	env := []string{"PATH=", "HOME=" + base, "OPENCHAMBER_LOCAL_DIRECTORY=" + project, "OPENCHAMBER_LOCAL_PROFILE=" + profile, fmt.Sprintf("OPENCHAMBER_LOCAL_TOKEN=%x", token), "OPENCHAMBER_DATA_DIR=" + profile, "OPENCHAMBER_LOCAL_DIST=" + root + "/dist"}
	cli := root + "/bin/openchamber"
	command := func(action string) map[string]any {
		ctx, cancel := context.WithTimeout(t.Context(), 45*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, cli, action, "--port", "31471", "--json")
		cmd.Env = env
		cmd.Dir = project
		out, err := cmd.Output()
		must(err)
		var reply map[string]any
		must(json.Unmarshal(out, &reply))
		return reply
	}
	func() {
		pid := command("start")["pid"]
		defer func() {
			if command("stop")["stoppedCount"] != float64(1) {
				t.Error("stop")
			}
		}()
		exe, err := os.Readlink(fmt.Sprintf("/proc/%v/exe", pid))
		must(err)
		if exe != root+"/libexec/server" {
			t.Fatal(exe)
		}
		client := http.Client{Timeout: 5 * time.Second}
		res, err := client.Get("http://127.0.0.1:31471/health")
		must(err)
		defer res.Body.Close()
		var health map[string]any
		must(json.NewDecoder(res.Body).Decode(&health))
		if res.StatusCode != 200 || health["runtime"] != "blood" {
			t.Fatal("Blood health")
		}
	}()
	if command("status")["state"] != "stopped" {
		t.Fatal("status")
	}
	must(os.Remove(root + "/lib/libcrypto.so.3"))
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, root+"/bin/openchamber-server", "--port", "0")
	cmd.Env = env
	cmd.Dir = project
	if out, err := cmd.CombinedOutput(); err == nil || !strings.Contains(string(out), "libcrypto.so.3") {
		t.Fatal("missing bundled library")
	}

	// A valid receipt cannot make a foreign ELF load on this host.
	file, err := os.CreateTemp(base, "incompatible-")
	must(err)
	hash := sha256.New()
	gz := gzip.NewWriter(io.MultiWriter(file, hash))
	archive := tar.NewWriter(gz)
	for _, name := range []string{"bin", "libexec"} {
		must(archive.WriteHeader(&tar.Header{Name: name, Typeflag: tar.TypeDir, Mode: 0700}))
	}
	add := func(name string, data []byte) {
		must(archive.WriteHeader(&tar.Header{Name: name, Mode: 0700, Size: int64(len(data))}))
		_, err := archive.Write(data)
		must(err)
	}
	for _, name := range []string{"bin/openchamber", "bin/openchamber-server"} {
		data, err := os.ReadFile(root + "/" + name)
		must(err)
		add(name, data)
	}
	image, err := os.ReadFile(cli)
	must(err)
	if image[18] == 183 {
		image[18] = 62
	} else {
		image[18] = 183
	}
	add("libexec/server", image)
	add("SHA256SUMS", fmt.Appendf(nil, "%x  libexec/server\n", sha256.Sum256(image)))
	must(archive.Close())
	must(gz.Close())
	must(file.Close())
	bad := base + "/Несумісна версія"
	err = install(bad, file.Name(), fmt.Sprintf("%x", hash.Sum(nil)), true)
	if err == nil || !strings.Contains(err.Error(), "Incompatible Linux dependencies for libexec/server") {
		t.Fatal(err)
	}
	if _, err := os.Stat(bad); !os.IsNotExist(err) {
		t.Fatal("incomplete prefix")
	}
}
