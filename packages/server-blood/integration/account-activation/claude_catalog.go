package main

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

// LookPath collapses permission failures and missing files into ErrNotFound.
// Only an exhaustive search in the owner's explicit PATH can prove absence.
func claudeExecutable(search string) (string, error) {
	if search == "" {
		return "", accountUnavailable
	}
	for _, dir := range filepath.SplitList(search) {
		if !filepath.IsAbs(dir) || filepath.Clean(dir) != dir {
			return "", accountUnavailable
		}
		entry, err := os.Stat(dir)
		// A directory that does not exist holds no CLI. Any other failure proves nothing.
		if errors.Is(err, syscall.ENOENT) {
			continue
		}
		if err != nil || !entry.IsDir() || !claudeOwned(entry) {
			return "", accountUnavailable
		}
		path := filepath.Join(dir, "claude")
		if _, err := os.Lstat(path); errors.Is(err, syscall.ENOENT) {
			continue
		} else if err != nil {
			return "", accountUnavailable
		}
		target, err := filepath.EvalSymlinks(path)
		if err != nil {
			return "", accountUnavailable
		}
		info, err := os.Stat(target)
		if err != nil || !info.Mode().IsRegular() || info.Mode()&0111 == 0 || !claudeOwned(info) {
			return "", accountUnavailable
		}
		parent, err := os.Stat(filepath.Dir(target))
		if err != nil || !claudeOwned(parent) {
			return "", accountUnavailable
		}
		return target, nil
	}
	return "", nil
}

func claudeOwned(info os.FileInfo) bool {
	uid := info.Sys().(*syscall.Stat_t).Uid
	return (uid == 0 || uid == uint32(os.Geteuid())) && info.Mode()&0022 == 0
}

type claudeOutput struct {
	raw      []byte
	overflow bool
}

func (o *claudeOutput) Write(p []byte) (int, error) {
	if len(p) > 1<<20-len(o.raw) {
		o.overflow = true
		return 0, accountUnavailable
	}
	o.raw = append(o.raw, p...)
	return len(p), nil
}

func managedClaudeCatalog(ctx context.Context, current func() bool) (nativeClaudeStatus, error) {
	var unavailable nativeClaudeStatus
	if ctx == nil || ctx.Err() != nil || current == nil || !current() {
		return unavailable, accountUnavailable
	}
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	home, search := os.Getenv("HOME"), os.Getenv("PATH")
	info, err := os.Stat(home)
	if !filepath.IsAbs(home) || filepath.Clean(home) != home || err != nil || !info.IsDir() ||
		info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return unavailable, accountUnavailable
	}
	path, err := claudeExecutable(search)
	if err != nil || ctx.Err() != nil || !current() {
		return unavailable, accountUnavailable
	}
	if path == "" {
		return nativeClaudeStatus{NotInstalled: true}, nil
	}
	cmd := exec.CommandContext(ctx, path, "auth", "status", "--json")
	cmd.Dir = home
	cmd.Env = []string{"HOME=" + home, "PATH=" + search, "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1"}
	if dir := os.Getenv("CLAUDE_CONFIG_DIR"); dir != "" {
		if !filepath.IsAbs(dir) || filepath.Clean(dir) != dir {
			return unavailable, accountUnavailable
		}
		cmd.Env = append(cmd.Env, "CLAUDE_CONFIG_DIR="+dir)
	}
	// Close the supervisor's reserved descriptors in the child.
	cmd.ExtraFiles = make([]*os.File, 15-3+1)
	cmd.WaitDelay = 100 * time.Millisecond
	var output claudeOutput
	cmd.Stdout = &output
	err = cmd.Run()
	defer clear(output.raw)
	if ctx.Err() != nil || output.overflow || !current() {
		return unavailable, accountUnavailable
	}
	status, parseErr := parseNativeClaudeStatus(output.raw)
	// Claude also returns exit 1 for an explicit signed-out status.
	var exit *exec.ExitError
	if parseErr != nil || err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1 || *status.LoggedIn) {
		return unavailable, accountUnavailable
	}
	if !*status.LoggedIn {
		status.Email = ""
	}
	return status, nil
}
