// Offline Darwin kit and image operations. Run from the staged server tree.
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
)

func need(ok bool, reason string) {
	if !ok {
		panic(reason)
	}
}
func check(err error) {
	if err != nil {
		panic(err)
	}
}
func get[T any](v T, err error) T { check(err); return v }
func read(path string) []byte     { return get(os.ReadFile(path)) }
func decode[T any](data []byte) T { var v T; check(json.Unmarshal(data, &v)); return v }
func sha(data []byte) string      { return fmt.Sprintf("%x", sha256.Sum256(data)) }
func exists(path string) bool     { _, err := os.Stat(path); return err == nil }
func system(name string) bool {
	return strings.HasPrefix(name, "/usr/lib/") || strings.HasPrefix(name, "/System/Library/Frameworks/")
}
func put(path string, data []byte, mode os.FileMode) {
	check(os.MkdirAll(filepath.Dir(path), 0700))
	file := get(os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode))
	_, err := file.Write(data)
	check(file.Close())
	check(err)
	check(os.Chmod(path, mode))
}
func files(root string) []string {
	var list []string
	check(filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		need(d.Type().IsRegular(), "unexpected link or special file: "+path)
		list = append(list, path)
		return nil
	}))
	slices.Sort(list)
	return list
}
func hashes(root string) map[string]string {
	result := map[string]string{}
	for _, path := range files(root) {
		result[get(filepath.Rel(root, path))] = sha(read(path))
	}
	return result
}
func command(input []byte, name string, args ...string) []byte {
	cmd := exec.Command(name, args...)
	cmd.Stdin = bytes.NewReader(input)
	cmd.Stderr = os.Stderr
	return get(cmd.Output())
}
func run(name string, args ...string) string {
	return strings.TrimSpace(string(command(nil, name, args...)))
}
func main() {
	syscall.Umask(0077)
	defer func() {
		if err := recover(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
	}()
	need(len(os.Args) >= 2, "expected a mac-deps operation")
	a := os.Args[2:]
	switch os.Args[1] {
	case "voice":
		voiceSources(a[0])
	case "collect", "native", "libraries":
		collect(os.Args[1], a)
	case "install":
		installCore(a[0], a[1], a[2])
	case "inventory":
		inventory()
	case "accept":
		inventory()
		accept(a[0], a[1], a[2])
	case "owner":
		id := identify(a[0], false)
		fmt.Printf("-DOC_OWNER_IMAGE=%q\n-DOC_OWNER_SHA256=\"%x\"\n-DOC_OWNER_CDHASH=\"%x\"\n", a[0], id.digest, id.cdhash)
	case "floor":
		systemFloor(a[0])
	case "workflow":
		dest := a[0] + "/server"
		if len(a) == 2 {
			dest = a[1]
		}
		seal(a[0], dest)
	case "assemble":
		assemble(a[0], a[1], a[2])
	default:
		panic("expected collect, libraries, native, install, inventory, accept, owner, floor, workflow or assemble")
	}
}
