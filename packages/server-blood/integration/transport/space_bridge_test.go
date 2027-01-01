package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// Stands in for `docker exec`: prints the token or carries bytes to the server.
func TestSpaceProcess(t *testing.T) {
	addr := os.Getenv("OC_SPACE_PROCESS")
	if addr == "" {
		t.Skip("only as a child of the tests below")
	}
	if strings.Contains(strings.Join(os.Args, " "), "/bin/cat") {
		os.Stdout.WriteString(strings.Repeat("t", 40) + "\n")
		os.Exit(0)
	}
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		os.Stderr.WriteString("ECONNREFUSED")
		os.Exit(1)
	}
	go func() { io.Copy(conn, os.Stdin); os.Exit(0) }()
	io.Copy(os.Stdout, conn)
	os.Exit(0)
}

func spaceProcess(addr string) []string {
	return []string{"/usr/bin/env", "OC_SPACE_PROCESS=" + addr, os.Args[0], "-test.run=^TestSpaceProcess$", "--"}
}

// The first cookie has expired already, so one new sign-in is needed.
func spaceServer(t *testing.T, signed *atomic.Int32, answer http.HandlerFunc) *httptest.Server {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != spaceHost || r.Header.Get("Origin") != "" && r.Header.Get("Upgrade") == "" {
			t.Errorf("host %q origin %q", r.Host, r.Header.Get("Origin"))
		}
		if r.URL.Path == "/auth/session" {
			http.SetCookie(w, &http.Cookie{Name: "s", Value: strconv.Itoa(int(signed.Add(1))), MaxAge: 3600})
			return
		}
		if c, err := r.Cookie("s"); err != nil || c.Value == "1" {
			w.WriteHeader(401)
			return
		}
		answer(w, r)
	}))
	t.Cleanup(server.Close)
	return server
}

var spaceSerial atomic.Uint64

func spaceSay(t *testing.T, id string, head spaceHead, grant *spaceGrant, more string) (net.Conn, *bufio.Reader) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	here, err := net.Dial("tcp", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	there, err := listener.Accept()
	if err != nil {
		t.Fatal(err)
	}
	head.ID, head.Serial = id, spaceSerial.Add(1)
	c := &spaceCall{spaceHead: head, client: there, grant: make(chan *spaceGrant, 1)}
	c.ctx, c.cancel = context.WithCancel(context.Background())
	spaceRegistry.Lock()
	c.generation = spaceRegistry.generation
	spaceRegistry.calls[c.Serial] = c
	spaceRegistry.running.Add(1)
	spaceRegistry.Unlock()
	c.grant <- grant
	go c.run([]byte(more))
	t.Cleanup(func() { here.Close() })
	here.SetReadDeadline(time.Now().Add(20 * time.Second))
	return here, bufio.NewReader(here)
}

func spaceAsked(t *testing.T, id string, head spaceHead, grant *spaceGrant, more string) (*http.Response, string) {
	t.Helper()
	_, src := spaceSay(t, id, head, grant, more)
	res, err := http.ReadResponse(src, nil)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	return res, string(body)
}

const spaceTop = " HTTP/1.1\r\nHost: " + spaceHost + "\r\n"

func TestSpaceRequests(t *testing.T) {
	var signed atomic.Int32
	inside := spaceServer(t, &signed, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/away":
			http.Redirect(w, r, "/elsewhere", 302)
		case "/api/page":
			w.Header().Set("Content-Type", "text/html")
			w.Header().Set("Set-Cookie", "x=1")
			w.Header().Set("X-Next-Cursor", "n")
			io.WriteString(w, "<p>")
		default:
			body, _ := io.ReadAll(r.Body)
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode([]string{r.Method, r.URL.String(), string(body), r.Header.Get("User-Agent")})
		}
	})
	grant := &spaceGrant{Argv: spaceProcess(inside.Listener.Addr().String())}
	head := func(line string) spaceHead {
		return spaceHead{Wire: line + spaceTop + "\r\n", Extra: [][2]string{{"X-Robots-Tag", "noindex"}}}
	}
	res, body := spaceAsked(t, "a00000000001", head("GET /api/x?a=1"), grant, "")
	if res.StatusCode != 200 || body != `["GET","/api/x?a=1","",""]`+"\n" || res.Header.Get("X-Robots-Tag") != "noindex" || signed.Load() != 2 {
		t.Fatal(res.StatusCode, body, res.Header, signed.Load())
	}
	res, body = spaceAsked(t, "a00000000001", head("GET /api/page"), grant, "")
	if body != "<p>" || res.Header.Get("Content-Type") != "text/plain; charset=utf-8" || res.Header.Get("Set-Cookie") != "" ||
		res.Header.Get("X-Next-Cursor") != "n" || res.Header.Get("Content-Security-Policy") != "default-src 'none'; sandbox" {
		t.Fatal(body, res.Header)
	}
	post := spaceHead{Wire: "POST /api/y" + spaceTop + "Content-Length: 4\r\n\r\n", Body: true}
	if _, body = spaceAsked(t, "a00000000001", post, grant, "body"); body != `["POST","/api/y","body",""]`+"\n" {
		t.Fatal(body)
	}
	if signed.Load() != 2 {
		t.Fatal("the session is not shared", signed.Load())
	}
	signed.Store(0)
	fail := func(id string, h spaceHead, g *spaceGrant, more string, status int, want string) {
		t.Helper()
		if res, body := spaceAsked(t, id, h, g, more); res.StatusCode != status || body != want {
			t.Fatal(res.StatusCode, body)
		}
	}
	fail("a00000000001", head("GET /api/away"), grant, "", 502, `{"error":"The server inside the space answered with a redirect, which is not followed","code":"space_redirected"}`)
	fail("a00000000002", post, grant, "body", 503, `{"error":"The session with the server inside the space had expired and was renewed. Send the request again.","code":"space_session_expired"}`)
	fail("a00000000003", head("GET /api/x"), &spaceGrant{Status: 503, Code: "space_not_running", Message: "Space <a>"}, "", 503, `{"error":"Space <a>","code":"space_not_running"}`)
	dead, _ := net.Listen("tcp", "127.0.0.1:0")
	dead.Close()
	fail("a00000000004", head("GET /api/x"), &spaceGrant{Argv: spaceProcess(dead.Addr().String())}, "", 502,
		`{"error":"The server inside the space could not be reached: /usr/bin/env OC_SPACE_PROCESS=`+dead.Addr().String()+` exited with code 1: ECONNREFUSED","code":"space_unreachable"}`)
	secret := spaceHead{Wire: "POST /api/openchamber/secret/answer" + spaceTop + "Content-Length: 15\r\n\r\n", Body: true, Secret: true}
	if res, body := spaceAsked(t, "a00000000001", secret, grant, `{"value":"abc"}`); res.StatusCode != 403 || !strings.Contains(body, `"code":"insecure_connection"`) {
		t.Fatal(res.StatusCode, body)
	}
	a := spaceInside{ID: "a00000000001", Method: "DELETE", Path: "/api/z", Argv: grant.Argv, Seconds: 5, Limit: 100}
	if status, out, err := a.ask(); status != 200 || err != nil || string(out) != `["DELETE","/api/z","",""]`+"\n" {
		t.Fatal(status, string(out), err)
	}
	a.Limit = 5
	if _, _, err := a.ask(); err == nil || spaceFaultOf(err).code != "answer_too_large" {
		t.Fatal(err)
	}
}

func TestSpaceSocket(t *testing.T) {
	var signed atomic.Int32
	inside := spaceServer(t, &signed, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/event/ws" {
			w.WriteHeader(403)
			return
		}
		conn, src, err := w.(http.Hijacker).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer conn.Close()
		io.WriteString(conn, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nX-Inner: 1\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\nfirst")
		word := make([]byte, 4)
		io.ReadFull(src, word)
		conn.Write(append([]byte("-"), word...))
	})
	grant := &spaceGrant{Argv: spaceProcess(inside.Listener.Addr().String())}
	head := func(path string) spaceHead {
		return spaceHead{WS: true, Wire: "GET " + path + spaceTop + "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n"}
	}
	_, src := spaceSay(t, "b00000000001", head("/api/terminal/ws"), grant, "echo")
	all, _ := io.ReadAll(src)
	top, rest, _ := strings.Cut(string(all), "\r\n\r\n")
	if !strings.HasPrefix(top, "HTTP/1.1 101 ") || strings.Contains(top, "X-Inner") || rest != "first-echo\x88\x0e\x03\xf4space_closed" {
		t.Fatalf("%q %q", top, rest)
	}
	res, body := spaceAsked(t, "b00000000001", head("/api/event/ws"), grant, "")
	if res.StatusCode != 403 || body != `{"error":"The server inside the space refused the socket with status 403.","code":"space_socket_refused"}` {
		t.Fatal(res.StatusCode, body)
	}
}

func TestSpaceFollow(t *testing.T) {
	const id = "c00000000001"
	const control = "/api/openchamber/events"
	const queue = `{"type":"openchamber:message-queue.updated","properties":{"revision":1}}`
	var signed atomic.Int32
	release := make(chan struct{})
	inside := spaceServer(t, &signed, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/openchamber/space-task-title":
			io.WriteString(w, `{"title":"Named earlier"}`)
			return
		case "/api/sessions/status":
			io.WriteString(w, `{"sessions":{}}`)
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
	})
	argv := spaceProcess(inside.Listener.Addr().String())
	var seen []spaceNote
	until := func(path, kinds string) {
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
				missing = missing || !slices.ContainsFunc(seen, func(n spaceNote) bool { return n.ID == id && n.Path == path && n.Kind == kind })
			}
			if !missing {
				return
			}
			if time.Now().After(end) {
				t.Fatalf("waiting for %s, have %v", kinds, seen)
			}
		}
	}
	if !followStart(id, control, argv) || followStart(id, control, argv) || !followStart(id, followEvents, argv) {
		t.Fatal("one stream of a kind for each space")
	}
	until(control, "connected title event")
	until(followEvents, "connected status event")
	for _, note := range seen {
		if note.Path == control && strings.Contains(note.Data, "private") || note.Kind == "title" && note.Data != `{"title":"Named earlier"}` || note.Kind == "status" && note.At == 0 {
			t.Fatal(note)
		}
	}
	// The server inside closes. Only Blood may connect again.
	seen = nil
	close(release)
	until(control, "gone")
	until(followEvents, "gone")
	release = make(chan struct{})
	seen = nil
	if !followStart(id, control, argv) {
		t.Fatal("the ended stream still counts")
	}
	until(control, "connected")
	followStop(id)
	until(control, "gone")
}
