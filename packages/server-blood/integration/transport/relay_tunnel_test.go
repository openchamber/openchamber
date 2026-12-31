package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

const hostProof = "proof-of-this-process-0123456789-abcdef"

// A relay as devices and hosts see it: it pairs their sockets and forwards
// messages without reading them.
type testRelay struct {
	*httptest.Server
	sync.Mutex
	control net.Conn
	clients map[string]net.Conn
	next    int
	// Per message towards the client.
	slow time.Duration
}

func socketAccept(w http.ResponseWriter, r *http.Request, protocol string) net.Conn {
	conn, _, _ := w.(http.Hijacker).Hijack()
	sum := sha1.Sum([]byte(r.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if protocol != "" {
		protocol = "Sec-WebSocket-Protocol: " + protocol + "\r\n"
	}
	fmt.Fprintf(conn, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n%sSec-WebSocket-Accept: %s\r\n\r\n",
		protocol, base64.StdEncoding.EncodeToString(sum[:]))
	return conn
}

// Reads one masked frame.
func maskedFrame(r io.Reader) (byte, []byte, error) {
	var h [8]byte
	if _, err := io.ReadFull(r, h[:2]); err != nil {
		return 0, nil, err
	}
	op, n := h[0], uint64(h[1]&127)
	if n == 126 {
		io.ReadFull(r, h[:2])
		n = uint64(binary.BigEndian.Uint16(h[:]))
	} else if n == 127 {
		io.ReadFull(r, h[:8])
		n = binary.BigEndian.Uint64(h[:])
	}
	body := make([]byte, 4+n)
	if _, err := io.ReadFull(r, body); err != nil {
		return 0, nil, err
	}
	for i := range body[4:] {
		body[4+i] ^= body[i%4]
	}
	return op, body[4:], nil
}

func plainFrame(op byte, data []byte) []byte {
	switch n := len(data); {
	case n < 126:
		return append([]byte{op, byte(n)}, data...)
	case n < 1<<16:
		return append(binary.BigEndian.AppendUint16([]byte{op, 126}, uint16(n)), data...)
	default:
		return append(binary.BigEndian.AppendUint64([]byte{op, 127}, uint64(n)), data...)
	}
}

func (r *testRelay) pump(to, from net.Conn, slow bool) {
	defer to.Close()
	defer from.Close()
	for {
		op, data, err := maskedFrame(from)
		if err != nil {
			return
		}
		if slow && r.slow > 0 {
			time.Sleep(r.slow)
		}
		if _, err := to.Write(plainFrame(op, data)); err != nil {
			return
		}
	}
}

func (r *testRelay) tell(message map[string]any) {
	r.Lock()
	defer r.Unlock()
	if r.control != nil {
		r.control.Write(plainFrame(129, syncJSON(syncMap(message))))
	}
}

func newTestRelay(t *testing.T, start func(http.Handler) *httptest.Server) *testRelay {
	relay := &testRelay{clients: make(map[string]net.Conn)}
	relay.Server = start(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		conn := socketAccept(w, r, "")
		switch q.Get("role") {
		case "host-control":
			relay.Lock()
			relay.control = conn
			ids := []string{}
			for id := range maps.Keys(relay.clients) {
				ids = append(ids, id)
			}
			relay.Unlock()
			relay.tell(map[string]any{"type": "sync", "connectionIds": ids})
			io.Copy(io.Discard, conn)
			conn.Close()
		case "host-data":
			relay.Lock()
			client := relay.clients[q.Get("connectionId")]
			relay.Unlock()
			if client == nil {
				conn.Close()
				return
			}
			go relay.pump(client, conn, true)
			relay.pump(conn, client, false)
		default:
			relay.Lock()
			relay.next++
			id := fmt.Sprintf("conn-%d", relay.next)
			relay.clients[id] = conn
			relay.Unlock()
			relay.tell(map[string]any{"type": "connected", "connectionId": id})
		}
	}))
	t.Cleanup(relay.Close)
	return relay
}

type hostStand struct {
	*relayControl
	relay *testRelay
	stop  context.CancelFunc
}

// The real host loop between a real listener and the relay.
func newHostStand(t *testing.T, listener http.Handler) *hostStand {
	t.Helper()
	server := httptest.NewServer(listener)
	t.Cleanup(server.Close)
	u, _ := url.Parse(server.URL)
	local, err := newRelayLocal(u.Port(), hostProof)
	if err != nil {
		t.Fatal(err)
	}
	signing, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	encryption, _ := ecdh.P256().GenerateKey(rand.Reader)
	relay := newTestRelay(t, httptest.NewServer)
	ctx, cancel := context.WithCancel(context.Background())
	host := &relayControl{address: "ws" + strings.TrimPrefix(relay.URL, "http") + "/ws", id: relayIdentity(signing), policy: "absent",
		local: local, encryption: encryption, cancel: cancel, done: make(chan struct{})}
	go host.run(ctx, signing, "test")
	stand := &hostStand{host, relay, func() { cancel(); <-host.done }}
	t.Cleanup(stand.stop)
	return stand
}

type deviceFrame struct {
	kind byte
	data []byte
}

// A device that speaks the oldest dialect: no batches, credit or compression.
type relayDevice struct {
	t       *testing.T
	ch      *eventChannel
	socket  io.ReadWriteCloser
	writing sync.Mutex
	sync.Mutex
	streams map[uint32]chan deviceFrame
	closed  chan struct{}
}

func (s *hostStand) device(t *testing.T) *relayDevice {
	t.Helper()
	u, _ := url.Parse(s.address)
	u.Scheme, u.RawQuery = "http", "role=client"
	socket := s.dial(t.Context(), u, false)
	if socket == nil {
		t.Fatal("no relay")
	}
	key, _ := ecdh.P256().GenerateKey(rand.Reader)
	secret, _ := key.ECDH(s.encryption.PublicKey())
	nonce := make([]byte, 16)
	rand.Read(nonce)
	ch, _ := relayChannel(secret, nonce)
	ch.in, ch.out = ch.out, ch.in
	point := key.PublicKey().Bytes()
	writeControlFrame(socket, 1, syncJSON(syncMap{"v": 1, "t": "hello", "nonce": url64.EncodeToString(nonce),
		"clientPubJwk": map[string]string{"crv": "P-256", "kty": "EC", "x": url64.EncodeToString(point[1:33]), "y": url64.EncodeToString(point[33:])}}))
	reader := newRelayReader(socket)
	if ready, err := reader.next(); err != nil || ready.op != 1 {
		t.Fatal("no answer to hello", err)
	}
	d := &relayDevice{t: t, ch: ch, socket: socket, streams: make(map[uint32]chan deviceFrame), closed: make(chan struct{})}
	t.Cleanup(func() { socket.Close() })
	go func() {
		defer close(d.closed)
		for {
			message, err := reader.next()
			if err != nil || message.op == 8 {
				return
			}
			if message.op != 2 {
				continue
			}
			raw, err := ch.open(message.body)
			if err != nil {
				t.Error("broken channel", err)
				return
			}
			select {
			case d.stream(binary.BigEndian.Uint32(raw[1:5])) <- deviceFrame{raw[0], raw[5:]}:
			case <-t.Context().Done():
				return
			}
		}
	}()
	return d
}

func (d *relayDevice) stream(id uint32) chan deviceFrame {
	d.Lock()
	defer d.Unlock()
	if d.streams[id] == nil {
		d.streams[id] = make(chan deviceFrame, 64)
	}
	return d.streams[id]
}

func (d *relayDevice) send(kind byte, id uint32, payload []byte) bool {
	d.writing.Lock()
	defer d.writing.Unlock()
	return d.ch.send(d.socket, kind, id, payload)
}

func (d *relayDevice) next(id uint32) deviceFrame {
	d.t.Helper()
	select {
	case f := <-d.stream(id):
		return f
	case <-time.After(20 * time.Second):
		d.t.Fatal("no frame for stream ", id)
		return deviceFrame{}
	}
}

func (d *relayDevice) request(id uint32, method, target string, headers map[string]string, body []byte) {
	path, query, _ := strings.Cut(target, "?")
	d.head(id, method, path, query, headers, body != nil)
	if body != nil {
		d.send(eventBody, id, body)
	}
	d.send(eventEnd, id, nil)
}

func (d *relayDevice) head(id uint32, method, path, query string, headers map[string]string, body bool) {
	if headers == nil {
		headers = map[string]string{}
	}
	d.send(eventRequest, id, syncJSON(syncMap{"method": method, "path": path, "query": query, "headers": headers, "hasBody": body}))
}

type deviceAnswer struct {
	Status  int
	Headers map[string]string
	body    []byte
	abort   string
}

func (d *relayDevice) answer(id uint32) (out deviceAnswer) {
	d.t.Helper()
	for {
		f := d.next(id)
		switch f.kind {
		case eventResponse:
			json.Unmarshal(f.data, &out)
		case eventBody:
			out.body = append(out.body, f.data...)
		case eventEnd:
			return out
		case eventAbort:
			var why struct{ Reason string }
			json.Unmarshal(f.data, &why)
			out.abort = why.Reason
			return out
		}
	}
}

func within(t *testing.T, what string, done <-chan struct{}) {
	t.Helper()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal(what)
	}
}

func TestRelayTunnelRequests(t *testing.T) {
	streamed := make(chan struct{})
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/event":
			w.Header().Set("Content-Type", "text/event-stream")
			io.WriteString(w, "data: open\n\n")
			w.(http.Flusher).Flush()
			<-r.Context().Done()
			close(streamed)
		case "/api/moved":
			http.Redirect(w, r, "/api/target", 302)
		case "/api/target":
			t.Error("followed a redirect")
		case "/api/empty":
			w.WriteHeader(204)
		default:
			body, _ := io.ReadAll(r.Body)
			w.Header().Set("X-Seen", r.Method+" "+r.RequestURI)
			w.WriteHeader(207)
			w.Write(body)
		}
	}))
	d := stand.device(t)
	d.request(1, "GET", "/api/event", nil, nil)
	if d.next(1).kind != eventResponse || string(d.next(1).data) != "data: open\n\n" {
		t.Fatal("no events")
	}
	for i, method := range []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "PROPFIND"} {
		id := uint32(3 + 2*i)
		var body []byte
		if method != "GET" {
			body = []byte("\x00raw " + method)
		}
		d.request(id, method, "/api/never/heard-of?a=1&a=%2F&b", nil, body)
		if got := d.answer(id); got.Status != 207 || got.Headers["x-seen"] != method+" /api/never/heard-of?a=1&a=%2F&b" || !bytes.Equal(got.body, body) {
			t.Error(method, got.Status, got.Headers, string(got.body), got.abort)
		}
	}
	d.request(21, "HEAD", "/api/head", nil, nil)
	d.request(23, "GET", "/api/moved", nil, nil)
	d.request(25, "GET", "/api/empty", nil, nil)
	d.request(27, "DELETE", "/auth/session", nil, nil)
	if a, b, c, e := d.answer(21), d.answer(23), d.answer(25), d.answer(27); a.Status != 207 || len(a.body) != 0 || b.Status != 302 ||
		b.Headers["location"] != "/api/target" || c.Status != 204 || e.Status != 207 {
		t.Error("changed an answer", a, b, c, e)
	}
	for i := range 100 {
		d.request(uint32(101+2*i), "POST", fmt.Sprint("/api/n/", i), nil, []byte(fmt.Sprint(i)))
	}
	for i := range 100 {
		if got := d.answer(uint32(101 + 2*i)); string(got.body) != fmt.Sprint(i) {
			t.Fatal("mixed up answers", i, string(got.body))
		}
	}
	d.send(eventAbort, 1, []byte(`{"reason":"aborted"}`))
	within(t, "the event stream outlived its client", streamed)
}

func TestRelayTunnelProvenance(t *testing.T) {
	var got atomic.Pointer[http.Request]
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.Store(r)
		if r.Header.Get("Upgrade") != "" {
			socketAccept(w, r, "").Close()
		}
	}))
	d := stand.device(t)
	const sent = "Bearer oc_client_x"
	bad := map[string]string{"authorization": sent, "cookie": "a=b", "x-custom": "kept", "x-evil": "a\r\nx-openchamber-relay-proof: b"}
	for _, name := range []string{"x-openchamber-relay-connection", "X-OpenChamber-Relay-Proof", "x-openchamber-relay-other", "host", "origin", "connection",
		"te", "upgrade", "sec-websocket-key", "sec-fetch-site", "x-forwarded-for", "x-forwarded-host", "forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip",
		"proxy-authorization", "x-openchamber-embedded-file", "x-openchamber-tunnel-accept-encoding", "transfer-encoding", "content-length", "expect"} {
		bad[name] = "forged"
	}
	d.request(1, "POST", "/api/x", bad, []byte("{}"))
	if a := d.answer(1); a.Status != 200 {
		t.Fatal(a.Status, a.abort)
	}
	r := got.Load()
	want := map[string]string{"Authorization": sent, "Cookie": "a=b", "X-Custom": "kept", "Accept-Encoding": "identity", "Content-Length": "2",
		relayConnectionHeader: "conn-1", relayProofHeader: hostProof, "Connection": "close"}
	for name, values := range r.Header {
		if len(values) != 1 || values[0] != want[name] {
			t.Error("unexpected header", name, values)
		}
		delete(want, name)
	}
	delete(want, "Connection")
	if len(want) != 0 || r.Host != stand.local.address {
		t.Error("missing", want, r.Host)
	}
	d.send(eventWSOpen, 3, []byte(`{"path":"/api/terminal/ws","query":"oc_url_token=t"}`))
	d.next(3)
	r = got.Load()
	if r.Header.Get(relayProofHeader) != hostProof || r.Header.Get("Origin") != "http://"+stand.local.address || r.URL.RawQuery != "oc_url_token=t" {
		t.Error("the socket lost its provenance", r.Header)
	}
	for _, proof := range []string{"", "short", strings.Repeat("x", 40) + "\r\n"} {
		if _, err := newRelayLocal("80", proof); err == nil {
			t.Error("forwards without a proof")
		}
	}
	for _, port := range []string{"", "0", "65536", "80@evil", "-1"} {
		if _, err := newRelayLocal(port, hostProof); err == nil {
			t.Error("accepted port", port)
		}
	}
	if raw, _ := controlStatus(relayFrame{Op: "host-status"}); strings.Contains(string(raw), "proof") {
		t.Error("the proof is reported")
	}
}

func TestRelayTunnelPaths(t *testing.T) {
	var hits atomic.Int32
	seen := make(chan string, 64)
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		seen <- r.RequestURI
	}))
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("another address was dialled") }))
	defer other.Close()
	d := stand.device(t)
	id := uint32(1)
	for _, path := range []string{"", "/", "api/x", "/ap", "/apix", "/healthz", "/health/x", "/internal", "/api/../internal", "/api/..", "/api/%2e%2e/internal",
		"/api/%2E./internal", "/api/.%2e/internal", `/api/..\internal`, `/api\..\internal`, `\api\x`, "//api/x", "//evil/api/x", "/\\evil/api/x", other.URL + "/api/x",
		"http://127.0.0.1/api/x", "@" + strings.TrimPrefix(other.URL, "http://") + "/api/x", ":80/api/x", "/api/x\r\nHost: evil", "/api/\t../x", "/api/\n", "/auth/../internal", "/?/api/x", "/#/api/x"} {
		d.head(id, "GET", path, "", nil, false)
		if a := d.answer(id); a.Status != 403 || !strings.Contains(string(a.body), "not allowed through the relay") {
			t.Errorf("%q: %d %s", path, a.Status, a.abort)
		}
		id += 2
	}
	d.head(id, "GET", "/api/x", "a=1\r\nHost: evil", nil, false)
	if a := d.answer(id); a.Status != 403 {
		t.Error("split the request line")
	}
	id += 2
	if hits.Load() != 0 {
		t.Fatal("a refused path reached the listener")
	}
	for path, want := range map[string]string{"/health": "/health", "/api": "/api", "/auth": "/auth", "/api/a/../b": "/api/b", "/x/../api/b": "/api/b", `/api\b`: "/api/b",
		"/api/a b\"é": "/api/a%20b%22%C3%A9", "/api/..%2f..%2finternal": "/api/..%2f..%2finternal", "/api/%zz": "/api/%zz", "/api/a/.": "/api/a/", "/api/x?y": "/api/x", "/api//evil/x": "/api//evil/x"} {
		d.head(id, "GET", path, "q= #f", nil, false)
		if a := d.answer(id); path != "/api/%zz" && a.Status != 200 {
			t.Errorf("%q: %d %s", path, a.Status, a.abort)
		} else if a.Status == 200 && <-seen != want+"?q=%20" {
			t.Error("dialled another path than", want)
		}
		id += 2
	}
	hits.Store(0)
	for _, path := range []string{"/api/session/ws", "/api/terminal/ws/", "/api/x/../terminal/ws", "/api/terminal/ws?x", "/api/terminal/ws#", "/api/guests/A/surface/ws",
		"/api/guests/a/../surface/ws", "/api/spaces/0123456789AB/terminal/ws", "/api/spaces/0123456789ab/dictation/ws", "/api/terminal/ws\n", other.URL + "/api/terminal/ws", ""} {
		d.send(eventWSOpen, id, syncJSON(syncMap{"path": path, "query": ""}))
		if f := d.next(id); f.kind != eventAbort {
			t.Errorf("%q: %d", path, f.kind)
		}
		id += 2
	}
	for _, open := range []string{`{}`, `[]`, `{"path":"/api/event/ws","query":"a\r\nb"}`, `{"path":"/api/event/ws","query":"#"}`, `{"path":"/api/event/ws","query":"","protocols":["a","a"]}`,
		`{"path":"/api/event/ws","query":"","protocols":["a\r\nb"]}`, `{"path":"/api/event/ws","query":"","protocols":[1]}`} {
		d.send(eventWSOpen, id, []byte(open))
		if f := d.next(id); f.kind != eventAbort {
			t.Error("opened", open)
		}
		id += 2
	}
	if hits.Load() != 0 {
		t.Fatal("a refused socket reached the listener")
	}
	for _, path := range []string{"/api/global/event/ws", "/api/event/ws", "/api/terminal/ws", "/api/dictation/ws", "/api/dev-tunnel", "/api/guests/a-1/surface/ws",
		"/api/spaces/0123456789ab/global/event/ws", "/api/spaces/0123456789ab/dev-tunnel"} {
		if !relaySocketPath.MatchString(path) {
			t.Error("refused", path)
		}
	}
}

func TestRelayTunnelBodies(t *testing.T) {
	var bodies atomic.Int32
	late := make(chan struct{})
	cutting, broken := make(chan struct{}), make(chan struct{})
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		bodies.Add(1)
		if r.URL.Path == "/api/early" {
			w.WriteHeader(413)
			return
		}
		if r.URL.Path == "/api/cut" {
			close(cutting)
		}
		n, err := io.Copy(io.Discard, r.Body)
		if r.URL.Path == "/api/cut" && err != nil {
			close(broken)
		}
		if r.URL.Path == "/api/quiet" {
			close(late)
		}
		fmt.Fprint(w, n, " ", r.ContentLength)
	}))
	d := stand.device(t)
	piece := make([]byte, 60000)
	upload := func(id uint32, path string, pieces int) {
		d.head(id, "POST", path, "", nil, true)
		for range pieces {
			d.send(eventBody, id, piece)
		}
	}
	upload(1, "/api/held", 8)
	time.Sleep(100 * time.Millisecond)
	if bodies.Load() != 0 {
		t.Fatal("a short body was forwarded before its end")
	}
	d.send(eventEnd, 1, nil)
	if a := d.answer(1); string(a.body) != "480000 480000" {
		t.Error("short upload", string(a.body), a.abort)
	}
	upload(3, "/api/live", 40)
	for deadline := time.Now().Add(3 * time.Second); bodies.Load() != 2; time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("a long body waits for its end")
		}
	}
	d.send(eventEnd, 3, nil)
	if a := d.answer(3); string(a.body) != "2400000 -1" {
		t.Error("long upload", string(a.body), a.abort)
	}
	upload(5, "/api/lost", 0)
	d.send(eventEnd, 5, nil)
	if a := d.answer(5); a.abort != "tunnel request body frames were lost" {
		t.Error("forwarded a lost body", a)
	}
	d.head(7, "POST", "/api/none", "", nil, false)
	d.send(eventEnd, 7, nil)
	if a := d.answer(7); string(a.body) != "0 0" {
		t.Error("bodyless request", string(a.body), a.abort)
	}
	upload(9, "/api/cut", 12)
	within(t, "a long body was not forwarded", cutting)
	d.send(eventAbort, 9, nil)
	within(t, "a cut upload looked whole", broken)
	upload(11, "/api/quiet", 0)
	d.send(eventAbort, 11, nil)
	d.request(13, "POST", "/api/quiet", map[string]string{relayNoAnswer: "1"}, []byte("x"))
	within(t, "a request without an answer was not sent", late)
	d.request(15, "POST", "/api/after", nil, []byte("x"))
	if a := d.answer(15); a.Status != 200 {
		t.Error(a)
	}
	select {
	case f := <-d.stream(13):
		t.Error("answered a request that wants none", f.kind)
	default:
	}
	upload(17, "/api/early", 40)
	d.send(eventEnd, 17, nil)
	if a := d.answer(17); a.Status != 413 && a.abort == "" {
		t.Error("lost an early refusal", a)
	}
	d.head(19, "GET", "/api/one", "", nil, false)
	d.answer(19)
	d.head(21, "POST", "/api/two", "", nil, true)
	d.head(21, "POST", "/api/two", "", nil, true)
	if a := d.answer(21); a.abort != "duplicate stream id" {
		t.Error("reused a stream", a)
	}
	d.send(eventRequest, 23, []byte(`{"method":1}`))
	if a := d.answer(23); a.abort == "" {
		t.Error("accepted a broken request")
	}
}

func TestRelayTunnelSocket(t *testing.T) {
	type message struct {
		op   byte
		data []byte
	}
	got := make(chan message, 16)
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Query().Get("do") {
		case "deny":
			w.WriteHeader(401)
			return
		case "other":
			socketAccept(w, r, "unasked").Close()
			return
		}
		conn := socketAccept(w, r, strings.TrimPrefix(r.Header.Get("Sec-WebSocket-Protocol"), "first,"))
		defer conn.Close()
		conn.Write(plainFrame(137, []byte("ping")))
		for {
			op, data, err := maskedFrame(conn)
			if err != nil {
				got <- message{}
				return
			}
			got <- message{op & 15, data}
			switch {
			case op&15 == 8:
				conn.Write(plainFrame(136, data))
				return
			case string(data) == "bye":
				conn.Write(plainFrame(136, append([]byte{0x0f, 0xa1}, "done"...)))
			case string(data) == "vanish":
				return
			case op&15 == 1 || op&15 == 2:
				half := len(data) / 2
				conn.Write(plainFrame(op&15, data[:half]))
				conn.Write(plainFrame(128, data[half:]))
			}
		}
	}))
	d := stand.device(t)
	open := func(id uint32, query string, protocols ...string) deviceFrame {
		t.Helper()
		d.send(eventWSOpen, id, syncJSON(syncMap{"path": "/api/terminal/ws", "query": query, "protocols": protocols}))
		return d.next(id)
	}
	read := func(id uint32) (kind byte, data []byte) {
		t.Helper()
		for {
			f := d.next(id)
			data = append(data, f.data...)
			if f.kind&0x80 == 0 {
				return f.kind, data
			}
		}
	}
	if f := open(1, "", "first", "second"); f.kind != eventWSOpened || string(f.data) != `{"protocol":"second"}` {
		t.Fatal("not opened", f.kind, string(f.data))
	}
	if m := <-got; m.op != 10 || string(m.data) != "ping" {
		t.Error("no pong", m)
	}
	big := bytes.Repeat([]byte{0, 255, 1}, 500000)
	d.send(eventWSText, 1, []byte("привіт"))
	for rest := big; len(rest) > 0; {
		n := min(len(rest), 60000)
		kind := byte(eventWSBinary)
		if n < len(rest) {
			kind |= 0x80
		}
		d.send(kind, 1, rest[:n])
		rest = rest[n:]
	}
	if kind, data := read(1); kind != eventWSText || string(data) != "привіт" {
		t.Error("text", kind, string(data))
	}
	if kind, data := read(1); kind != eventWSBinary || !bytes.Equal(data, big) {
		t.Error("binary", kind, len(data))
	}
	<-got
	<-got
	d.send(eventWSText, 1, []byte("bye"))
	if f := d.next(1); f.kind != eventWSClose || string(f.data) != `{"code":4001,"reason":"done"}` {
		t.Error("server close", f.kind, string(f.data))
	}
	<-got
	if m := <-got; m.op != 8 {
		t.Error("close not answered", m)
	}
	open(3, "")
	<-got
	d.send(eventWSText, 3, []byte("last"))
	d.send(eventWSClose, 3, []byte(`{"code":4005,"reason":"closed tab"}`))
	if m := <-got; string(m.data) != "last" {
		t.Error("lost the last message", m)
	}
	if m := <-got; m.op != 8 || string(m.data) != "\x0f\xa5closed tab" {
		t.Error("client close", m)
	}
	open(5, "")
	<-got
	d.send(eventWSText, 5, []byte("vanish"))
	if f := d.next(5); f.kind != eventWSClose || string(f.data) != `{"code":1006,"reason":""}` {
		t.Error("lost socket", f.kind, string(f.data))
	}
	<-got
	open(7, "")
	<-got
	d.send(eventAbort, 7, nil)
	if m := <-got; m.op != 0 {
		t.Error("abort left the socket open")
	}
	if f := open(9, "do=deny"); f.kind != eventAbort || !strings.Contains(string(f.data), "401") {
		t.Error("refusal", f.kind, string(f.data))
	}
	if f := open(11, "do=other"); f.kind != eventAbort {
		t.Error("accepted a subprotocol nobody asked for")
	}
}

// Everything local ends with the channel, the host or the policy, and a
// stream the server ends is over for the client too.
func TestRelayTunnelEnds(t *testing.T) {
	var open atomic.Int32
	revoke := make(chan struct{})
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		open.Add(1)
		defer open.Add(-1)
		if r.Header.Get("Upgrade") != "" {
			conn := socketAccept(w, r, "")
			go func() { <-revoke; conn.Close() }()
			io.Copy(io.Discard, conn)
			conn.Close()
			return
		}
		if r.Method == "POST" {
			io.Copy(io.Discard, r.Body)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, "data: 1\n\n")
		w.(http.Flusher).Flush()
		select {
		case <-r.Context().Done():
		case <-revoke:
			panic(http.ErrAbortHandler)
		}
	}))
	count := func(want int32, limit time.Duration) bool {
		for deadline := time.Now().Add(limit); open.Load() != want; time.Sleep(time.Millisecond) {
			if time.Now().After(deadline) {
				return false
			}
		}
		return true
	}
	busy := func() *relayDevice {
		t.Helper()
		d := stand.device(t)
		d.head(1, "GET", "/api/event", "", nil, false)
		d.next(1)
		d.next(1)
		d.send(eventWSOpen, 3, []byte(`{"path":"/api/terminal/ws","query":""}`))
		d.next(3)
		d.head(5, "POST", "/api/upload", "", nil, true)
		for range 10 {
			d.send(eventBody, 5, make([]byte, 60000))
		}
		if !count(3, 3*time.Second) {
			t.Fatal("not all open", open.Load())
		}
		return d
	}
	d := busy()
	d.socket.Close()
	if !count(0, time.Second) {
		t.Fatal("outlived the client's connection", open.Load())
	}
	d = busy()
	stand.relay.Lock()
	stand.relay.control.Close()
	stand.relay.Unlock()
	time.Sleep(1500 * time.Millisecond)
	d.request(7, "GET", "/api/event", nil, nil)
	if open.Load() < 3 || d.next(7).kind != eventResponse {
		t.Fatal("a lost control socket ended the device's channel")
	}
	stand.relay.tell(map[string]any{"type": "disconnected", "connectionId": "conn-2"})
	within(t, "the client still has a channel", d.closed)
	if !count(0, time.Second) {
		t.Fatal("outlived the announcement", open.Load())
	}
	d = busy()
	d.send(eventAbort, 5, nil)
	close(revoke)
	if a := d.answer(1); a.abort == "" {
		t.Error("a broken stream ended as if complete")
	}
	if f := d.next(3); f.kind != eventWSClose {
		t.Error("the client did not hear the socket close")
	}
	if !count(0, time.Second) {
		t.Fatal(open.Load())
	}
	d = stand.device(t)
	d.head(1, "POST", "/api/upload", "", nil, true)
	for range 10 {
		d.send(eventBody, 1, make([]byte, 60000))
	}
	if !count(1, 3*time.Second) {
		t.Fatal("no upload")
	}
	stand.stop()
	if !count(0, time.Second) {
		t.Fatal("outlived the host", open.Load())
	}
	if n := stand.clients.Load(); n != 0 {
		t.Error("still counts devices", n)
	}
}

// A listener that reads nothing costs its own request, not the channel, and
// uploads that only share the channel's memory all arrive.
func TestRelayTunnelLimits(t *testing.T) {
	usual := bodyDelivery
	bodyDelivery = time.Second
	hold := make(chan struct{})
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/stuck":
			select {
			case <-hold:
			case <-r.Context().Done():
			}
		case "/api/late":
			time.Sleep(200 * time.Millisecond)
			n, _ := io.Copy(io.Discard, r.Body)
			fmt.Fprint(w, n)
		}
	}))
	defer func() { stand.stop(); bodyDelivery = usual }()
	d := stand.device(t)
	piece := make([]byte, 1<<16-10)
	var ids []uint32
	for id := uint32(1); id < 9; id += 2 {
		d.head(id, "POST", "/api/late", "", nil, true)
		ids = append(ids, id)
	}
	for range 200 {
		for _, id := range ids {
			d.send(eventBody, id, piece)
		}
	}
	for _, id := range ids {
		d.send(eventEnd, id, nil)
	}
	for _, id := range ids {
		if a := d.answer(id); string(a.body) != fmt.Sprint(200*len(piece)) {
			t.Error("lost an upload", string(a.body), a.abort)
		}
	}
	d.head(11, "POST", "/api/stuck", "", nil, true)
	for range 400 {
		d.send(eventBody, 11, piece)
	}
	if a := d.answer(11); a.abort != "the server stopped reading this stream" {
		t.Error("unbounded upload", a.Status, a.abort)
	}
	d.head(13, "POST", "/api/late", "", nil, true)
	d.send(eventBody, 13, piece)
	if a := d.answer(13); a.abort != "tunnel request body was not delivered in time" {
		t.Error("waits for a body forever", a)
	}
	for i := range maxTunnelStreams + 1 {
		d.head(uint32(101+2*i), "GET", "/api/stuck", "", nil, false)
	}
	if a := d.answer(uint32(101 + 2*maxTunnelStreams)); a.abort != "too many relay streams" {
		t.Error("unbounded streams", a)
	}
	close(hold)
	if a := d.answer(101); a.Status != 200 {
		t.Error("the limit hurt an earlier request", a)
	}
}

// 110 MiB each way beside an open stream, with a client that reads slowly.
func TestRelayTunnelTransfer(t *testing.T) {
	const size = 110 << 20
	stand := newHostStand(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "PUT" {
			n, _ := io.Copy(io.Discard, r.Body)
			fmt.Fprint(w, n)
			return
		}
		if r.URL.Path == "/api/small" {
			io.WriteString(w, "small")
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		piece := make([]byte, 1<<20)
		for range size >> 20 {
			w.Write(piece)
		}
	}))
	d := stand.device(t)
	runtime.GC()
	var before, now runtime.MemStats
	runtime.ReadMemStats(&before)
	var peak atomic.Uint64
	ctx, stop := context.WithCancel(t.Context())
	defer stop()
	go func() {
		for ctx.Err() == nil {
			runtime.ReadMemStats(&now)
			peak.Store(max(peak.Load(), now.HeapInuse))
			time.Sleep(5 * time.Millisecond)
		}
	}()
	d.head(1, "GET", "/api/fs/raw", "", nil, false)
	d.next(1)
	time.Sleep(time.Second)
	d.request(3, "GET", "/api/small", nil, nil)
	go func() {
		d.head(5, "PUT", "/api/upload", "", nil, true)
		piece := make([]byte, 64000)
		for left := size; left > 0; left -= len(piece) {
			d.send(eventBody, 5, piece[:min(left, len(piece))])
		}
		d.send(eventEnd, 5, nil)
	}()
	total := 0
	for {
		f := d.next(1)
		if f.kind == eventEnd {
			break
		}
		total += len(f.data)
	}
	if a := d.answer(3); string(a.body) != "small" {
		t.Error("starved by a download", a.Status, a.abort)
	}
	if a := d.answer(5); total != size || string(a.body) != fmt.Sprint(size) {
		t.Fatal("transfer", total, string(a.body), a.abort)
	}
	grown := (int64(peak.Load()) - int64(before.HeapInuse)) >> 20
	t.Logf("heap grew by at most %d MiB", grown)
	if grown > 48 {
		t.Error("a transfer is held in memory", grown)
	}
}

func TestRelayNamedHost(t *testing.T) {
	if os.Getenv("OC_TEST_NAMED_RELAY") == "" {
		// Roots are read once per process.
		cmd := exec.Command(os.Args[0], "-test.run=^TestRelayNamedHost$", "-test.v")
		cert := filepath.Join(t.TempDir(), "roots.pem")
		cmd.Env = append(os.Environ(), "OC_TEST_NAMED_RELAY="+cert, "SSL_CERT_FILE="+cert, "SSL_CERT_DIR=/nonexistent")
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatal(string(out))
		}
		return
	}
	// httptest's certificate names example.com. The tests have no other network.
	if err := os.WriteFile("/etc/hosts", []byte("127.0.0.1 example.com wrong.test\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	relay := newTestRelay(t, httptest.NewTLSServer)
	root := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: relay.Certificate().Raw})
	if err := os.WriteFile(os.Getenv("OC_TEST_NAMED_RELAY"), root, 0o600); err != nil {
		t.Fatal(err)
	}
	_, port, _ := net.SplitHostPort(relay.Listener.Addr().String())
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	for host, want := range map[string]bool{"example.com": true, "wrong.test": false} {
		c := &relayControl{address: "wss://" + host + ":" + port + "/ws", id: relayIdentity(key), policy: "absent"}
		socket := c.upgrade(t.Context(), key, "test", "")
		if socket != nil {
			socket.Close()
		}
		if (socket != nil) != want || !want && c.lastError != "Relay TLS certificate verification failed" {
			t.Error(host, socket != nil, c.lastError)
		}
	}
}
