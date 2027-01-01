//go:build windows

package main

import (
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"
)

func TestStateStoresMultipleInstances(t *testing.T) {
	dir := t.TempDir()
	i := installation{state: filepath.Join(dir, "state")}
	list := []locator{
		{Parent: 1, PID: 2, Port: 3000, Started: 3, ChildStarted: 4, Section: windows.Handle(5), Identity: "a", Protected: true, LaunchMode: "daemon", Host: "127.0.0.1", Created: 6},
		{Parent: 7, PID: 8, Port: 3100, Started: 9, ChildStarted: 10, Section: windows.Handle(11), Identity: "b", LaunchMode: "foreground", Host: "0.0.0.0", Created: 12},
	}
	if err := i.writeState(list); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(i.state)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw[0]) != "[" {
		t.Fatalf("state is not an instance list: %s", raw)
	}
	got, err := i.readState()
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Port != 3000 || got[1].Port != 3100 || got[1].LaunchMode != "foreground" || got[1].Host != "0.0.0.0" {
		t.Fatalf("wrong instances: %+v", got)
	}
}

func TestStateReadsPreviousSingleEntry(t *testing.T) {
	dir := t.TempDir()
	i := installation{state: filepath.Join(dir, "state")}
	raw := `{"Parent":1,"PID":2,"Port":3000,"Started":3,"ChildStarted":4,"Section":5,"Identity":"old","Protected":true}`
	if err := os.WriteFile(i.state, []byte(raw), 0600); err != nil {
		t.Fatal(err)
	}
	got, err := i.readState()
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Identity != "old" || got[0].Port != 3000 {
		t.Fatalf("old entry not read: %+v", got)
	}
}

func TestLegacyDeadRecordIsRemoved(t *testing.T) {
	dir := t.TempDir()
	run := filepath.Join(dir, "run")
	if err := os.MkdirAll(run, 0700); err != nil {
		t.Fatal(err)
	}
	pidPath := filepath.Join(run, "openchamber-56173.pid")
	jsonPath := filepath.Join(run, "openchamber-56173.json")
	if err := os.WriteFile(pidPath, []byte("999999"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(jsonPath, []byte(`{"port":56173,"host":"127.0.0.1","launchMode":"foreground","startedAt":123}`), 0600); err != nil {
		t.Fatal(err)
	}
	i := installation{profile: dir}
	if got := loadLegacy(i, nil); len(got) != 0 {
		t.Fatalf("dead legacy record reported live: %+v", got)
	}
	for _, path := range []string{pidPath, jsonPath} {
		if _, err := os.Stat(path); !os.IsNotExist(err) {
			t.Fatalf("stale legacy file kept: %s", path)
		}
	}
}

func TestEmptyStateIsRemovedAndSingleIsObject(t *testing.T) {
	dir := t.TempDir()
	i := installation{state: filepath.Join(dir, "state")}
	one := []locator{{Parent: 1, PID: 2, Port: 3000, Started: 3, ChildStarted: 4, Section: windows.Handle(5), Identity: "a", Protected: true, LaunchMode: "daemon", Host: "127.0.0.1"}}
	if err := i.writeState(one); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(i.state)
	if err != nil {
		t.Fatal(err)
	}
	if len(raw) == 0 || raw[0] != '{' {
		t.Fatalf("single state is not an object: %s", raw)
	}
	if err := i.writeState(nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(i.state); !os.IsNotExist(err) {
		t.Fatalf("empty state file kept: %v", err)
	}
}
