package main

import (
	"bytes"
	"testing"
)

// The Blood writer receives a single revision-bound batch. A partial pull
// must not turn a missing task into a deletion or run an edited task here.
func TestTaskExchange(t *testing.T) {
	pin := knowledgePin{Project: "project", Scope: "git_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}
	base := taskSyncBaseline{pin: pin, revision: `{"scheduledTasks":[{"id":"old","enabled":true}],"nativeScheduleClaims":{"busy":{}}}`}
	row := func(id, name string, owner any) *syncItem {
		body := syncMap{"id": id, "name": name, "runsOn": owner, "enabled": true, "execution": syncMap{}, "schedule": syncMap{}}
		return &syncItem{syncJSON(body), "application/json", syncMap{}}
	}
	old, add, edit := pin.Scope+"/old", pin.Scope+"/add", pin.Scope+"/edit"
	const local, peer = "_synthetic_local", "_synthetic_remote"
	before := syncListing{old: row("old", "old", local), edit: row("edit", "draft", peer)}
	after := syncListing{old: nil, add: row("add", "new", peer), edit: row("edit", "final", peer)}
	held, ok := taskHeld(base, local, before)
	if !ok || held[old] != taskHeldActive || held[pin.Scope+"/busy"] != taskHeldRun {
		t.Fatal("pull could replace an active or running task")
	}
	if held, ok := taskHeld(base, local, after); !ok || held[old] != nil {
		t.Fatal("deletion held by activation")
	}
	prepare := func(local, remote, next syncListing) ([]byte, bool) {
		var account syncAccount
		account.task.base = base
		change := syncJSON(syncMap{"kinds": syncMap{"tasks": true}, "local": syncMap{"tasks": next}, "remote": syncMap{"tasks": next}})
		ok := account.task.prepare(&syncBatch{local: local, remote: remote}, change)
		if ok && account.saveTasks(change) == nil {
			t.Fatal("advanced without a writer receipt")
		}
		return account.task.request, ok
	}
	want := syncJSON(syncMap{"project": pin.Project, "scope": pin.Scope, "revision": base.revision, "operations": []syncMap{
		{"action": "schedule.delete", "key": old, "expected": before[old], "item": nil},
		{"action": "schedule.create", "key": add, "expected": nil, "item": after[add]},
		{"action": "schedule.update", "key": edit, "expected": before[edit], "item": after[edit]},
	}})
	if got, ok := prepare(before, after, after); !ok || !bytes.Equal(got, want) {
		t.Fatalf("wrong writer batch: %s", got)
	}
	if got, ok := prepare(after, syncListing{}, after); !ok || string(got) != "{}" {
		t.Fatal("upload retry repeated local operations")
	}
	if _, ok := prepare(before, syncListing{add: after[add], edit: after[edit]}, after); ok {
		t.Fatal("accepted deletion without tombstone")
	}
	for _, owner := range []any{nil, false, "bad device"} {
		bad := syncListing{add: row("add", "new", owner)}
		if _, ok := prepare(syncListing{}, bad, bad); ok {
			t.Fatal("enabled task without an owner")
		}
	}
}
