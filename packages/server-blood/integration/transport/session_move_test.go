package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// A step of a session move counts only from the machine it names, for the
// machine it names and as the answer to one question.
func TestSessionMoveFramesAndJournal(t *testing.T) {
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	profile, err := os.Open(t.TempDir())
	check(err)
	defer profile.Close()
	signer, signing := testPair(t)
	_, encryption := testPair(t)
	check(os.WriteFile(profile.Name()+"/"+pushIdentityFile, []byte(`{"signingKey":`+signing+`,"encryptionKey":`+encryption+`}`), 0600))
	own := relayIdentity(signer)
	call := func(op, content string, body syncMap) (string, error) {
		out, err := moveWork(int(profile.Fd()), relayFrame{ServerID: own, Op: op, Content: content, Body: syncJSON(body)})
		return string(out), err
	}
	must := func(op, content string, body syncMap) string {
		t.Helper()
		out, err := call(op, content, body)
		check(err)
		return out
	}
	refuse := func(what, op, content string, body syncMap) {
		t.Helper()
		if out, err := call(op, content, body); err == nil {
			t.Fatalf("%s was taken: %s", what, out)
		}
	}
	step := `{"action":"plan","sessionId":"ses_00000000"}`
	wire := must("move-sign", step, syncMap{"to": own, "context": "request"})
	if got := must("move-verify", wire, syncMap{"from": own, "context": "request"}); got != step {
		t.Fatal(got)
	}
	other, _ := testPair(t)
	refuse("another sender", "move-verify", wire, syncMap{"from": relayIdentity(other), "context": "request"})
	refuse("another question", "move-verify", wire, syncMap{"from": own, "context": moveHash([]byte(step))})
	refuse("a changed step", "move-verify", strings.Replace(wire, "plan", "stage", 1), syncMap{"from": own, "context": "request"})
	away := must("move-sign", step, syncMap{"to": relayIdentity(other), "context": "request"})
	refuse("a step for another machine", "move-verify", away, syncMap{"from": own, "context": "request"})

	proof, err := projectTransfer(int(profile.Fd()), relayFrame{ServerID: own, Op: "project-key", Body: syncJSON(syncMap{})})
	check(err)
	seal := syncMap{"proof": json.RawMessage(proof), "to": own, "purpose": "session-move-v2:stage:one"}
	sealed := must("move-seal", step, seal)
	if strings.Contains(sealed, "ses_") || must("move-unseal", sealed, syncMap{"purpose": seal["purpose"]}) != step {
		t.Fatal("seal")
	}
	refuse("another purpose", "move-unseal", sealed, syncMap{"purpose": "session-move-v2:stage:two"})
	refuse("a key of another machine", "move-seal", step, syncMap{"proof": seal["proof"], "to": relayIdentity(other), "purpose": "x"})

	for _, text := range []string{`{"version":1}`, `{"version":2}`, ""} {
		must("move-save", text, syncMap{})
	}
	folder := profile.Name() + "/machine-work"
	saved, err := os.ReadFile(folder + "/session-moves.json")
	check(err)
	info, err := os.Stat(folder + "/session-moves.json")
	check(err)
	rows, err := os.ReadDir(folder)
	check(err)
	if string(saved) != `{"version":2}` || info.Mode().Perm() != 0600 || len(rows) != 1 {
		t.Fatalf("%s %v %v", saved, info.Mode(), rows)
	}
}
