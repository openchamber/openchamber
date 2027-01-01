package main

import (
	"bufio"
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const bridgeKey = "oc_client_bridge-test"

type bridgeEnd struct {
	t    *testing.T
	url  string
	pass string
}

func openBridge(t *testing.T, route map[string]any, server string) (bridgeEnd, machineError) {
	t.Helper()
	body, _ := json.Marshal(map[string]any{"route": route})
	raw, err := machineBridgeCall(relayFrame{Op: "machine-bridge", ServerID: server, Content: "absent", Key: bridgeKey, Message: "test", Body: body})
	if err != nil {
		t.Fatal(err)
	}
	var out struct {
		machineError
		Port int
		Pass string
	}
	json.Unmarshal(raw, &out)
	return bridgeEnd{t, fmt.Sprintf("http://127.0.0.1:%d", out.Port), out.Pass}, out.machineError
}

func (b bridgeEnd) ask(method, path string, body io.Reader, headers ...string) (*http.Response, error) {
	req, _ := http.NewRequestWithContext(b.t.Context(), method, b.url+path, body)
	req.Header.Set("Authorization", "Bearer "+bridgeKey)
	for i := 0; i < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	return http.DefaultClient.Do(req)
}

func (b bridgeEnd) text(method, path string, body io.Reader, headers ...string) string {
	b.t.Helper()
	res, err := b.ask(method, path, body, headers...)
	if err != nil {
		return "lost"
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		return "cut"
	}
	return fmt.Sprintf("%d %s", res.StatusCode, data)
}

func TestMachineBridgeDirect(t *testing.T) {
	var name atomic.Value
	name.Store("one")
	var secrets atomic.Int32
	machine := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" {
			if r.Header.Get("Authorization") != "" {
				t.Error("the key left before the machine named itself")
			}
			fmt.Fprintf(w, `{"serverId":%q}`, name.Load())
			return
		}
		if r.Header.Get(bridgeHeader) != "" {
			t.Error("the pass left this computer")
		}
		secrets.Add(1)
		io.Copy(w, r.Body)
	}))
	defer machine.Close()
	b, _ := openBridge(t, map[string]any{"kind": "direct", "url": machine.URL}, "one")
	if got := b.text("POST", "/echo?a=1", strings.NewReader("hello")); got != "200 hello" {
		t.Fatal(got)
	}
	for what, headers := range map[string][]string{"foreign key": {"Authorization", "Bearer other"}, "wrong pass": {bridgeHeader, "guess"}, "no key": {"Authorization", ""}} {
		if got := b.text("GET", "/echo", nil, headers...); !strings.HasPrefix(got, "401") {
			t.Error(what, got)
		}
	}
	name.Store("two")
	machine.CloseClientConnections()
	seen := secrets.Load()
	if got := b.text("POST", "/echo", strings.NewReader("x")); got != "lost" {
		t.Error("another machine answered", got)
	}
	if got := b.text("POST", "/echo", strings.NewReader("x"), bridgeHeader, b.pass); !strings.Contains(got, "599") || !strings.Contains(got, "server_mismatch") {
		t.Error(got)
	}
	if secrets.Load() != seen {
		t.Error("another machine got a request")
	}
	if _, refused := openBridge(t, map[string]any{"kind": "direct", "url": "http://203.0.113.9:3000"}, "one"); refused.Code != "https_required" {
		t.Error(refused)
	}
	gone, _ := net.Listen("tcp", "127.0.0.1:0")
	gone.Close()
	dead, _ := openBridge(t, map[string]any{"kind": "direct", "url": "http://" + gone.Addr().String()}, "one")
	if got := dead.text("GET", "/health", nil, bridgeHeader, dead.pass); !strings.Contains(got, "connect ECONNREFUSED "+gone.Addr().String()) {
		t.Error(got)
	}
}

func TestMachineBridgeSSH(t *testing.T) {
	machine := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" {
			io.WriteString(w, `{"serverId":"far"}`)
			return
		}
		io.WriteString(w, r.Host)
	}))
	defer machine.Close()
	tools := t.TempDir()
	t.Setenv("PATH", tools+":"+os.Getenv("PATH"))
	script := "#!/bin/bash\n[ \"$1\" = fail ] && { echo 'Permission denied (publickey).' >&2; exit 255; }\nexec 3<>/dev/tcp/" + strings.Replace(machine.Listener.Addr().String(), ":", "/", 1) + "\ncat <&3 & cat >&3\n"
	os.WriteFile(filepath.Join(tools, "ssh"), []byte(script), 0700)
	b, _ := openBridge(t, map[string]any{"kind": "ssh", "host": "127.0.0.1:4100", "args": []string{"-W"}}, "far")
	if got := b.text("GET", "/", nil); got != "200 127.0.0.1:4100" {
		t.Error(got)
	}
	bad, _ := openBridge(t, map[string]any{"kind": "ssh", "host": "127.0.0.1:4100", "args": []string{"fail"}}, "far")
	if got := bad.text("GET", "/health", nil, bridgeHeader, bad.pass); !strings.Contains(got, "exited with code 255: Permission denied (publickey).") {
		t.Error(got)
	}
}

func relayRoute(s *hostStand) map[string]any {
	point := s.encryption.PublicKey().Bytes()
	return map[string]any{"kind": "relay", "relayUrl": s.address, "serverId": s.id, "hostEncPubJwk": map[string]string{
		"kty": "EC", "crv": "P-256", "x": url64.EncodeToString(point[1:33]), "y": url64.EncodeToString(point[33:])}}
}

func TestMachineBridgeRelay(t *testing.T) {
	const size = 120 << 20
	seed := make([]byte, 1<<20)
	rand.Read(seed)
	left := make(chan struct{}, 1)
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/fs/raw":
			w.Header().Set("Content-Type", "application/octet-stream")
			for i := range size >> 20 {
				seed := bytes.Clone(seed)
				seed[0] = byte(i)
				w.Write(seed)
			}
		case "/api/upload":
			sum := sha256.New()
			n, _ := io.Copy(sum, r.Body)
			fmt.Fprintf(w, "%d %x", n, sum.Sum(nil))
		case "/api/event":
			w.Header().Set("Content-Type", "text/event-stream")
			w.WriteHeader(200)
			for i := 0; r.Context().Err() == nil; i++ {
				fmt.Fprintf(w, "data: %d\n\n", i)
				w.(http.Flusher).Flush()
				select {
				case <-r.Context().Done():
					left <- struct{}{}
				case <-time.After(10 * time.Millisecond):
				}
			}
		case "/api/text":
			w.Header().Set("Content-Type", "application/json")
			io.WriteString(w, strings.Repeat(`{"text":"again and again"}`, 9000))
		case "/auth/url-token":
			io.WriteString(w, `{"token":"short"}`)
		case "/api/terminal/ws":
			if r.URL.Query().Get("oc_url_token") != "short" {
				t.Error("the socket carries no token", r.URL.RawQuery)
			}
			conn := socketAccept(w, r, "")
			for {
				op, data, err := maskedFrame(conn)
				if err != nil {
					return
				}
				conn.Write(plainFrame(op, data))
				if op&15 == 8 {
					conn.Close()
					return
				}
			}
		default:
			w.WriteHeader(404)
			io.WriteString(w, r.URL.RequestURI())
		}
	}))
	b, _ := openBridge(t, relayRoute(stand), "")
	if got := b.text("GET", "/api/none?q=%20a", nil); got != "404 /api/none?q=%20a" {
		t.Fatal(got)
	}
	events, err := b.ask("GET", "/api/event", nil)
	if err != nil {
		t.Fatal(err)
	}
	lines := bufio.NewReader(events.Body)
	if line, _ := lines.ReadString('\n'); line != "data: 0\n" {
		t.Error("events", line)
	}
	download := sha256.New()
	file, err := b.ask("GET", "/api/fs/raw", nil)
	if err != nil {
		t.Fatal(err)
	}
	if got := b.text("GET", "/api/text", nil); len(got) != 4+26*9000 {
		t.Error("small answer beside a download", len(got))
	}
	n, err := io.Copy(download, file.Body)
	want := sha256.New()
	for i := range size >> 20 {
		seed[0] = byte(i)
		want.Write(seed)
	}
	if n != size || err != nil || !bytes.Equal(download.Sum(nil), want.Sum(nil)) {
		t.Fatal("download", n, err)
	}
	big := bytes.Repeat(seed, 20)
	if got := b.text("PUT", "/api/upload", bytes.NewReader(big)); got != fmt.Sprintf("200 %d %x", len(big), sha256.Sum256(big)) {
		t.Error("upload", got)
	}
	events.Body.Close()
	select {
	case <-left:
	case <-time.After(5 * time.Second):
		t.Error("the machine keeps a closed stream")
	}

	conn, err := net.Dial("tcp", strings.TrimPrefix(b.url, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(10 * time.Second))
	fmt.Fprintf(conn, "GET /api/terminal/ws?cursor=1 HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\nX-Openchamber-Bridge: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n", bridgeKey, b.pass)
	r := bufio.NewReader(conn)
	head := ""
	for !strings.HasSuffix(head, "\r\n\r\n") {
		line, err := r.ReadString('\n')
		if head += line; err != nil {
			t.Fatal(head, err)
		}
	}
	if !strings.Contains(head, "101") || !strings.Contains(head, "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=") {
		t.Fatal(head)
	}
	said := bytes.Repeat([]byte("terminal"), 20000)
	conn.Write(socketFrame(2, said))
	frames := &relayReader{r: r}
	heard := make([]byte, 0, len(said))
	for len(heard) < len(said) {
		var h [10]byte
		if _, err := io.ReadFull(r, h[:2]); err != nil {
			t.Fatal(err)
		}
		if h[0] != 130 || h[1] != 127 {
			t.Fatal("frame", h[:2])
		}
		io.ReadFull(r, h[2:10])
		body := make([]byte, len(said))
		if _, err := io.ReadFull(r, body); err != nil {
			t.Fatal(err)
		}
		heard = append(heard, body...)
	}
	if !bytes.Equal(heard, said) {
		t.Error("socket message changed")
	}
	conn.Write(socketFrame(8, []byte{3, 232}))
	if frame, err := frames.next(); err != nil || frame.op != 8 {
		t.Error("socket close", frame.op, err)
	}

	// The relay drops everybody. The next request opens a new channel.
	stand.relay.Lock()
	for _, client := range stand.relay.clients {
		client.Close()
	}
	stand.relay.Unlock()
	time.Sleep(200 * time.Millisecond)
	if got := b.text("GET", "/api/none", nil); got != "404 /api/none" {
		t.Error("after a drop", got)
	}
}

// Direct ways are asked at once, an earlier one is preferred, and every
// failure says what a person reads beside the machine.
func TestMachineBridgeChoose(t *testing.T) {
	serve := func(id, version string, wait time.Duration) bridgeRoute {
		s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			time.Sleep(wait)
			json.NewEncoder(w).Encode(map[string]string{"serverId": id, "openchamberVersion": version})
		}))
		t.Cleanup(s.Close)
		return bridgeRoute{Kind: "direct", URL: s.URL}
	}
	type result struct {
		Winner   *routeAnswer
		Failures []routeAnswer
	}
	choose := func(ask machineChoice) (out result) {
		body, _ := json.Marshal(ask)
		raw, err := machineBridgeCall(relayFrame{Op: "machine-choose", ServerID: "this-computer", Content: "absent", Message: "test", Body: body})
		if err != nil {
			t.Fatal(err)
		}
		json.Unmarshal(raw, &out)
		return
	}
	slow, quick, other, old := serve("machine", "1", 60*time.Millisecond), serve("machine", "2", 0), serve("other", "1", 0), serve("", "1", 0)
	late := serve("machine", "3", 2*time.Second)
	dead := bridgeRoute{Kind: "direct", URL: "http://127.0.0.1:9"}
	far := bridgeRoute{Kind: "direct", URL: "http://8.8.8.8"}
	named := []string{"machine"}
	if got := choose(machineChoice{Routes: []bridgeRoute{dead, slow, quick}, Expected: named}); got.Winner == nil || got.Winner.Index != 1 || got.Failures[0].Error != "The machine could not be reached: connect ECONNREFUSED 127.0.0.1:9" {
		t.Fatal(got.Winner, got.Failures)
	}
	if got := choose(machineChoice{Routes: []bridgeRoute{late, quick}, Expected: named}); got.Winner == nil || got.Winner.Index != 1 {
		t.Fatal(got)
	}
	got := choose(machineChoice{Routes: []bridgeRoute{other, far, old}, Expected: named, Enroll: true})
	words := map[string]string{}
	for _, f := range got.Failures {
		words[f.Code] = f.Error
	}
	if got.Winner != nil || words["https_required"] != secretNeedsHTTPS || !strings.HasSuffix(words["server_mismatch"], "the link was made on") || !strings.HasPrefix(words["needs_update"], "This OpenChamber is too old") {
		t.Fatal(got)
	}
	if got := choose(machineChoice{Routes: []bridgeRoute{serve("this-computer", "1", 0)}, Enroll: true}); got.Winner != nil || got.Failures[0].Code != "own_server" {
		t.Fatal(got)
	}
	if got := choose(machineChoice{Routes: []bridgeRoute{{Kind: "relay"}}, Expected: named}); got.Winner != nil || len(got.Failures) != 0 {
		t.Fatal(got)
	}
}
