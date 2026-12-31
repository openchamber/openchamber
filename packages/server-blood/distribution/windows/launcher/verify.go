package main

import (
	"crypto/sha256"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

func verify(root string) error {
	sums, err := os.ReadFile(filepath.Join(root, "SHA256SUMS"))
	if err != nil {
		return err
	}
	rows := map[string]string{}
	for _, row := range strings.Split(strings.TrimSuffix(string(sums), "\n"), "\n") {
		hash, name, ok := strings.Cut(row, "  ")
		if !ok || len(hash) != 64 || !fs.ValidPath(name) || rows[name] != "" {
			return fmt.Errorf("invalid Windows runtime manifest")
		}
		rows[name] = hash
	}
	for _, required := range []string{"bin/openchamber-server.exe", "libexec/server.exe", "libexec/version",
		"libexec/oc-workflow-vm.exe", "libexec/opencode-server/launch.exe", "libexec/opencode-server/node.exe",
		"libexec/opencode-server/serve.mjs", "ui-server.sha256"} {
		if rows[required] == "" {
			return fmt.Errorf("missing Windows runtime entry: %s", required)
		}
	}
	check := func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(rel)
		if !d.Type().IsRegular() || rows[name] == "" {
			return fmt.Errorf("unexpected Windows runtime entry: %s", name)
		}
		file, err := os.Open(path)
		if err != nil {
			return err
		}
		defer file.Close()
		h := sha256.New()
		if _, err := io.Copy(h, file); err != nil {
			return err
		}
		if fmt.Sprintf("%x", h.Sum(nil)) != rows[name] {
			return fmt.Errorf("Windows runtime mismatch: %s", name)
		}
		delete(rows, name)
		return nil
	}
	for _, name := range []string{"bin", "libexec", "ui-server.sha256"} {
		if err := filepath.WalkDir(filepath.Join(root, name), check); err != nil {
			return err
		}
	}
	if len(rows) != 0 {
		return fmt.Errorf("incomplete Windows runtime")
	}
	return nil
}
