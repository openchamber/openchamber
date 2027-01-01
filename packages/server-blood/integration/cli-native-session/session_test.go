package main

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
)

func TestPasswordFileReading(t *testing.T) {
	path := filepath.Join(t.TempDir(), "password")
	want := strings.Repeat("b", 32)
	write := func(value string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write("\ufeff \t" + want + "\r\n")
	if got, err := readPasswordFile(path); err != nil || got != want {
		t.Fatal("password file was not trimmed")
	}
	for _, invalid := range []string{"", " \r\n", want + "\x00", want + "\xff", strings.Repeat("d", 65537)} {
		write(invalid)
		if got, err := readPasswordFile(path); err == nil || got != "" {
			t.Fatal("invalid file allowed a password")
		}
	}
}

func TestJSONStatusFirstAndNullPreserved(t *testing.T) {
	raw, err := statusFirstJSON(object{
		"defaultModel": nil, "defaultVariant": nil, "defaultAgent": nil,
		"favoriteModels": []any{},
	})
	if err != nil {
		t.Fatal(err)
	}
	text := string(raw)
	if !strings.HasPrefix(text, "{\n  \"status\": \"ok\",") {
		t.Fatalf("status is not the first key: %s", text)
	}
	for _, want := range []string{`"defaultModel": null`, `"defaultVariant": null`, `"defaultAgent": null`} {
		if !strings.Contains(text, want) {
			t.Fatalf("missing %s in %s", want, text)
		}
	}
	errRaw, err := statusFirstJSON(object{"status": "error", "error": object{"message": "no"}})
	if err != nil || !strings.HasPrefix(string(errRaw), "{\n  \"status\": \"error\",") {
		t.Fatalf("error status is not first: %s %v", errRaw, err)
	}
	versionRaw, err := json.Marshal(versionResponse("1.2.3"))
	if err != nil || string(versionRaw) != `{"status":"ok","version":"1.2.3"}` {
		t.Fatalf("wrong version response: %s %v", versionRaw, err)
	}
}

func TestRetargetPreservesUnspecifiedScheduleOptions(t *testing.T) {
	c := command{input: object{}}
	c.taskInput(c.options("schedule", []string{"schedule", "update", "--target-session", " ses_new "}))
	if !reflect.DeepEqual(c.input, object{"targetSessionId": "ses_new"}) {
		t.Fatalf("retarget overwrote other settings: %v", c.input)
	}
	c.input = object{}
	c.taskInput(c.options("schedule", []string{"schedule", "create", "--goal", "--goal-token-budget=2000"}))
	if !reflect.DeepEqual(c.input, object{"goal": true, "goalTokenBudget": 2000, "disabled": false}) {
		t.Fatalf("wrong initial goal settings: %v", c.input)
	}
}

func TestForkWaitStaysWithTheAssignedPrompt(t *testing.T) {
	c := command{id: "ses_parent", directory: "/project"}
	receipt := object{"sessionId": "ses_child", "directory": "/project"}
	if !c.forkChild(receipt) || c.forkChild(object{"sessionId": c.id, "directory": c.directory}) ||
		c.forkChild(object{"sessionId": "ses_child", "directory": "/other"}) {
		t.Fatal("fork receipt must name a different session in the same directory")
	}
	rows := []object{
		{"role": "assistant", "id": "previous"},
		{"role": "user", "id": "msg_sent"},
		{"role": "user", "id": "msg_next"},
		{"role": "assistant", "id": "next"},
	}
	if reply, found, started := answer(rows, "msg_sent"); reply != nil || !found || !started {
		t.Fatal("another turn started without an attributable reply")
	}
	// The first idle read can predate delivery, and the short history page
	// can already have lost the prompt by the time the CLI reads it.
	var dispatches, statuses atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Action string
			Input  object
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Error(err)
			return
		}
		result := object{"sessionId": "ses_child", "directory": "/project", "sessionStatus": object{"type": "idle"}}
		if req.Action != "session.fork" && req.Input["sessionId"] != "ses_child" {
			t.Error("polled the source instead of its fork")
		}
		switch req.Action {
		case "session.fork":
			dispatches.Add(1)
			result["action"], result["sourceSessionId"] = "fork", "ses_parent"
			result["promptDispatched"], result["assignmentId"] = true, "msg_sent"
		case "session.status":
			statuses.Add(1)
		case "session.messages":
			history := []object{rows[1]}
			for i := range 25 {
				history = append(history, object{"role": "assistant", "id": "msg_" + strconv.Itoa(i), "completedAt": 17})
			}
			history = append(history, rows[2:]...)
			if req.Input["limit"] == float64(25) {
				history = history[len(history)-25:]
			}
			result["messages"] = history
		default:
			t.Errorf("unexpected action %s", req.Action)
		}
		json.NewEncoder(w).Encode(result)
	}))
	defer server.Close()
	c.port, c.client = server.Listener.Addr().(*net.TCPAddr).Port, server.Client()
	c.action, c.input = "fork", object{"sessionId": c.id, "directory": c.directory, "prompt": "hello"}
	c.wait, c.assistant, c.timeout = true, true, 3
	if text(child(c.run(), "lastAssistantMessage"), "id") != "msg_24" || statuses.Load() < 2 || dispatches.Load() != 1 {
		t.Fatal("expected one fork, a fresh idle confirmation and the assigned reply")
	}
}

func TestOwnerMatchesTheAcceptedConnection(t *testing.T) {
	// The address the server listens on, and the one its commands dial.
	for bound, dialed := range map[string]string{"127.0.0.1": "", "0.0.0.0": "127.0.0.1", "::": "127.0.0.1", "::1": "::1"} {
		t.Run(bound, func(t *testing.T) {
			listener, err := net.Listen("tcp", net.JoinHostPort(bound, "0"))
			if err != nil {
				t.Skip(err)
			}
			defer listener.Close()
			o := owner{Port: listener.Addr().(*net.TCPAddr).Port, PID: os.Getpid(), Address: dialed}
			client, err := net.Dial("tcp", net.JoinHostPort(o.address(), strconv.Itoa(o.Port)))
			if err != nil {
				t.Fatal(err)
			}
			defer client.Close()
			conn, err := listener.Accept()
			if err != nil {
				t.Fatal(err)
			}
			defer conn.Close()
			port := client.LocalAddr().(*net.TCPAddr).Port
			if !o.accepted(t.Context(), port) || o.accepted(t.Context(), o.Port) {
				t.Fatal("expected only the registered connection")
			}
			o.PID = os.Getppid()
			if o.accepted(t.Context(), port) {
				t.Fatal("the parent process does not own the accepted socket")
			}
		})
	}
}
