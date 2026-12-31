// What this computer sends to a paired machine over Relay. The machine's own
// host has no such list: its listener checks the key as on a direct connection.
package main

import (
	"encoding/hex"
	"encoding/json"
	"encoding/json/jsontext"
	"strings"
)

type relayRequest struct {
	Method, Path, Query string
	HasBody             bool
	Headers             map[string]string
}

func (head relayRequest) bodyLimit() int {
	if relaySession(head) {
		return 1048576
	}
	if head.Path == "/api/experimental/fs/watch" {
		return 32768
	}
	if head.Method == "PUT" {
		return 4096
	}
	return 65536
}

func pairingRequest(raw []byte) bool {
	var head relayRequest
	if !jsontext.Value(raw).IsValid() || json.Unmarshal(raw, &head) != nil || head.Method != "POST" ||
		head.Path != "/api/client-auth/pairing/redeem" || head.Query != "" || !head.HasBody {
		return false
	}
	for name := range head.Headers {
		switch name {
		case "content-type", "accept", "x-openchamber-tunnel-accept-encoding":
		default:
			return false
		}
	}
	return strings.Split(head.Headers["content-type"], ";")[0] == "application/json"
}

func machineRequest(raw []byte) (relayRequest, bool) {
	var head relayRequest
	if !jsontext.Value(raw).IsValid() || json.Unmarshal(raw, &head) != nil {
		return head, false
	}
	if relayBackground(head) || relayWaits(head) || relaySession(head) {
		return head, true
	}
	if head.Query != "" && !(head.Method == "GET" && head.Path == "/api/openchamber/node/status" && head.Query == "confirm=1") {
		return head, false
	}
	create := head.Method == "POST" && head.Path == "/api/session"
	if create && (head.Headers["x-opencode-directory"] == "" || head.Headers["x-opencode-directory-encoding"] != "uri") {
		return head, false
	}
	write := create || head.Method == "PUT" && (head.Path == "/api/openchamber/node/icon" || head.Path == "/api/openchamber/node/slots")
	if head.HasBody != write || write && strings.Split(head.Headers["content-type"], ";")[0] != "application/json" {
		return head, false
	}
	for name := range head.Headers {
		switch name {
		case "authorization", "accept", "x-openchamber-tunnel-accept-encoding":
		case "x-opencode-directory", "x-opencode-directory-encoding":
			if !create {
				return head, false
			}
		case "content-type":
			if !write {
				return head, false
			}
		default:
			return head, false
		}
	}
	auth := head.Headers["authorization"]
	if head.Method == "GET" && head.Path == "/health" {
		return head, auth == ""
	}
	if !strings.HasPrefix(auth, "Bearer oc_client_") || len(auth) != 60 {
		return head, false
	}
	if write {
		return head, true
	}
	if head.Method == "GET" {
		return head, head.Path == "/api/openchamber/node/status" || head.Path == "/api/client-auth/clients" || head.Path == "/api/openchamber/node/projects"
	}
	id, found := strings.CutPrefix(head.Path, "/api/client-auth/clients/")
	_, err := hex.DecodeString(id)
	return head, head.Method == "DELETE" && found && len(id) == 24 && err == nil
}

// Only fixed pairing and machine operations reach the bound listener. Blood
