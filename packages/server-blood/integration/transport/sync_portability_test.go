package main

import (
	"encoding/json"
	"os"
	"testing"
)

func TestSyncStatusRead(t *testing.T) {
	root := t.TempDir()
	_, _, open := activateHost(t, root)
	account := open()
	pending := root + "/account-sync/" + account.slot + ".pending"
	if err := os.WriteFile(pending, []byte("interrupted"), 0600); err != nil {
		t.Fatal(err)
	}
	account.t.selection = syncStatusSelection
	raw, err := account.snapshot()
	var status struct {
		Adapters      map[string]bool
		Local, Remote syncMap
	}
	if err != nil || json.Unmarshal(raw, &status) != nil || !status.Adapters["snippets"] ||
		status.Adapters["sign-ins"] || len(status.Local)+len(status.Remote) != 0 {
		t.Fatal("reading status required a round or exposed unavailable sources")
	}
	account.t.selection = "-"
	if _, err := account.snapshot(); err == nil {
		t.Fatal("a write-capable transaction ignored the incomplete journal")
	}
	if data, err := os.ReadFile(pending); err != nil || string(data) != "interrupted" {
		t.Fatal("lost the pending journal")
	}
}

func TestPortableSwitches(t *testing.T) {
	list := configSwitches{names: []string{"plugin:/local/file.js"}}
	if list.item() != nil {
		t.Fatal("local paths would clear the account choice")
	}
	list.names = append(list.names, "plugin:mine")
	base := configSwitchItem([]string{"plugin:old"})
	remote := configSwitchItem([]string{"plugin:old", "plugin:theirs"})
	body, ok := configSwitchMerge(base, list.item(), remote)
	if !ok || string(body) != `{"disabled":["plugin:mine","plugin:theirs"]}` {
		t.Fatalf("concurrent disable or re-enable lost: %s", body)
	}
	list.chosen = true
	list.names = nil
	if names, valid := configSwitchParse(list.item()); !valid || len(names) != 0 {
		t.Fatal("explicit re-enable of the last plugin was lost")
	}
}

func TestPortableSkillDeletion(t *testing.T) {
	root := t.TempDir()
	path := root + "/skills/demo"
	if err := os.MkdirAll(path, 0700); err != nil {
		t.Fatal(err)
	}
	dir, err := os.Open(root)
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close()
	skill, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer skill.Close()
	write := func(text string) {
		if err := os.WriteFile(path+"/SKILL.md", []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("original")
	digest, err := configInstalledDigest(skill)
	if err != nil {
		t.Fatal(err)
	}
	c := configSync{path: root, dir: dir, items: syncListing{"demo": {}},
		installed: &configInstalled{skills: map[string]configInstalledSkill{"demo": {folder: "skills/demo", digest: digest}}}}
	deleted := syncListing{"demo": nil}
	if held, _ := c.holds(deleted); held["demo"] != nil {
		t.Fatal("clean skill blocked")
	}
	write("local edit")
	if held, _ := c.holds(deleted); held["demo"] != configHeldEdits {
		t.Fatal("remote deletion would erase local edits")
	}
	if err := c.removeInstalled("demo"); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(path + "/SKILL.md"); err != nil || string(data) != "local edit" {
		t.Fatal("edit between scan and commit lost")
	}
}

func TestPortableApproval(t *testing.T) {
	pin := extensionPin{ID: "demo", Digest: "release", Entry: "service-v1"}
	owner := extensionOwner{pins: map[string]extensionPin{"zip_release": pin}}
	state := extensionState{ID: pin.ID, Digest: pin.Digest, Approved: true}
	rows, err := owner.listing(extensionView{Rows: []extensionState{state}})
	if err != nil {
		t.Fatal(err)
	}
	if got, ok := owner.decode("zip_release", rows["zip_release"]); !ok || got != state {
		t.Fatal("approval did not survive sync")
	}
	pin.Entry = "service-v2"
	if _, ok := owner.decode("zip_release", pin.item(false, true)); ok {
		t.Fatal("approval carried across a changed service")
	}
	if removed, ok := owner.decode("zip_release", nil); !ok || !removed.Pending || !removed.Disabled || removed.Approved {
		t.Fatal("removed extension remained active")
	}
}
