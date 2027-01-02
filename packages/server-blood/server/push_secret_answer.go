package main

import (
	"bytes"
	"encoding/json"
	"encoding/json/jsontext"
	"strings"
)

// machine-work/secret-answer.ts: the hub seals what a person typed for one
// waiting card, and only the machine of that card opens it, for that call only.
// A session ID never holds ':', so the call ID cannot shift the boundary.
func secretAnswer(dir int, in relayFrame) ([]byte, error) {
	var request struct {
		Session, Call, Sealed string
		Answer                json.RawMessage
		Proof                 projectProof
	}
	defer clear(in.Body)
	if !jsontext.Value(in.Body).IsValid() || json.Unmarshal(in.Body, &request) != nil ||
		request.Session == "" || request.Call == "" || strings.Contains(request.Session, ":") {
		return nil, badPush
	}
	defer clear(request.Answer)
	purpose := func(server string) []byte {
		// JSON.stringify leaves <, > and & as they are, json.Marshal does not.
		var aad bytes.Buffer
		encoder := json.NewEncoder(&aad)
		encoder.SetEscapeHTML(false)
		encoder.Encode([]string{server, "secret-answer:" + request.Session + ":" + request.Call})
		return bytes.TrimSuffix(aad.Bytes(), []byte("\n"))
	}
	switch in.Op {
	case "secret-seal":
		recipient, err := request.Proof.verify(in.ServerID)
		if err != nil || len(request.Answer) == 0 || request.Answer[0] != '{' {
			return nil, badPush
		}
		sealed, err := projectSeal(recipient, request.Answer, purpose(in.ServerID))
		if err != nil {
			return nil, err
		}
		return json.Marshal(map[string]string{"sealed": sealed})
	case "secret-open":
		own, _, key, err := projectKeys(dir)
		if err != nil {
			return nil, err
		}
		plain, err := projectOpen(key, request.Sealed, purpose(own))
		if err != nil {
			return nil, err
		}
		if !jsontext.Value(plain).IsValid() || plain[0] != '{' {
			clear(plain)
			return nil, badPush
		}
		return plain, nil
	}
	return nil, badPush
}
