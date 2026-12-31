package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
)

func TestWindowsTransportPrograms(t *testing.T) {
	if runtime.GOOS == "windows" {
		tools, ok := transportPrograms(false)
		if !ok || !filepath.IsAbs(tools.ssh) || !strings.HasSuffix(tools.ssh, `\System32\OpenSSH\ssh.exe`) {
			t.Fatal("Windows system directory unavailable", tools)
		}
	}
	t.Setenv("PATH", ".")
	t.Setenv("GIT_BINARY", `.\git.exe`)
	t.Setenv("GIT_CONFIG_GLOBAL", `.\config`)
	const system = `D:\Windows`
	const git = `E:\Program Files\Git\`
	tools, ok := windowsPrograms(system, git, true)
	if !ok || tools.git != git+`cmd\git.exe` || tools.dir != `D:\` ||
		tools.path != `PATH=D:\Windows\System32;D:\Windows` {
		t.Fatal(tools)
	}
	cmd := tools.credentialCommand(context.Background())
	if !slices.Contains(cmd.Env, "GIT_ASKPASS=") || slices.Contains(cmd.Env, `GIT_CONFIG_GLOBAL=.\config`) {
		t.Fatal("credential prompt or checkout override enabled")
	}
	ssh, ok := windowsPrograms(system, "", false)
	if !ok || ssh.ssh != `D:\Windows\System32\OpenSSH\ssh.exe` {
		t.Fatal("SSH should work without Git", ssh)
	}
	for _, root := range []string{"", ".", `C:Git`, `\\server\share`, `D:\`, `C:\Windows;.`} {
		if _, ok := windowsPrograms(root, git, false); ok {
			t.Fatal("accepted SSH root", root)
		}
		if _, ok := windowsPrograms(system, root, true); ok {
			t.Fatal("accepted Git root", root)
		}
	}
}

func TestCloneSSHIdentity(t *testing.T) {
	const endpoint = "ssh://git@example.invalid/project.git"
	keys := []string{"/home/test/.ssh/clé privée"}
	rejected := []string{"", "relative", `C:relative`, `\\server\share\key`}
	if runtime.GOOS == "windows" {
		keys = []string{`D:\Users\Test Name\.ssh\clé privée`, `D:/Users/Test Name/.ssh/clé privée`}
		rejected = append(rejected, "/rooted", `\rooted`, `\\.\pipe\key`)
	}
	for _, key := range keys {
		cmd := cloneSSHCommand(context.Background(), endpoint, key, "")
		if cmd == nil {
			t.Fatalf("rejected local identity %q", key)
		}
		i := slices.Index(cmd.Args, "-i")
		if i < 0 || i+1 >= len(cmd.Args) || cmd.Args[i+1] != key {
			t.Fatalf("identity changed: %q", cmd.Args)
		}
	}
	for _, key := range rejected {
		if cloneSSHCommand(context.Background(), endpoint, key, "") != nil {
			t.Fatalf("accepted identity %q", key)
		}
	}
}

func TestPOSIXTransportCredential(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("POSIX Git")
	}
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", home)
	t.Setenv("GIT_CONFIG_NOSYSTEM", "1")
	t.Setenv("GIT_CONFIG_GLOBAL", "/dev/null")
	t.Setenv("PATH", ".")
	if err := os.WriteFile(filepath.Join(home, ".gitconfig"), []byte("[credential]\n\thelper = store\n"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".git-credentials"), []byte("https://fixture:example@example.invalid\n"), 0600); err != nil {
		t.Fatal(err)
	}
	tools, ok := transportPrograms(true)
	if !ok || tools.ssh != "/usr/bin/ssh" {
		t.Fatal(tools)
	}
	cmd := tools.credentialCommand(context.Background())
	cmd.Stdin = strings.NewReader("protocol=https\nhost=example.invalid\n\n")
	out, err := cmd.Output()
	if err != nil || !strings.Contains(string(out), "username=fixture\n") {
		t.Fatal("isolated credential lookup failed", err)
	}
}
