package transfer

import (
	"os/exec"
	"strings"
	"testing"
)

func TestLocalObjectsOnly(t *testing.T) {
	dir, remote := t.TempDir(), t.TempDir()
	run := func(path string, args ...string) string {
		t.Helper()
		cmd := exec.Command("/usr/bin/git", args...)
		cmd.Dir = path
		cmd.Env = []string{"PATH=/usr/bin:/bin", "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null", "GIT_ALLOW_PROTOCOL=file"}
		cmd.Stdin = strings.NewReader("private blob")
		out, err := cmd.Output()
		if err != nil {
			t.Fatalf("%v: %v", args, err)
		}
		return string(out)
	}
	run(remote, "init", "--bare", "--template=")
	run(remote, "config", "uploadpack.allowAnySHA1InWant", "true")
	id := strings.TrimSpace(run(remote, "hash-object", "-w", "--stdin"))
	run(dir, "init", "--template=")
	run(dir, "remote", "add", "origin", remote)
	run(dir, "config", "remote.origin.promisor", "true")
	j := job{ctx: t.Context()}
	if _, err := j.git(dir, nil, "cat-file", "blob", id); err == nil {
		t.Fatal("transfer fetched a missing object")
	}
	if got := run(dir, "cat-file", "blob", id); got != "private blob" {
		t.Fatal("ordinary Git could not fetch the promised object")
	}
	if got, err := j.git(dir, nil, "cat-file", "blob", id); err != nil || string(got) != "private blob" {
		t.Fatalf("transfer could not read the local object: %v", err)
	}
}
