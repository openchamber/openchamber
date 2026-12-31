package main

import (
	"bytes"
	"encoding/json"
	"os"
	"testing"
)

func TestMoveWindowsCheckout(t *testing.T) {
	for _, invalid := range []string{"C:", "C:/", "c:/tree", `C:\tree`, "C:/a/../tree", "C:/tree.", "C:/tree ", "C:/tree:ads", "//host/tree", "/nodes/other/tree"} {
		if moveCheckoutPath(invalid) {
			t.Fatalf("accepted noncanonical checkout %q", invalid)
		}
	}
	const source = "C:/tree"
	if !moveCheckoutPath(source) || !moveCheckoutPath("/tree") {
		t.Fatal("canonical peer checkout refused")
	}
	export := func(dir string) json.RawMessage {
		return moveJSON(ownerObject{"info": ownerObject{"id": "old", "location": ownerObject{"directory": dir}},
			"messages": []ownerObject{{"path": `C:\tree\src`, "files": []ownerObject{
				{"source": ownerObject{"type": "uri", "uri": "file:///C:/tree/in"}},
				{"source": ownerObject{"type": "uri", "uri": "file:///C:/tree/../out"}},
			}}}})
	}
	for _, dir := range []string{`D:\tree`, `C:\Tree`, `C:\tree\..\tree`, `C:\tree2`} {
		if _, err := ownerPayload(export(dir), source, "/dst", "old", "copy", nil); err == nil {
			t.Fatalf("accepted foreign Core directory %q", dir)
		}
	}
	for _, target := range []string{"D:/dst", "/dst"} {
		raw, err := ownerPayload(export(`c:\tree`), source, target, "old", "copy", ownerObject{"operation": "op"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := moveImportBody(raw, "copy", "op", "digest", target); err != nil {
			t.Fatal(err)
		}
		if !bytes.Contains(raw, []byte(`"path":"`+target+`/src"`)) || !bytes.Contains(raw, []byte("file://"+moveURIPath(target)+"/in")) || !bytes.Contains(raw, []byte(`"type":"inline"`)) {
			t.Fatalf("incorrect attachment mapping: %s", raw)
		}
	}
}

// Two v3 machines, each with a separate identity, profile and checkout.
// The simulated Core stores a transcript on disk; the signatures, plan,
// project matching, prepare, rollback and coordinator journal are native.
func TestMoveOwner(t *testing.T) {
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	profile := func() (int, string, string) {
		dir := t.TempDir()
		k, s := testPair(t)
		_, e := testPair(t)
		check(os.WriteFile(dir+"/"+pushIdentityFile, []byte(`{"signingKey":`+s+`,"encryptionKey":`+e+`}`), 0600))
		f, err := os.Open(dir)
		check(err)
		t.Cleanup(func() { f.Close() })
		return int(f.Fd()), relayIdentity(k), dir
	}
	hub, owner, home := profile()
	src, from, left := profile()
	dst, to, right := profile()
	a, b := peerCheckout(t), peerCheckout(t)
	const session = "ses_ExampleMove123"
	a.Owner, a.Server, a.SessionID = owner, from, session
	b.Owner, b.Server = owner, to
	input := ownerInput{Source: ownerEndpoint{"111111111111", from, "source"}, Target: ownerEndpoint{"222222222222", to, "destination"}, Session: session, Directory: b.Directory}
	exported := moveJSON(ownerObject{"info": ownerObject{"id": session, "location": ownerObject{"directory": a.Directory}}, "messages": []ownerObject{
		{"id": "msg_test", "text": "Keep <&> this", "path": a.Directory + "/a.txt", "files": []ownerObject{{"source": ownerObject{"type": "uri", "uri": "file:///outside"}}}},
	}})
	check(os.WriteFile(left+"/chat", exported, 0600))
	var plan ownerPlan
	var op, copyID, fail string
	var staged, deleted, published int
	exchange := func(peer, wire string) string {
		fd, ctx := src, a
		if peer == input.Target.ID {
			fd, ctx = dst, b
		} else if peer != input.Source.ID {
			t.Fatal("unapproved peer")
		}
		if wire == "" {
			if fd != dst {
				t.Fatal("unexpected proof request")
			}
			proof, err := projectTransfer(fd, relayFrame{Op: "project-key", ServerID: to, Body: json.RawMessage(`{}`)})
			check(err)
			return string(proof)
		}
		body, err := moveVerify(owner, ctx.Server, "request", json.RawMessage(wire))
		check(err)
		var req struct{ Action, SessionID, Operation, HubProof, Sealed, Digest string }
		check(json.Unmarshal(body, &req))
		reply := json.RawMessage(`{"ok":true}`)
		switch req.Action {
		case "plan", "projects", "prepare", "discard-target", "release-source":
			reply, err = moveParticipant(fd, ctx, body)
			check(err)
			if req.Action == "plan" {
				check(json.Unmarshal(reply, &plan))
			}
			if req.Action == "discard-target" {
				check(os.Remove(right + "/staged"))
			}
		case "capture":
			if fd != src || req.SessionID != session {
				t.Fatal("wrong capture")
			}
			op = req.Operation
			var proof projectProof
			check(json.Unmarshal([]byte(req.HubProof), &proof))
			if proof.ID != owner {
				t.Fatal("wrong hub")
			}
			data, err := os.ReadFile(left + "/chat")
			check(err)
			snapshot := moveJSON(ownerObject{"identity": a.Identity, "origin": ownerObject{"serverId": from, "label": "source"}, "relative": "", "exported": json.RawMessage(data), "digest": moveDigest(data),
				"state": ownerObject{"checkout": a.Directory, "projectRoot": a.Directory, "commit": plan.Commit, "branch": "main", "patch": "", "untracked": []string{}, "onRemote": true}})
			sealed, err := moveSeal(proof, "session-move-v2:capture:"+op, snapshot)
			check(err)
			reply = moveJSON(ownerObject{"sealed": sealed})
		case "stage":
			if fd != dst || req.Operation != op || !moveSessionID.MatchString(req.SessionID) || session == req.SessionID {
				t.Fatal("wrong stage")
			}
			copyID = req.SessionID
			payload, err := moveOpen(dst, to, "session-move-v2:stage:"+op, req.Sealed)
			check(err)
			for _, text := range []string{"Keep <&> this", b.Directory + "/a.txt", `"type":"inline"`, copyID, op} {
				if !bytes.Contains(payload, []byte(text)) {
					t.Fatalf("missing %s", text)
				}
			}
			file, err := os.OpenFile(right+"/staged", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
			check(err)
			_, err = file.Write(payload)
			check(err)
			check(file.Sync())
			check(file.Close())
			staged++
			digest := moveDigest(payload)
			if fail == "receipt" {
				digest = moveDigest(body)
			}
			reply = moveJSON(ownerObject{"operation": op, "sessionId": copyID, "digest": digest})
		case "validate":
			if fd != src || req.Digest != moveDigest(exported) || req.Operation != op {
				t.Fatal("wrong validation")
			}
		case "delete-source":
			if fd != src || req.Operation != op || fail == "receipt" {
				t.Fatal("unsafe deletion")
			}
			check(moveJournal(hub, func(s *moveState) error {
				var job ownerJob
				check(json.Unmarshal(s.Jobs[op], &job))
				if !job.Durable || job.Phase != "commit" || job.Copy != copyID {
					t.Fatal("missing durable decision")
				}
				return nil
			}))
			if deleted == 0 {
				check(os.Remove(left + "/chat"))
				deleted++
			}
		case "publish-target":
			if fd != dst || req.Operation != op || req.SessionID != copyID || deleted != 1 {
				t.Fatal("early publish")
			}
			if fail == "publish" {
				return ""
			}
			check(os.Rename(right+"/staged", right+"/chat"))
			published++
		default:
			t.Fatal(req.Action)
		}
		context := moveDigest(body)
		if req.Action == fail {
			context = "another request"
		}
		signed, err := moveSign(fd, ctx.Server, owner, context, reply)
		check(err)
		return string(signed)
	}
	run := func(action string, want int) json.RawMessage {
		t.Helper()
		defer moveOwner(hub, relayFrame{Op: "move-owner-stop"})
		frame := relayFrame{Op: action, ServerID: owner, Body: moveJSON(input)}
		for i := 0; i < 24; i++ {
			data, err := moveOwner(hub, frame)
			check(err)
			var step struct {
				Status     int
				Body       json.RawMessage
				Peer, Wire string
			}
			check(json.Unmarshal(data, &step))
			if step.Status != 0 {
				if step.Status != want {
					t.Fatalf("%s with %q: %d %s", action, fail, step.Status, step.Body)
				}
				return step.Body
			}
			frame = relayFrame{Op: "move-owner-next", Content: exchange(step.Peer, step.Wire)}
		}
		t.Fatal("too many steps")
		return nil
	}
	// Losing owner approval stops the exchange while the first call is
	// pending. Reusing the profile must not resume that request.
	_, err := moveOwner(hub, relayFrame{Op: "move-owner-start", ServerID: owner, Body: moveJSON(input)})
	check(err)
	_, err = moveOwner(hub, relayFrame{Op: "move-owner-stop"})
	check(err)
	for _, bad := range []string{"plan", "projects"} {
		fail = bad
		if !bytes.Contains(run("move-owner-start", 409), []byte("insecure_route")) {
			t.Fatal("unverified reply")
		}
	}
	fail = ""
	if !bytes.Contains(run("move-owner-plan", 200), []byte(b.Directory)) {
		t.Fatal("missing checkout")
	}
	input.Directory += "/other"
	run("move-owner-start", 404)
	input.Directory = b.Directory
	if _, err := os.Stat(home + "/machine-work"); !os.IsNotExist(err) {
		t.Fatal("journal before verified plan")
	}
	fail = "receipt"
	run("move-owner-start", 409)
	if _, err := os.Stat(right + "/staged"); !os.IsNotExist(err) {
		t.Fatal("orphaned stage")
	}
	original, err := os.ReadFile(left + "/chat")
	check(err)
	if !bytes.Equal(original, exported) || deleted != 0 {
		t.Fatal("lost original")
	}
	fail = "publish"
	run("move-owner-start", 503)
	if staged != 2 || published != 0 || deleted != 1 {
		t.Fatal("incorrect interrupted state")
	}
	fail = ""
	result := run("move-owner-start", 200)
	if !bytes.Contains(result, []byte(copyID)) || !bytes.Contains(run("move-owner-redirect", 200), []byte(copyID)) {
		t.Fatal("missing redirect")
	}
	if !bytes.Contains(run("move-owner-start", 409), []byte("session_moved")) {
		t.Fatal("already published")
	}
	if staged != 2 || published != 1 || deleted != 1 {
		t.Fatal("repeated import")
	}
	data, err := os.ReadFile(right + "/chat")
	check(err)
	if !bytes.Contains(data, []byte("Keep <&> this")) {
		t.Fatal("lost transcript")
	}
	journal, err := os.ReadFile(home + "/machine-work/session-moves.json")
	check(err)
	if bytes.Contains(journal, []byte("Keep")) || !bytes.Contains(journal, []byte(`"jobs":{}`)) {
		t.Fatal("unclean journal")
	}
}

// The import sets the busy time back to the idle time. A sign the user already
// answered would then look fresh on the other machine.
func TestMoveWaitingSign(t *testing.T) {
	moved := func(at, idle, busy int) bool {
		raw, err := ownerPayload(moveJSON(ownerObject{"info": ownerObject{"id": "old",
			"location": ownerObject{"directory": "/src"}, "time": ownerObject{"idle": idle, "busy": busy},
			"metadata": ownerObject{"openchamber": ownerObject{"turnSigns": ownerObject{"forMessageID": "msg_a", "at": at, "waits_reader": true}}}},
			"messages": []ownerObject{}}), "/src", "/dst", "old", "copy", ownerObject{"operation": "op"})
		if err != nil {
			t.Fatal(err)
		}
		return bytes.Contains(raw, []byte(`"turnSigns"`))
	}
	if !moved(50, 40, 30) || !moved(50, 50, 50) {
		t.Fatal("an open question lost its sign")
	}
	if moved(50, 40, 60) || moved(50, 60, 30) {
		t.Fatal("an answered question kept its sign")
	}
}
