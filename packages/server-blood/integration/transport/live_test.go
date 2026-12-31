package main

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

func TestMoveLiveBinding(t *testing.T) {
	const op = "12345678-1234-4234-8123-123456789abc"
	const source = "ses_ExampleMove123"
	const copyID = "ses_ExampleCopy123"
	export := json.RawMessage(`{"info":{"id":"ses_ExampleMove123","location":{"directory":"/from"}},"messages":[{"text":"Keep <&> this","n":9007199254740993}]}`)
	payload, err := ownerPayload(export, "/from", "/to", source, copyID, ownerObject{"operation": op})
	if err != nil {
		t.Fatal(err)
	}
	digest := moveDigest(payload)
	body, err := moveImportBody(payload, copyID, op, digest, "/to")
	if err != nil || !bytes.Contains(body, []byte(digest)) || !bytes.Contains(body, []byte(`"n":9007199254740993`)) || moveDigest(payload) != digest {
		t.Fatal("import lost data or changed the signed digest")
	}
	for _, tuple := range [][3]string{{source, op, "/to"}, {copyID, "other", "/to"}, {copyID, op, "/other"}} {
		if _, err := moveImportBody(payload, tuple[0], tuple[1], digest, tuple[2]); err == nil {
			t.Fatal("accepted the wrong move")
		}
	}
	// A crash after removing the source and before the publish reply leaves
	// the local redirect and the committed job. Retry without an extant chat.
	dir, err := os.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer dir.Close()
	target := "111111111111"
	dest := ownerDestination{Node: &target, Session: copyID, Directory: "/to"}
	m := ownerMove{dir: int(dir.Fd()), server: "here", ownerInput: ownerInput{
		Source: ownerEndpoint{ID: "local", Server: "here"}, Target: ownerEndpoint{ID: target, Server: "there"},
		Session: source, Directory: "/to", Core: moveCore{PID: 1, Port: 1, Auth: "Basic fixture"},
	}}
	err = moveJournal(m.dir, func(state *moveState) error {
		state.Redirects[source] = moveJSON(dest)
		state.Participants[op] = moveJSON(moveEntry{Owner: m.server, Session: source, Phase: "deleted"})
		state.Jobs[op] = moveJSON(ownerJob{Source: "local", SourceServer: "here", Target: target, TargetServer: "there", Session: source, Copy: copyID, Directory: "/to", Destination: &dest, Phase: "commit", Durable: true})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	ctx := moveContext{Owner: m.server, Server: m.server, Core: m.Core}
	if _, err := moveParticipant(m.dir, ctx, moveJSON(ownerObject{"action": "delete-source", "sessionId": source, "operation": op, "destination": dest})); err != nil {
		t.Fatal(err)
	}
	if err := moveJournal(m.dir, func(s *moveState) error { delete(s.Jobs, op); return nil }); err != nil {
		t.Fatal(err)
	}
	out, err := m.run("move-owner-start")
	if err != nil || !bytes.Equal(moveJSON(out), moveJSON(dest)) {
		t.Fatal("committed retry did not return the same destination")
	}
}
