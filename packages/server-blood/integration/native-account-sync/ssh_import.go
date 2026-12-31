package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"time"

	"ocplace/plat"
)

// OpenSSH reads only the verified snapshot. The forced helper ignores its
// prompt argument and reads the phrase from the child's private stdin pipe.
func (a *sshAccess) verify(key []byte, phrase *string, fp string) (ok bool) {
	if !a.live() || !bytes.Contains(key[:min(512, len(key))], []byte("PRIVATE KEY-----")) {
		return false
	}
	ctx, cancel := context.WithTimeout(a.ctx, 10*time.Second)
	defer cancel()
	name := ".oc-ssh-" + sshRandom()
	if sshCreate(a.data, name, key, 0600) != nil {
		return false
	}
	defer func() {
		if plat.Unlinkat(int(a.data.Fd()), name) != nil {
			ok = false
		}
	}()
	const tool = "/usr/bin/ssh-keygen"
	cmd := exec.CommandContext(ctx, tool, "-y", "-f", filepath.Join(a.DataDir, name))
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.Env = []string{"LC_ALL=C", "SSH_ASKPASS_REQUIRE=never"}
	if phrase != nil && *phrase != "" {
		helper := name + ".askpass"
		if !a.live() || sshCreate(a.data, helper, []byte("#!/bin/sh\nexec /bin/cat\n"), 0700) != nil {
			return false
		}
		defer func() {
			if plat.Unlinkat(int(a.data.Fd()), helper) != nil {
				ok = false
			}
		}()
		cmd.Env = []string{"LC_ALL=C", "SSH_ASKPASS_REQUIRE=force", "DISPLAY=:0", "SSH_ASKPASS=" + filepath.Join(a.DataDir, helper)}
		cmd.Stdin = strings.NewReader(*phrase + "\n")
	} else {
		cmd.Args = append(cmd.Args, "-P", "")
	}
	if !a.live() {
		return false
	}
	pub, err := cmd.Output()
	if err != nil || !a.live() {
		return false
	}
	check := exec.CommandContext(ctx, tool, "-lf", "-", "-E", "sha256")
	check.Env = []string{"LC_ALL=C"}
	check.Stdin = bytes.NewReader(pub)
	out, err := check.Output()
	fields := strings.Fields(string(out))
	return err == nil && len(fields) >= 2 && fields[1] == fp && a.live()
}

func (s managedSSHStore) Apply(ctx context.Context, fp string, before, after *managedSSHValue) error {
	if !sshFingerprint.MatchString(fp) {
		return sshUnavailable
	}
	return s.locked(ctx, func(a *sshAccess) error {
		state, raw, err := a.state()
		if err != nil {
			return err
		}
		var current *managedSSHValue
		next := make([]sshRecord, 0, len(state.Keys)+1)
		for _, r := range state.Keys {
			if r.Fingerprint == fp {
				current, err = a.read(r)
				if err != nil {
					return err
				}
			} else {
				if after != nil && r.ID == after.ID {
					return sshUnavailable
				}
				if _, err := a.read(r); err != nil {
					return sshUnavailable
				}
				next = append(next, r)
			}
		}
		if reflect.DeepEqual(current, after) {
			return nil
		}
		if !reflect.DeepEqual(current, before) {
			return sshUnavailable
		}
		if after == nil {
			if err = a.publish(raw, next, fp, current); err != nil {
				return err
			}
			return a.data.Sync()
		}
		if len(next) >= 256 || !sshID.MatchString(after.ID) || (current != nil && current.ID != after.ID) ||
			!sshPhraseOK(after.Passphrase) || len(after.PrivateKey) > 64<<10 {
			return sshUnavailable
		}
		key, err := base64.StdEncoding.Strict().DecodeString(after.PrivateKey)
		defer clear(key)
		if err != nil || base64.StdEncoding.EncodeToString(key) != after.PrivateKey || !a.verify(key, after.Passphrase, fp) {
			return sshUnavailable
		}
		return a.install(raw, next, fp, current, after, key)
	})
}

func (a *sshAccess) install(raw []byte, next []sshRecord, fp string, current, v *managedSSHValue, key []byte) error {
	root := filepath.Join(a.Home, ".ssh")
	id := a.importID(fp)
	name := "openchamber-" + id
	record := sshRecord{ID: v.ID, Path: filepath.Join(root, name), Fingerprint: fp}
	if !a.live() || !a.Approved(record.Path) {
		return sshUnavailable
	}
	home, err := sshDir(a.Home)
	if err != nil {
		return sshUnavailable
	}
	defer home.Close()
	if !a.live() {
		return sshUnavailable
	}
	if err = plat.Mkdirat(int(home.Fd()), ".ssh", 0700); err != nil && !errors.Is(err, syscall.EEXIST) {
		return sshUnavailable
	}
	dir, err := sshDir(root)
	if err != nil {
		return sshUnavailable
	}
	defer dir.Close()
	for _, other := range next {
		if other.Path == record.Path || other.Phrase == "cred_"+id {
			return sshUnavailable
		}
	}
	created, err := a.stagedKey(dir, name, key)
	if err != nil {
		return sshUnavailable
	}
	committed := false
	defer func() {
		if created && !committed {
			plat.Unlinkat(int(dir.Fd()), name)
		}
	}()
	if v.Passphrase != nil {
		record.Phrase = "cred_" + id
		req := credentialCreate{ID: record.Phrase, IntegrationID: sshIntegration, Label: "Git SSH key", Activate: false,
			Value: credentialValue{Type: "key", Key: *v.Passphrase}}
		found, err := a.stagedPhrase(req)
		if err != nil || !a.live() {
			return sshUnavailable
		}
		defer func() {
			if !found && !committed {
				a.rollbackPhrase(record.Phrase, *v.Passphrase)
			}
		}()
		if !found && a.Credentials.CredentialCreate(a.ctx, req) != nil {
			return sshUnavailable
		}
	}
	// Verify the new owner entry and file before making either discoverable.
	got, err := a.read(record)
	if err != nil || !reflect.DeepEqual(got, v) {
		return sshUnavailable
	}
	if err = a.publish(raw, append(next, record), fp, current); err != nil {
		return err
	}
	committed = true
	return a.data.Sync()
}

func (a *sshAccess) rollbackPhrase(id, value string) {
	if !a.live() {
		return
	}
	rows, err := a.Credentials.CredentialList(a.ctx)
	if err != nil {
		return
	}
	found := false
	for _, r := range rows {
		if r.ID != id {
			continue
		}
		if found || r.IntegrationID != sshIntegration || r.Value.Type != "key" || r.Value.Key != value {
			return
		}
		found = true
	}
	if found && a.live() {
		a.Credentials.CredentialRemove(a.ctx, id)
	}
}

func (a *sshAccess) publish(raw []byte, keys []sshRecord, fp string, current *managedSSHValue) error {
	encoded, err := json.MarshalIndent(sshState{1, keys}, "", "  ")
	if err != nil || len(encoded)+1 > 2<<20 || !a.live() {
		return sshUnavailable
	}
	tmp := sshIndex + "." + sshRandom() + ".tmp"
	fd := int(a.data.Fd())
	if sshCreate(a.data, tmp, append(encoded, '\n'), 0600) != nil {
		return sshUnavailable
	}
	defer plat.Unlinkat(fd, tmp)
	state, now, err := a.state()
	if err != nil || !bytes.Equal(raw, now) || !a.live() {
		return sshUnavailable
	}
	for _, r := range state.Keys {
		if r.Fingerprint == fp {
			got, err := a.read(r)
			if err != nil || !reflect.DeepEqual(got, current) {
				return sshUnavailable
			}
		}
	}
	if !a.live() {
		return sshUnavailable
	}
	return plat.Renameat(fd, tmp, fd, sshIndex)
}
