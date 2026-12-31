package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"syscall"
	"testing"
)

type sshFakeOwner struct {
	rows            map[string]credentialEntry
	failAfterCreate bool
	removals        int
}

func (*sshFakeOwner) CredentialConnectionID() string { return "fixture" }
func (o *sshFakeOwner) CredentialList(context.Context) ([]credentialEntry, error) {
	rows := []credentialEntry{}
	for _, r := range o.rows {
		rows = append(rows, r)
	}
	return rows, nil
}
func (o *sshFakeOwner) CredentialCreate(_ context.Context, c credentialCreate) error {
	if c.IntegrationID != sshIntegration || c.Activate || c.Value.Type != "key" || c.Label != "Git SSH key" || !sshPhraseID.MatchString(c.ID) {
		return sshUnavailable
	}
	o.rows[c.ID] = credentialEntry{ID: c.ID, IntegrationID: c.IntegrationID, Label: c.Label, Value: c.Value}
	if o.failAfterCreate {
		return sshUnavailable
	}
	return nil
}
func (o *sshFakeOwner) CredentialRemove(_ context.Context, id string) error {
	o.removals++
	delete(o.rows, id)
	return nil
}

func sshFixture(t *testing.T, root string) (string, managedSSHValue) {
	t.Helper()
	file := filepath.Join(root, "fixture-"+sshRandom())
	phrase := sshRandom()
	cmd := exec.Command("/usr/bin/ssh-keygen", "-q", "-t", "ed25519", "-C", "fixture", "-f", file)
	cmd.Env = []string{"LC_ALL=C", "HOME=" + root, "SSH_ASKPASS_REQUIRE=never"}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	cmd.Stdin = strings.NewReader(phrase + "\n" + phrase + "\n")
	if cmd.Run() != nil {
		t.Fatal("fixture generation")
	}
	cmd = exec.Command("/usr/bin/ssh-keygen", "-lf", file+".pub", "-E", "sha256")
	cmd.Env = []string{"LC_ALL=C", "HOME=" + root}
	out, err := cmd.Output()
	if err != nil {
		t.Fatal("fixture fingerprint")
	}
	key, err := os.ReadFile(file)
	if err != nil {
		t.Fatal("fixture read")
	}
	defer clear(key)
	return strings.Fields(string(out))[1], managedSSHValue{ID: sshRandom(), PrivateKey: base64.StdEncoding.EncodeToString(key), Passphrase: &phrase}
}

func TestManagedSSH(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	if err := os.Chmod(root, 0700); err != nil {
		t.Fatal(err)
	}
	data := filepath.Join(root, "data")
	if os.Mkdir(data, 0700) != nil {
		t.Fatal("fixture directory")
	}
	fp, v := sshFixture(t, root)
	secondFP, second := sshFixture(t, root)
	o := &sshFakeOwner{rows: map[string]credentialEntry{}}
	active, empty := true, true
	open := func() managedSSHStore {
		return managedSSHStore{DataDir: data, Home: root, Credentials: o, Current: func() bool { return active },
			Approved: func(path string) bool { return filepath.Dir(path) == filepath.Join(root, ".ssh") },
			Empty:    func() bool { return empty }}
	}
	s := open()
	wrong := v
	bad := sshRandom()
	wrong.Passphrase = &bad
	if s.Apply(ctx, secondFP, nil, &v) == nil {
		t.Fatal("wrong fingerprint accepted")
	}
	if s.Apply(ctx, fp, nil, &wrong) == nil {
		t.Fatal("wrong phrase accepted")
	}
	o.failAfterCreate = true
	if s.Apply(ctx, fp, nil, &v) == nil || len(o.rows) != 0 || o.removals != 1 {
		t.Fatalf("phrase rollback: %d rows, %d removals", len(o.rows), o.removals)
	}
	if files, err := os.ReadDir(filepath.Join(root, ".ssh")); err != nil || len(files) != 0 {
		t.Fatal("file rollback")
	}
	o.failAfterCreate = false
	if s.Apply(ctx, fp, nil, &v) != nil {
		t.Fatal("create")
	}
	empty = false
	check := func(want managedSSHValue) {
		t.Helper()
		items, err := open().List(ctx)
		if err != nil || len(items) != 1 || !reflect.DeepEqual(items[fp], want) {
			t.Fatal("reopen mismatch")
		}
	}
	check(v)
	exe, err := os.Executable()
	if err != nil {
		t.Fatal("restart executable")
	}
	payload, err := json.Marshal(sshRestartInput{root, o.rows, fp, v})
	if err != nil {
		t.Fatal("restart input")
	}
	child := exec.Command(exe, "-test.run=^TestSSHRestart$")
	child.Env = []string{"HOME=" + root, "OC_SSH_FIXTURE_CHILD=1"}
	child.Stdin = bytes.NewReader(payload)
	if result, err := child.CombinedOutput(); err != nil || string(result) != "PASS\n" {
		t.Fatal("process restart")
	}
	clear(payload)
	if s.Apply(ctx, fp, nil, &v) != nil || len(o.rows) != 1 {
		t.Fatal("replay")
	}
	updated := v
	key, _ := base64.StdEncoding.DecodeString(v.PrivateKey)
	updated.PrivateKey = base64.StdEncoding.EncodeToString(append(key, '\n'))
	if s.Apply(ctx, fp, &v, &updated) != nil {
		t.Fatal("update")
	}
	if s.Apply(ctx, fp, &v, nil) == nil {
		t.Fatal("stale delete")
	}
	check(updated)
	index := filepath.Join(data, sshIndex)
	raw, err := os.ReadFile(index)
	var state sshState
	if err != nil || json.Unmarshal(raw, &state) != nil || len(state.Keys) != 1 || bytes.Contains(raw, []byte(*v.Passphrase)) || bytes.Contains(raw, []byte(v.PrivateKey)) {
		t.Fatal("index")
	}
	active = false
	if items, err := s.List(ctx); err == nil || items != nil || s.Apply(ctx, fp, &updated, nil) == nil {
		t.Fatal("revoked")
	}
	active = true
	if s.Apply(ctx, secondFP, nil, &second) != nil {
		t.Fatal("second record")
	}
	raw, err = os.ReadFile(index)
	if err != nil || json.Unmarshal(raw, &state) != nil || len(state.Keys) != 2 {
		t.Fatal("two records")
	}
	path := state.Keys[1].Path
	if os.Chmod(path, 0644) != nil {
		t.Fatal("mode")
	}
	if items, err := s.List(ctx); err == nil || items != nil || s.Apply(ctx, fp, &updated, nil) == nil {
		t.Fatal("incomplete")
	}
	if now, err := os.ReadFile(index); err != nil || !bytes.Equal(now, raw) {
		t.Fatal("unexpected mutation")
	}
	if os.Chmod(path, 0600) != nil {
		t.Fatal("restore")
	}
	if s.Apply(ctx, secondFP, &second, nil) != nil {
		t.Fatal("second delete")
	}
	if open().Apply(ctx, fp, &updated, nil) != nil {
		t.Fatal("delete")
	}
	if items, err := open().List(ctx); err != nil || len(items) != 0 {
		t.Fatal("delete restart")
	}
	if os.Remove(index) != nil {
		t.Fatal("remove index")
	}
	if items, err := open().List(ctx); err == nil || items != nil {
		t.Fatal("missing index treated as empty")
	}
}

type sshRestartInput struct {
	Root        string
	Rows        map[string]credentialEntry
	Fingerprint string
	Expected    managedSSHValue
}

func TestSSHRestart(t *testing.T) {
	if os.Getenv("OC_SSH_FIXTURE_CHILD") != "1" {
		t.Skip("child only")
	}
	var input sshRestartInput
	if json.NewDecoder(os.Stdin).Decode(&input) != nil || input.Root != os.Getenv("HOME") {
		t.Fatal("fixture input")
	}
	s := managedSSHStore{DataDir: filepath.Join(input.Root, "data"), Home: input.Root, Credentials: &sshFakeOwner{rows: input.Rows},
		Current: func() bool { return true }, Approved: func(path string) bool { return filepath.Dir(path) == filepath.Join(input.Root, ".ssh") }}
	items, err := s.List(context.Background())
	if err != nil || len(items) != 1 || !reflect.DeepEqual(items[input.Fingerprint], input.Expected) {
		t.Fatal("restart mismatch")
	}
}
