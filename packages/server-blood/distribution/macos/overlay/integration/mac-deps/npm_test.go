package main

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

func release(work, version string, damage, silent bool) metadata {
	tree := work + "/pack/" + version + "/package"
	entries := map[string][]byte{"bin/openchamber-server": read(work + "/launcher"), "libexec/server": read(work + "/standin"), "libexec/npm-owner": read(work + "/npm-owner"), "dist/index.html": []byte(version), "package.json": []byte(`{"name":"@openchamber/native","version":"` + version + `"}`)}
	if silent {
		entries["libexec/server"] = []byte("#!/bin/sh\nexec sleep 87654\n")
	}
	if !sim {
		entries["libexec/version"] = []byte(version + "\n")
		entries["libexec/discover.sh"] = read("../startup-discovery/discover.sh")
	}
	var sums strings.Builder
	for name, data := range entries {
		if strings.HasPrefix(name, "libexec/") {
			fmt.Fprintf(&sums, "%s  %s\n", sha(data), name)
		}
	}
	entries["SHA256SUMS"] = []byte(sums.String())
	if damage {
		entries["libexec/server"] = []byte("damaged")
	}
	var body bytes.Buffer
	gz := get(gzip.NewWriterLevel(&body, gzip.BestSpeed))
	w := tar.NewWriter(gz)
	for name, data := range entries {
		put(tree+"/"+name, data, 0755)
		check(w.WriteHeader(&tar.Header{Name: "package/" + name, Mode: 0755, Size: int64(len(data))}))
		get(w.Write(data))
	}
	check(w.Close())
	check(gz.Close())
	path := work + "/" + version + ".tgz"
	put(path, body.Bytes(), 0600)
	return metadata{"version": version, "file": path, "sha256": sha(body.Bytes())}
}

func TestNpmOwner(t *testing.T) {
	stage := os.Getenv("OC_NPM_STAGE")
	if stage == "" {
		t.Skip("requires isolated npm owner and stand-in")
	}
	work := stage + "/run"
	root, profile, project := work+"/installation", work+"/profile", work+"/project"
	for _, path := range []string{root, profile, project} {
		check(os.Mkdir(path, 0700))
	}
	const settings = `{"serverUpdateChannel":"stable","pwaAppName":"Garden"}`
	put(profile+"/settings.json", []byte(settings), 0600)
	token := localToken()
	marker, current := profile+"/update-install.failed", root+"/current"
	const inside = "/lib/node_modules/@openchamber/native"
	launcher := current + inside + "/bin/openchamber-server"
	env := []string{"PATH=/usr/bin:/bin", "HOME=" + work, "LC_ALL=xx_XX.UTF-8", "OPENCHAMBER_LOCAL_PROFILE=" + profile, "OPENCHAMBER_LOCAL_DIST=" + current + inside + "/dist"}
	release(stage, "1.0.0", false, false)
	pins := []metadata{release(stage, "1.1.0", false, false), release(stage, "1.2.0", true, false), release(stage, "1.3.0", false, false), release(stage, "1.4.0", false, true)}
	pins[2]["sha256"] = strings.Repeat("0", 64)
	prefix := root + "/release-first"
	check(os.MkdirAll(prefix+inside, 0700))
	check(os.CopyFS(prefix+inside, os.DirFS(stage+"/pack/1.0.0/package")))
	check(os.Symlink(prefix, current))
	config := func(mode string) {
		check(os.WriteFile(root+"/owner.json", get(json.Marshal(metadata{"mode": mode, "releases": pins})), 0600))
	}
	config("cli")
	pair := get(syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_STREAM, 0))
	ours, theirs := os.NewFile(uintptr(pair[0]), "ours"), os.NewFile(uintptr(pair[1]), "theirs")
	get(ours.Write([]byte("1")))
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	outsider := exec.CommandContext(ctx, "bash", "-c", `"$1" --port 0 & wait $!`, "sh", launcher)
	outsider.ExtraFiles = []*os.File{theirs}
	outsider.Env = append(env, "OPENCHAMBER_LOCAL_TOKEN="+token, "OPENCHAMBER_UPDATE_OWNER=1", "OPENCHAMBER_VERSION=1.0.0")
	output, _ := outsider.CombinedOutput()
	ours.Close()
	theirs.Close()
	need(outsider.ProcessState.ExitCode() == 78 && !bytes.Contains(output, []byte("Listening")), "accepted unrelated channel")

	start := func() localServer { return launch(t, launcher, project, env, token) }
	config("foreground")
	host := start()
	type reply struct {
		CurrentVersion, Profile, Dist string
		Mode, Sent, PID               int
	}
	ask := func() reply { return decode[reply](host.response("/", 200, true, nil)) }
	install := func(version string) int {
		return decode[reply](host.response("/install/@openchamber/native@"+version, 200, true, []byte{})).Sent
	}
	need(ask().Mode == 3 && install("1.1.0") == 0 && !exists(marker), "foreground installed a release")
	host.stop(syscall.SIGTERM)
	config("cli")
	host = start()
	selected := func() string { return get(filepath.EvalSymlinks(current)) }
	intact := func(version string) reply {
		now := ask()
		need(string(read(profile+"/settings.json")) == settings && now.Profile == profile, "profile changed")
		path := selected() + inside
		need(decode[metadata](read(path + "/package.json"))["version"] == version && now.CurrentVersion == version && now.Dist == path+"/dist", "incorrect selected release")
		return now
	}
	releases := func() []string { return get(filepath.Glob(root + "/release-*")) }
	original := intact("1.0.0")
	need(install("1.9.9") == 0 && install("1.1.0;x") == 0 && slices.Equal(releases(), []string{prefix}), "unpinned release")
	installers := func() int {
		for pid, row := range processes(root) {
			if strings.Contains(row.command, "./package.tgz") {
				return pid
			}
		}
		return 0
	}
	alive := func(pid int) bool {
		out, _ := exec.Command("ps", "-o", "stat=", "-p", strconv.Itoa(pid)).Output()
		state := strings.TrimSpace(string(out))
		return state != "" && !strings.HasPrefix(state, "Z")
	}
	failed := func() {
		until(time.Minute, "failure not reported", func() bool { return exists(marker) && slices.Equal(releases(), []string{prefix}) && installers() == 0 })
		need(intact("1.0.0").PID == original.PID, "failed install restarted server")
	}
	need(install("1.3.0") == 1, "forged request")
	failed()
	pause := func() int {
		need(install("1.1.0") == 1, "install not accepted")
		var pid int
		until(time.Minute, "npm not started", func() bool { pid = installers(); return pid != 0 })
		check(syscall.Kill(pid, syscall.SIGSTOP))
		return pid
	}
	npm := pause()
	if sim {
		seen := read(fmt.Sprintf("/proc/%d/environ", npm))
		need(!bytes.Contains(seen, []byte(token)) && bytes.Contains(seen, []byte("HOME="+root+"/release-")), "npm environment")
	}
	need(install("1.1.0") == 0 && ask().PID == original.PID, "parallel installer")
	check(syscall.Kill(npm, syscall.SIGKILL))
	failed()
	need(!alive(npm), "npm survived")
	reaches := func(pid int) reply {
		until(time.Minute, "release did not start", func() bool {
			res, err := host.request("/", true, nil)
			if err != nil {
				return false
			}
			defer res.Body.Close()
			var now reply
			return json.NewDecoder(res.Body).Decode(&now) == nil && now.CurrentVersion == "1.1.0" && now.PID != pid && selected() != prefix
		})
		return intact("1.1.0")
	}
	need(install("1.1.0") == 1, "update refused")
	now := reaches(original.PID)
	need(!alive(original.PID) && !exists(marker) && installers() == 0, "incomplete restart")
	updated := releases()
	need(install("1.2.0") == 1, "damaged request")
	until(time.Minute, "damaged release not reported", func() bool { return exists(marker) })
	back := reaches(now.PID)
	need(slices.Equal(releases(), updated) && !alive(now.PID), "rollback")
	npm = pause()
	host.stop(syscall.SIGTERM)
	need(!alive(npm) && !alive(back.PID) && slices.Equal(releases(), updated), "stop left installer")
	cleanup := func() {
		for _, path := range releases() {
			if !slices.Contains(updated, path) {
				check(os.RemoveAll(path))
			}
		}
	}
	host = start()
	now = intact("1.1.0")
	npm = pause()
	host.stop(syscall.SIGKILL)
	until(10*time.Second, "orphan after owner loss", func() bool { return !alive(now.PID) && !alive(npm) })
	cleanup()
	host = start()
	need(install("1.4.0") == 1, "silent release refused")
	var lost int
	until(time.Minute, "silent server missing", func() bool {
		for pid, row := range processes("") {
			if row.command == "sleep 87654" {
				lost = pid
				return true
			}
		}
		return false
	})
	host.stop(syscall.SIGKILL)
	until(40*time.Second, "unattached server survived", func() bool { return !alive(lost) })
	cleanup()
	host = start()
	intact("1.1.0")
	host.stop(syscall.SIGTERM)
	config("container")
	host = start()
	now = ask()
	old := selected()
	need(now.Mode == 2 && install("1.1.0") == 1, "container installation")
	until(time.Minute, "release not selected", func() bool { return selected() != old })
	need(ask().PID == now.PID, "container switched early")
	host.stop(syscall.SIGTERM)
	host = start()
	intact("1.1.0")
	host.stop(syscall.SIGTERM)
}
