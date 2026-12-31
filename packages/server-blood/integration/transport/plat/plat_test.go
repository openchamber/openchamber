package plat

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func open(t *testing.T, path string) *os.File {
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { f.Close() })
	return f
}

func TestRootFollowsThePin(t *testing.T) {
	base := t.TempDir()
	path := filepath.Join(base, "a")
	if os.Mkdir(path, 0700) != nil || os.WriteFile(filepath.Join(path, "mine"), nil, 0600) != nil {
		t.Fatal("setup")
	}
	dir := open(t, path)
	check := func() {
		root, err := Root(int(dir.Fd()))
		if err != nil {
			t.Fatal(err)
		}
		defer root.Close()
		if _, err = root.Lstat("mine"); err != nil {
			t.Fatal(err)
		}
	}
	check()
	if os.Rename(path, filepath.Join(base, "b")) != nil || os.Mkdir(path, 0700) != nil {
		t.Fatal("replace")
	}
	check()
}

func TestFilesStayRelative(t *testing.T) {
	dir := open(t, t.TempDir())
	f, err := Temp(dir, ".x-")
	if err != nil || filepath.Base(f.Name()) != f.Name() {
		t.Fatal(err)
	}
	info, _ := f.Stat()
	f.Close()
	if info.Mode().Perm() != 0600 || Link(dir, f.Name(), "done") != nil || Link(dir, f.Name(), "done") == nil {
		t.Fatal("exclusive publication")
	}
	st, err := Stat(dir, "done")
	if err != nil || !Regular(st) || Modified(st) != info.ModTime().UnixMilli() {
		t.Fatal(err)
	}
	if _, err = Stat(dir, "absent"); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

func TestDepartedBehindUnreadData(t *testing.T) {
	pair, err := syscall.Socketpair(syscall.AF_UNIX, syscall.SOCK_STREAM, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.Close(pair[0])
	syscall.Write(pair[1], []byte("x"))
	if Departed(pair[0]) {
		t.Fatal("live peer")
	}
	syscall.Close(pair[1])
	if !Departed(pair[0]) {
		t.Fatal("closed peer")
	}
}
