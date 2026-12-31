package main

import (
	"net/url"
	"strings"
	"time"
)

// Sending a message can wait for the machine to choose a model.
const relaySessionWait = 60 * time.Second

func relayID(value, prefix string) bool {
	if len(value) <= len(prefix) || len(value) > 256 || !strings.HasPrefix(value, prefix) {
		return false
	}
	for _, c := range value {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}

// Whether the path is a chat write of the hub, and whether it carries JSON.
// The receiving server checks the folder, the chat and the hub's key.
func relaySessionPath(method, path string) (known, body bool) {
	if parts := strings.Split(strings.TrimPrefix(path, "/api/session/"), "/"); strings.HasPrefix(path, "/api/session/") {
		if !relayID(parts[0], "ses_") {
			return false, false
		}
		action := strings.Join(parts[1:], "/")
		if method == "DELETE" {
			return action == "" && len(parts) == 1 || action == "revert", false
		}
		if method != "POST" {
			return false, false
		}
		switch action {
		case "model", "agent", "prompt", "command", "synthetic", "compact", "view", "fork", "revert/stage", "revert/conversation-only":
			return true, true
		case "interrupt", "background", "revert/commit":
			return true, false
		}
		return len(parts) == 4 && parts[1] == "form" && relayID(parts[2], "") && parts[3] == "reply", true
	}
	if rest, ok := strings.CutPrefix(path, "/api/message-queue/sessions/"); ok {
		parts := strings.Split(rest, "/")
		for _, part := range parts {
			if !relayID(part, "") {
				return false, false
			}
		}
		switch {
		case len(parts) == 1:
			return method == "DELETE", false
		case len(parts) == 2 && parts[1] == "items":
			return method == "POST", true
		case len(parts) == 2 && parts[1] == "take":
			return method == "POST", false
		case len(parts) == 2 && parts[1] == "order":
			return method == "PUT", true
		case len(parts) == 3 && (parts[1] == "items" || parts[1] == "enqueues"):
			return method == "DELETE", false
		case len(parts) == 4 && parts[1] == "items" && parts[3] == "take":
			return method == "POST", false
		}
		return false, false
	}
	if id, ok := strings.CutPrefix(path, "/api/permission-auto-accept/sessions/"); ok {
		return method == "PUT" && relayID(id, "ses_"), true
	}
	if method != "POST" {
		return false, false
	}
	switch path {
	case "/api/openchamber/sessions/archive", "/api/openchamber/sessions/unarchive", "/api/session-knowledge/sync", "/api/session-knowledge/pin":
		return true, true
	}
	rest, ok := strings.CutPrefix(path, "/api/openchamber/sessions/")
	id, action, _ := strings.Cut(rest, "/")
	if !ok || !relayID(id, "ses_") {
		return false, false
	}
	return action == "metadata" || action == "metadata/compare-and-set" || action == "links" || action == "delete-if-archived", true
}

func relaySession(head relayRequest) bool {
	known, body := relaySessionPath(head.Method, head.Path)
	if !known || head.HasBody != body {
		return false
	}
	if head.Query != "" && !(strings.HasSuffix(head.Path, "/interrupt") && (head.Query == "resume=true" || head.Query == "resume=false")) {
		return false
	}
	for name := range head.Headers {
		switch name {
		case "authorization", "accept", "x-openchamber-tunnel-accept-encoding", "x-opencode-directory", "x-opencode-directory-encoding":
		case "content-type":
			if !body {
				return false
			}
		default:
			return false
		}
	}
	auth := head.Headers["authorization"]
	if !strings.HasPrefix(auth, "Bearer oc_client_") || len(auth) != 60 ||
		body && strings.Split(head.Headers["content-type"], ";")[0] != "application/json" {
		return false
	}
	root, err := url.PathUnescape(head.Headers["x-opencode-directory"])
	return err == nil && root != "" && !strings.ContainsAny(root, "\x00\r\n") && head.Headers["x-opencode-directory-encoding"] == "uri"
}

func relayWait(head relayRequest) time.Duration {
	if relaySession(head) {
		return relaySessionWait
	}
	return 5 * time.Second
}
