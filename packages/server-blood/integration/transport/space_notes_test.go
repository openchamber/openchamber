package main

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"ocplace/plat"
)

// Windows read the list on each note, so the last one must come after the
// result is stored and the run is over. No daemon answers in this sandbox.
func TestSetupNotes(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	d, err := plat.OpenDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	h := &placeHandle{dir: os.NewFile(uintptr(d), "profile")}
	defer h.dir.Close()
	h.ID, h.Space, h.Workspace, h.State = "a1b2c3d4e5f6", strings.Repeat("a", 64), "/spaces/a1b2c3d4e5f6/app", "running"
	if _, err := setupStart(h, `["secret-command"]`); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(20 * time.Second)
	for {
		spaceNotes.Lock()
		count := len(spaceNotes.setup)
		spaceNotes.Unlock()
		if count == 2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("notes", count)
		}
		time.Sleep(5 * time.Millisecond)
	}
	// Without Docker the command fails. That is stored before the last note.
	if _, running := setupRuns.Load(h.Space); running {
		t.Fatal("the last note came before the run ended")
	}
	raw, err := os.ReadFile(filepath.Join(dir, "setup-"+h.Space))
	if err != nil || !strings.Contains(string(raw), `"failed"`) {
		t.Fatal("result not stored", err)
	}
	data, _ := json.Marshal(spaceNotes.setup)
	if string(data) != `["a1b2c3d4e5f6","a1b2c3d4e5f6"]` {
		t.Fatal(string(data))
	}
	spaceNotes.setup = nil
}

// Stands in for `docker exec`: prints the token or carries bytes to the server.
func TestFollowBridge(t *testing.T) {
	addr := os.Getenv("OC_FOLLOW_BRIDGE")
	if addr == "" {
		t.Skip("only as a child of TestFollow")
	}
	if strings.Contains(strings.Join(os.Args, " "), "/bin/cat") {
		os.Stdout.WriteString(strings.Repeat("t", 40) + "\n")
		os.Exit(0)
	}
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		os.Exit(1)
	}
	go func() { io.Copy(conn, os.Stdin); os.Exit(0) }()
	io.Copy(os.Stdout, conn)
	os.Exit(0)
}

func TestFollow(t *testing.T) {
	const id = "a1b2c3d4e5f6"
	const queue = `{"type":"openchamber:message-queue.updated","properties":{"revision":1}}`
	var signedIn atomic.Int32
	release := make(chan struct{})
	inside := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/auth/session" {
			signedIn.Add(1)
			http.SetCookie(w, &http.Cookie{Name: "s", Value: strconv.Itoa(int(signedIn.Load())), MaxAge: 3600})
			return
		}
		// The first cookie has expired already, so one new sign-in is needed.
		if c, err := r.Cookie("s"); err != nil || c.Value == "1" {
			w.WriteHeader(401)
			return
		}
		if r.URL.Path == "/api/openchamber/space-task-title" {
			io.WriteString(w, `{"title":"Named earlier"}`)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		// Split mid-frame, with a heartbeat and a notice nobody asked for.
		for _, part := range []string{": hi\n\ndata: {\"type\":\"openchamber:notification\",\"properties\":{\"body\":\"private\"}}\n\n", "data: " + queue[:20], queue[20:] + "\n\n"} {
			io.WriteString(w, part)
			w.(http.Flusher).Flush()
			time.Sleep(20 * time.Millisecond)
		}
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer inside.Close()
	argv := []string{"/usr/bin/env", "OC_FOLLOW_BRIDGE=" + inside.Listener.Addr().String(), os.Args[0], "-test.run=^TestFollowBridge$", "--"}
	var seen []spaceNote
	until := func(kinds string) {
		t.Helper()
		for end := time.Now().Add(20 * time.Second); ; time.Sleep(5 * time.Millisecond) {
			if size := followTake(nil); size > 0 {
				buf, notes := make([]byte, size+4096), []spaceNote{}
				if json.Unmarshal(buf[:followTake(buf)], &notes) != nil {
					t.Fatal("notes unreadable")
				}
				seen = append(seen, notes...)
			}
			missing := false
			for _, kind := range strings.Fields(kinds) {
				missing = missing || !slices.ContainsFunc(seen, func(n spaceNote) bool { return n.ID == id && n.Kind == kind })
			}
			if !missing {
				return
			}
			if time.Now().After(end) {
				t.Fatalf("waiting for %s, have %v", kinds, seen)
			}
		}
	}
	if !followStart(id, argv) || followStart(id, argv) {
		t.Fatal("one connection per space")
	}
	until("connected title event")
	for _, note := range seen {
		if note.Kind == "event" && note.Data != queue || note.Kind == "title" && note.Data != "Named earlier" || strings.Contains(note.Data, "private") {
			t.Fatal(note)
		}
	}
	if seen[0].Kind != "connected" {
		t.Fatal("a change came before the connection notice", seen)
	}
	// The server inside closes. Only Blood may connect again.
	seen = nil
	close(release)
	until("gone")
	if n := signedIn.Load(); n != 2 {
		t.Fatal("sign-ins", n)
	}
	// A stopped space or a switched-off feature ends the connection at once.
	release = make(chan struct{})
	seen = nil
	if !followStart(id, argv) {
		t.Fatal("the ended connection still counts")
	}
	until("connected")
	ocspaceio_unfollow()
	until("gone")
}
