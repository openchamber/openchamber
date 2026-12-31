package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestSecretAnswerOpensOnlyForItsCall(t *testing.T) {
	open := func() (*os.File, string) {
		t.Helper()
		profile, err := os.Open(t.TempDir())
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { profile.Close() })
		signer, signing := testPair(t)
		_, encryption := testPair(t)
		data := []byte(`{"signingKey":` + signing + `,"encryptionKey":` + encryption + `}`)
		if err := os.WriteFile(profile.Name()+"/"+pushIdentityFile, data, 0600); err != nil {
			t.Fatal(err)
		}
		return profile, relayIdentity(signer)
	}
	machine, id := open()
	other, otherID := open()
	key := func(at *os.File, id string) json.RawMessage {
		t.Helper()
		proof, err := projectTransfer(int(at.Fd()), relayFrame{Op: "project-key", ServerID: id, Body: json.RawMessage(`{}`)})
		if err != nil {
			t.Fatal(err)
		}
		return proof
	}
	call := func(at *os.File, op, id string, body syncMap) (string, error) {
		data, err := secretAnswer(int(at.Fd()), relayFrame{Op: op, ServerID: id, Body: syncJSON(body)})
		return string(data), err
	}
	const answer = `{"values":{"TOKEN":"маркер <&> \"1\""},"remember":[]}`
	wire, err := call(other, "secret-seal", id, syncMap{"session": "ses_a", "call": "c:<1>", "proof": key(machine, id), "answer": json.RawMessage(answer)})
	if err != nil {
		t.Fatal(err)
	}
	var sent struct{ Sealed string }
	if json.Unmarshal([]byte(wire), &sent) != nil || sent.Sealed == "" || strings.Contains(wire, "TOKEN") {
		t.Fatal("the answer is not sealed")
	}
	plain, err := call(machine, "secret-open", id, syncMap{"session": "ses_a", "call": "c:<1>", "sealed": sent.Sealed})
	var got, want any
	if err != nil || json.Unmarshal([]byte(plain), &got) != nil || json.Unmarshal([]byte(answer), &want) != nil || string(syncJSON(got)) != string(syncJSON(want)) {
		t.Fatal("the machine cannot read the answer")
	}
	for name, body := range map[string]syncMap{
		"another call":    {"session": "ses_a", "call": "c:<2>", "sealed": sent.Sealed},
		"another session": {"session": "ses_b", "call": "c:<1>", "sealed": sent.Sealed},
		"moved boundary":  {"session": "ses_a:c", "call": "<1>", "sealed": sent.Sealed},
		"changed":         {"session": "ses_a", "call": "c:<1>", "sealed": sent.Sealed[:len(sent.Sealed)-4] + "AAAA"},
	} {
		if _, err := call(machine, "secret-open", id, body); err == nil {
			t.Errorf("%s: opened", name)
		}
	}
	if _, err := call(other, "secret-open", otherID, syncMap{"session": "ses_a", "call": "c:<1>", "sealed": sent.Sealed}); err == nil {
		t.Error("another machine opened the answer")
	}
	// A key signed by someone else never gets the value.
	if _, err := call(other, "secret-seal", id, syncMap{"session": "ses_a", "call": "c", "proof": key(other, otherID), "answer": json.RawMessage(answer)}); err == nil {
		t.Error("sealed to another machine")
	}
}
