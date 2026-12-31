package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

func assemble(tree, out, bun string) {
	check(os.Mkdir(out, 0700))
	server := out + "/packages/server-blood"
	var images []string
	place := func(source, dest string, mode os.FileMode) {
		need(get(os.Lstat(source)).Mode().IsRegular(), "expected regular file: "+source)
		put(dest, read(source), mode)
	}
	for name, source := range map[string]string{"server": tree + "/main-server", "oc-workflow-vm": tree + "/oc-workflow-vm", "npm-owner": tree + "/npm-owner", "owner-bun": bun} {
		path := out + "/libexec/" + name
		place(source, path, 0755)
		if name != "owner-bun" {
			images = append(images, path)
		}
	}
	for _, name := range strings.Fields("managed owner-bun live-noexec.dylib registration.dylib core.node") {
		mode := os.FileMode(0755)
		if name == "managed" || name == "owner-bun" {
			mode = 0500
		}
		place(tree+"/"+name, server+"/"+name, mode)
		images = append(images, server+"/"+name)
	}
	libs := map[string]bool{}
	for _, path := range get(filepath.Glob(tree + "/lib/*.dylib")) {
		name := filepath.Base(path)
		dest := out + "/lib/" + name
		place(path, dest, 0755)
		libs[name] = true
		images = append(images, dest)
	}
	need(string(read(tree+"/load.cjs")) == "require('./core.node');\n", "Core preload")
	place(tree+"/load.cjs", server+"/load.cjs", 0444)
	modules := server + "/node_modules"
	check(os.Rename(tree+"/node_modules", modules))
	checkCore(modules)
	for _, dir := range []string{"dist", "data", "built-in-extensions"} {
		dest := out + "/" + dir
		if dir == "built-in-extensions" {
			dest = out + "/server/" + dir
		}
		check(os.CopyFS(dest, os.DirFS(tree+"/"+dir)))
	}
	for _, path := range images {
		run("codesign", "--verify", "--strict", path)
		var crypto []string
		for dep := range inspect(read(path)).deps {
			bundled := strings.HasPrefix(dep, "@rpath/") && libs[strings.TrimPrefix(dep, "@rpath/")] && filepath.Dir(path) != server
			need(bundled || (strings.HasPrefix(dep, "/usr/lib/") || strings.HasPrefix(dep, "/System/Library/")) && !strings.Contains(dep, "/../"), path+" loads "+dep)
			if strings.Contains(dep, "libcrypto") {
				crypto = append(crypto, dep)
			}
		}
		if path == out+"/libexec/server" {
			need(slices.Equal(crypto, []string{"@rpath/libcrypto.dylib"}), "expected bundled OpenSSL 3")
		}
	}
	version := decode[struct{ Version string }](read(tree + "/package.version.json")).Version
	need(regexp.MustCompile(`^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$`).MatchString(version), "invalid version")
	place(tree+"/integration/mac-package/launcher.sh", out+"/bin/openchamber-server", 0755)
	place(tree+"/integration/startup-discovery/discover.sh", out+"/libexec/discover.sh", 0444)
	put(out+"/libexec/version", []byte(version+"\n"), 0600)
	var sums, account strings.Builder
	for _, dir := range []string{"lib", "libexec", "packages"} {
		for _, path := range files(out + "/" + dir) {
			target := &sums
			if dir == "packages" || path == out+"/libexec/owner-bun" {
				target = &account
			}
			fmt.Fprintf(target, "%s  %s\n", sha(read(path)), get(filepath.Rel(out, path)))
		}
	}
	for name, data := range map[string]string{"SHA256SUMS": sums.String(), "ACCOUNT.sha256": account.String()} {
		put(out+"/"+name, []byte(data), 0600)
		cmd := exec.Command("shasum", "-a", "256", "-c", name)
		cmd.Dir = out
		cmd.Stderr = os.Stderr
		check(cmd.Run())
	}
}
