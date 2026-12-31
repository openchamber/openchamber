// Build on the release host. The standalone installer needs no compiler or npm.
package main

import (
	"archive/tar"
	"compress/gzip"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

const pkg = "lib/node_modules/@openchamber/native"

func npm(prefix, action, name string) error {
	home, err := os.MkdirTemp("", "npm-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(home)
	cmd := exec.Command("/usr/bin/npm", action, "-g", "--prefix", prefix, "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--update-notifier=false", name)
	cmd.Dir = home
	cmd.Env = []string{"HOME=" + home, "PATH=/usr/bin:/bin", "npm_config_userconfig=/dev/null", "npm_config_globalconfig=" + home + "/npmrc"}
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

func checkRuntime(root string) error {
	var loader string
	switch runtime.GOARCH {
	case "amd64":
		loader = "/lib64/ld-linux-x86-64.so.2"
	case "arm64":
		loader = "/lib/ld-linux-aarch64.so.1"
	default:
		return fmt.Errorf("this archive requires Linux x64 or arm64")
	}
	for _, name := range []string{loader, "/bin/sh", "/usr/bin/sha256sum", root + "/bin/openchamber-server"} {
		if err := syscall.Access(name, 1); err != nil {
			return fmt.Errorf("launcher requires %s: %w", name, err)
		}
	}
	cmd := exec.Command("/usr/bin/sha256sum", "--strict", "--quiet", "-c", "SHA256SUMS")
	cmd.Dir = root
	cmd.Env = []string{}
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		return err
	}
	for _, binary := range []string{"bin/openchamber", "libexec/server", "libexec/npm-owner", "libexec/oc-workflow-vm", "lib/liboc_asr.so"} {
		if binary == "libexec/oc-workflow-vm" || binary == "lib/liboc_asr.so" {
			if _, err := os.Stat(root + "/" + binary); os.IsNotExist(err) {
				continue
			}
		}
		cmd := exec.Command(loader, "--inhibit-cache", "--library-path", root+"/lib", "--list", root+"/"+binary)
		cmd.Env = []string{}
		out, err := cmd.CombinedOutput()
		if err != nil {
			return fmt.Errorf("Incompatible Linux dependencies for %s: %s", binary, out)
		}
		for line := range strings.SplitSeq(string(out), "\n") {
			name, location, ok := strings.Cut(strings.TrimSpace(line), " => ")
			if !ok {
				continue
			}
			switch name {
			case "libc.so.6", "libm.so.6", "libpthread.so.0", "libdl.so.2", "librt.so.1", "libresolv.so.2":
				continue
			}
			end := strings.LastIndex(location, " (")
			if end < 0 {
				return fmt.Errorf("unexpected loader output: %s", line)
			}
			path, err := filepath.EvalSymlinks(location[:end])
			if err != nil || path != root+"/lib/"+name {
				return fmt.Errorf("expected bundled %s for %s, got %s", name, binary, location)
			}
		}
	}
	return nil
}

func unpack(root string, snapshot io.Reader) error {
	stream, err := gzip.NewReader(snapshot)
	if err != nil {
		return err
	}
	defer stream.Close()
	reader := tar.NewReader(stream)
	for {
		entry, err := reader.Next()
		if err == io.EOF {
			_, err = io.Copy(io.Discard, stream)
			return err
		}
		if err != nil {
			return err
		}
		if !filepath.IsLocal(entry.Name) || strings.Contains("/"+entry.Name+"/", "/../") {
			return fmt.Errorf("invalid OFF path %q", entry.Name)
		}
		path := filepath.Join(root, entry.Name)
		switch entry.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(path, 0700); err != nil {
				return err
			}
		case tar.TypeReg:
			mode := os.FileMode(0600)
			if entry.Mode&0111 != 0 {
				mode = 0700
			}
			file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
			if err != nil {
				return err
			}
			_, err = io.Copy(file, reader)
			closeErr := file.Close()
			if err != nil {
				return err
			}
			if closeErr != nil {
				return closeErr
			}
		default:
			return fmt.Errorf("unexpected OFF entry %q", entry.Name)
		}
	}
}

func manifest(release string) error {
	path := release + "/" + pkg
	if real, err := filepath.EvalSymlinks(path); err != nil || real != path {
		return fmt.Errorf("expected local package directory")
	}
	data, err := os.ReadFile(path + "/package.json")
	if err != nil {
		return err
	}
	var info map[string]any
	if json.Unmarshal(data, &info) != nil || info["name"] != "@openchamber/native" || info["private"] != true {
		return fmt.Errorf("expected private native package")
	}
	return nil
}

func install(root, archive, digest string, standalone bool) (err error) {
	if strings.ContainsAny(root, ":;$\n") {
		return fmt.Errorf("unsupported loader path")
	}
	if err = os.Mkdir(root, 0700); err != nil {
		return err
	}
	defer func() {
		if err != nil {
			os.RemoveAll(root)
		}
	}()
	release := root
	if !standalone {
		release, err = os.MkdirTemp(root, "release-")
		if err != nil {
			return err
		}
	}
	source, err := os.Open(archive)
	if err != nil {
		return err
	}
	defer source.Close()
	snapshot, err := os.OpenFile(release+"/package.tgz", os.O_CREATE|os.O_EXCL|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer snapshot.Close()
	hash := sha256.New()
	if _, err = io.Copy(io.MultiWriter(snapshot, hash), source); err != nil {
		return err
	}
	if fmt.Sprintf("%x", hash.Sum(nil)) != digest {
		return fmt.Errorf("package digest mismatch")
	}
	if standalone {
		if _, err = snapshot.Seek(0, 0); err != nil {
			return err
		}
		if err = unpack(root, snapshot); err != nil {
			return err
		}
		if err = os.Remove(snapshot.Name()); err != nil {
			return err
		}
		return checkRuntime(root)
	}
	if err = npm(release, "install", snapshot.Name()); err != nil {
		return err
	}
	if err = os.Remove(snapshot.Name()); err != nil {
		return err
	}
	if err = manifest(release); err != nil {
		return err
	}
	if err = checkRuntime(release + "/" + pkg); err != nil {
		return err
	}
	if err = os.WriteFile(root+"/owner.json", []byte(`{"mode":"cli","releases":[]}`), 0600); err != nil {
		return err
	}
	return os.Symlink(release, root+"/current")
}

func uninstall(root string) error {
	current := root + "/current"
	config := root + "/owner.json"
	selected, err := filepath.EvalSymlinks(current)
	if err != nil {
		return err
	}
	if _, err = os.Readlink(current); err != nil {
		return err
	}
	if info, err := os.Lstat(config); err != nil || !info.Mode().IsRegular() {
		return fmt.Errorf("expected private CLI installation")
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		return err
	}
	releases := []string{}
	found := false
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), "release-") {
			path := root + "/" + entry.Name()
			if path == selected {
				found = true
			} else {
				releases = append(releases, path)
			}
		}
	}
	if !found {
		return fmt.Errorf("unknown selected release")
	}
	releases = append(releases, selected)
	for _, path := range append([]string{root}, releases...) {
		info, err := os.Lstat(path)
		if err != nil || !info.IsDir() || info.Mode()&0077 != 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Getuid()) {
			return fmt.Errorf("expected private directory %s", path)
		}
		if path != root {
			if err := manifest(path); err != nil {
				return err
			}
		}
	}
	processes, err := os.ReadDir("/proc")
	if err != nil {
		return err
	}
	for _, process := range processes {
		exe, _ := os.Readlink("/proc/" + process.Name() + "/exe")
		if strings.HasPrefix(exe, root+"/") {
			return fmt.Errorf("stop the installed service first")
		}
	}
	for _, release := range releases {
		if err := npm(release, "uninstall", "@openchamber/native"); err != nil {
			return err
		}
		for _, name := range []string{"bin", "lib/node_modules/@openchamber", "lib/node_modules", "lib", "."} {
			if err := syscall.Rmdir(filepath.Join(release, name)); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
	}
	if err := os.Remove(current); err != nil {
		return err
	}
	if err := os.Remove(config); err != nil {
		return err
	}
	return syscall.Rmdir(root)
}

func run(args []string) error {
	if len(args) >= 2 {
		root := args[0]
		parent, err := filepath.EvalSymlinks(filepath.Dir(root))
		if err != nil || !filepath.IsAbs(root) || filepath.Join(parent, filepath.Base(root)) != root || root == "/" {
			return fmt.Errorf("use an absolute prefix without symlinks")
		}
		if len(args) == 2 && args[1] == "uninstall" {
			return uninstall(root)
		}
		if len(args) == 4 && (args[1] == "unpack" || args[1] == "install") {
			return install(root, args[2], args[3], args[1] == "unpack")
		}
	}
	return fmt.Errorf("usage: private PREFIX {install|unpack} ARCHIVE SHA256 or private PREFIX uninstall")
}

func main() {
	syscall.Umask(0077)
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
