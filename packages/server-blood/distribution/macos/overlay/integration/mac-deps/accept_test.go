package main

import (
	"debug/macho"
	"os"
	"path/filepath"
	"testing"
)

func TestKit(t *testing.T) {
	reject := func(fn func()) {
		t.Helper()
		defer func() {
			if recover() == nil {
				t.Fatal("unexpected acceptance")
			}
		}()
		fn()
	}
	root := get(filepath.EvalSymlinks(t.TempDir()))
	lock := root + "/receipt.json"
	put(lock, []byte(`{"libraries":{},"sha256":{}}`), 0600)
	reject(func() { verify(root, lock, "invalid") })
	reject(func() { verify(root, lock, sha(read(lock))) })
	check(os.Symlink(lock, root+"/alias"))
	reject(func() { regular(root + "/alias") })
	images := map[string]image{}
	for _, name := range direct {
		file := "lib" + name + ".dylib"
		images[file] = image{kind: macho.TypeDylib, id: "@rpath/" + file, current: 1 << 16, compat: 1 << 16, deps: map[string]uint32{}}
	}
	name := "libsherpa-onnx-c-api.dylib"
	checkLibrary(name, images[name], library{"2.0.4", "1.0.0", "1.0.0"})
	for _, meta := range []library{{"2.0.3", "1.0.0", "1.0.0"}, {"2.0.4", "2.0.3", "1.0.0"}, {"2.0.4", "1.0.0", "2.0.3"}} {
		reject(func() { checkLibrary(name, images[name], meta) })
	}
	deps := images["liboc_kokoro.dylib"].deps
	for _, dep := range []string{"@rpath/missing.dylib", "/opt/libgit2.dylib", "@loader_path/../libgit2.dylib", "@loader_path/libgit2.dylib"} {
		deps[dep] = 1<<16 + 1
		reject(func() { closure(images) })
		clear(deps)
	}
	deps["@loader_path/libgit2.dylib"] = 1 << 16
	closure(images)
}

func TestArchitecture(t *testing.T) {
	dir := "../../node_modules/"
	if root := os.Getenv("OC_CORE_MODULES"); root != "" {
		dir = root + "/"
	}
	right, wrong := dir+pty, filepath.Dir(dir+pty)+"/librust_pty.dylib"
	if appleArch == "x86_64" {
		right, wrong = wrong, right
	}
	im := inspect(read(right))
	_, ok := im.deps["/usr/lib/libSystem.B.dylib"]
	need(ok && im.current == 0 && im.compat == 0, "unexpected bun-pty ABI")
	other := read(wrong)
	defer func() {
		if recover() == nil {
			t.Fatal("accepted other architecture")
		}
	}()
	inspect(other)
}
