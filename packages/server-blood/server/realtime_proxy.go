package main

/*
#include <stdint.h>
#if defined(__linux__) || defined(__APPLE__)
#define OC_MAYBE __attribute__((weak))
#else
#define OC_MAYBE
#endif
#ifdef __APPLE__
#undef OC_MAYBE
#define OC_MAYBE __attribute__((weak_import))
#endif
extern int64_t oclaunch_call(const void *buf, uint64_t len) OC_MAYBE;
extern int64_t oclaunch_call_answer(uint64_t id, void *buf, uint64_t len) OC_MAYBE;
extern void oclaunch_call_drop(uint64_t id) OC_MAYBE;
static int64_t rt_call(const void *buf, uint64_t len) { return oclaunch_call ? oclaunch_call(buf, len) : -1; }
static int64_t rt_answer(uint64_t id, void *buf, uint64_t len) { return oclaunch_call_answer ? oclaunch_call_answer(id, buf, len) : -1; }
static void rt_drop(uint64_t id) { if (oclaunch_call_drop) oclaunch_call_drop(id); }
*/
import "C"

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha1"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unsafe"
)

// Live updates for a desktop window whose server stands behind a proxy that
// wants headers of its own, such as Cloudflare Access. A browser cannot add
// them to an EventSource or a WebSocket, so the window asks this server.

type realtimeConfig struct {
	APIBaseURL     string                     `json:"apiBaseUrl"`
	RequestHeaders map[string]json.RawMessage `json:"requestHeaders"`
	ServerID       json.RawMessage            `json:"serverId"`
}

type realtimeTarget struct {
	url     *url.URL
	headers map[string]string
	server  string
}

var realtimeSSE = map[string]bool{"/api/event": true, "/api/global/event": true, "/api/openchamber/events": true, "/api/notifications/stream": true}
var realtimeWS = regexp.MustCompile(`^(?:/api/(?:event|global/event|terminal|dictation)/ws|/api/spaces/[0-9a-f]{12}/(?:terminal/ws|event/ws|global/event/ws)|/api/guests/[a-z][a-z0-9-]*/surface/ws)$`)

// What the window of this moment is connected to. Only the desktop app knows.
func realtimeWindow(ctx context.Context) *realtimeConfig {
	ask := []byte(`["runtime",""]`)
	limit := parityNow().Add(5 * time.Second)
	wait := func() bool {
		select {
		case <-ctx.Done():
			return false
		case <-time.After(2 * time.Millisecond):
			return parityNow().Before(limit)
		}
	}
	id := C.rt_call(unsafe.Pointer(&ask[0]), C.uint64_t(len(ask)))
	for id == 0 && wait() {
		id = C.rt_call(unsafe.Pointer(&ask[0]), C.uint64_t(len(ask)))
	}
	if id <= 0 {
		return nil
	}
	out := make([]byte, 262144)
	n := C.rt_answer(C.uint64_t(id), unsafe.Pointer(&out[0]), C.uint64_t(len(out)))
	for n == 0 {
		if !wait() {
			C.rt_drop(C.uint64_t(id))
			return nil
		}
		n = C.rt_answer(C.uint64_t(id), unsafe.Pointer(&out[0]), C.uint64_t(len(out)))
	}
	var config *realtimeConfig
	if n < 0 || json.Unmarshal(out[:n], &config) != nil {
		return nil
	}
	return config
}

// The saved headers go to the window's own server and its live addresses only.
func realtimeResolve(config *realtimeConfig, raw string, ws bool) *realtimeTarget {
	if config == nil || raw == "" {
		return nil
	}
	t := &realtimeTarget{headers: map[string]string{}}
	for name, value := range config.RequestHeaders {
		var text string
		if json.Unmarshal(value, &text) != nil {
			continue
		}
		name, text = strings.TrimSpace(name), strings.TrimSpace(text)
		if name == "" || text == "" || strings.ContainsAny(name, "\r\n:") || strings.ContainsAny(text, "\r\n") || strings.EqualFold(name, "authorization") {
			continue
		}
		t.headers[name] = text
	}
	base, err := url.Parse(strings.TrimRight(strings.TrimSpace(config.APIBaseURL), "/"))
	target, err2 := url.Parse(raw)
	if err != nil || err2 != nil || base.Host == "" || len(t.headers) == 0 || target.User != nil {
		return nil
	}
	scheme := strings.ToLower(target.Scheme)
	if ws {
		if scheme != "ws" && scheme != "wss" || !realtimeWS.MatchString(target.EscapedPath()) {
			return nil
		}
		scheme = "http" + scheme[2:]
	} else if scheme != "http" && scheme != "https" || !realtimeSSE[target.EscapedPath()] {
		return nil
	}
	if scheme != strings.ToLower(base.Scheme) || realtimeHost(target.Host, scheme) != realtimeHost(base.Host, scheme) {
		return nil
	}
	target.Scheme, target.Fragment = scheme, ""
	target.Host = strings.TrimSuffix(strings.ToLower(target.Host), map[string]string{"http": ":80", "https": ":443"}[scheme])
	json.Unmarshal(config.ServerID, &t.server)
	t.url = target
	return t
}

func realtimeHost(host, scheme string) string {
	host = strings.ToLower(host)
	if u := (&url.URL{Host: host}); u.Port() == "" {
		host = strings.TrimSuffix(host, ":") + map[string]string{"http": ":80", "https": ":443"}[scheme]
	}
	return host
}

func (t *realtimeTarget) dial(ctx context.Context) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: 15 * time.Second, KeepAlive: time.Second}
	raw, err := dialer.DialContext(ctx, "tcp", realtimeHost(t.url.Host, t.url.Scheme))
	if err != nil || t.url.Scheme == "http" {
		return raw, err
	}
	conn := tls.Client(raw, &tls.Config{ServerName: t.url.Hostname(), NextProtos: []string{"http/1.1"}})
	if err := conn.HandshakeContext(ctx); err != nil {
		raw.Close()
		return nil, err
	}
	return conn, nil
}

// A connection whose other end named itself as the window's server. It is
// asked without the headers first, then with those that sign nobody in.
func (t *realtimeTarget) open(ctx context.Context) (net.Conn, error) {
	if t.server == "" {
		return t.dial(ctx)
	}
	quiet := map[string]string{}
	for name, value := range t.headers {
		if !strings.EqualFold(name, "cookie") {
			quiet[name] = value
		}
	}
	var last error
	for _, headers := range []map[string]string{{}, quiet} {
		for range 2 {
			conn, err := t.dial(ctx)
			if err != nil {
				return nil, err
			}
			b := &machineBridge{authority: t.url.Host, server: t.server}
			b.route.Headers = headers
			reader, again, err := b.identify(ctx, conn)
			if err == nil && !again {
				return &namedConn{conn, reader}, nil
			}
			conn.Close()
			if last = err; err != nil {
				break
			}
		}
		if last != nil && machineKnown(last).Code == "server_mismatch" {
			break
		}
	}
	if last == nil {
		last = machineFailed("node_unreachable", "The machine closed the connection")
	}
	return nil, last
}

func (c *spaceCall) realtime(req *http.Request, src *bufio.Reader) {
	if c.WS {
		c.realtimeSocket(req, src)
		return
	}
	t := realtimeResolve(realtimeWindow(c.ctx), c.Target, false)
	if t == nil {
		c.realtimeSay(404, "Realtime proxy is unavailable")
		return
	}
	ask := (&http.Request{Method: "GET", URL: t.url, Host: t.url.Host, Header: http.Header{"User-Agent": nil}}).WithContext(c.ctx)
	for _, name := range []string{"Accept", "Last-Event-Id"} {
		if value := strings.TrimSpace(req.Header.Get(name)); value != "" {
			ask.Header.Set(name, value)
		}
	}
	for name, value := range t.headers {
		ask.Header.Set(name, value)
	}
	carrier := &http.Transport{DisableCompression: true, DisableKeepAlives: true}
	open := func(ctx context.Context, _, _ string) (net.Conn, error) { return t.open(ctx) }
	if through, _ := http.ProxyFromEnvironment(ask); through == nil && t.server != "" {
		// Only an unnamed server may redirect, and then to an address of its choice.
		carrier.DialContext, carrier.DialTLSContext = open, open
	} else {
		carrier.Proxy = http.ProxyFromEnvironment
		if t.server != "" && !t.confirm(c.ctx, carrier) {
			c.realtimeSay(502, "A different server answers at this address now")
			return
		}
	}
	client := &http.Client{Transport: carrier}
	if t.server != "" {
		client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	}
	res, err := client.Do(ask)
	if err != nil {
		if c.ctx.Err() == nil {
			said := "fetch failed"
			if t.server != "" {
				said = machineKnown(err).Error
			}
			c.realtimeSay(502, said)
		}
		return
	}
	defer res.Body.Close()
	h := http.Header{}
	for _, pair := range c.Extra {
		h.Add(pair[0], pair[1])
	}
	h.Set("Connection", "close")
	if res.StatusCode < 200 || res.StatusCode > 299 {
		h.Set("Content-Length", "0")
		c.realtimeHead(res.StatusCode, h)
		return
	}
	for name, usual := range map[string]string{"Content-Type": "text/event-stream", "Cache-Control": "no-cache"} {
		if h.Set(name, usual); res.Header.Get(name) != "" {
			h.Set(name, res.Header.Get(name))
		}
	}
	if c.realtimeHead(res.StatusCode, h) == nil {
		io.Copy(c.client, res.Body)
	}
}

func (t *realtimeTarget) confirm(ctx context.Context, carrier http.RoundTripper) bool {
	for _, bare := range []bool{true, false} {
		ask, _ := http.NewRequestWithContext(ctx, "GET", t.url.Scheme+"://"+t.url.Host+"/health", nil)
		for name, value := range t.headers {
			if !bare && !strings.EqualFold(name, "cookie") {
				ask.Header.Set(name, value)
			}
		}
		res, err := carrier.RoundTrip(ask)
		if err != nil {
			return false
		}
		var health struct{ ServerID string }
		named := json.NewDecoder(io.LimitReader(res.Body, identityMax)).Decode(&health) == nil && res.StatusCode == 200 && health.ServerID != ""
		res.Body.Close()
		if named {
			return health.ServerID == t.server
		}
	}
	return false
}

func (c *spaceCall) realtimeHead(status int, h http.Header) error {
	var head bytes.Buffer
	fmt.Fprintf(&head, "HTTP/1.1 %d %s\r\n", status, http.StatusText(status))
	h.Write(&head)
	head.WriteString("\r\n")
	_, err := c.client.Write(head.Bytes())
	return err
}

func (c *spaceCall) realtimeSay(status int, message string) {
	var body bytes.Buffer
	text := json.NewEncoder(&body)
	text.SetEscapeHTML(false)
	text.Encode(map[string]string{"error": message})
	out := bytes.TrimSuffix(body.Bytes(), []byte("\n"))
	h := http.Header{}
	for _, pair := range c.Extra {
		h.Add(pair[0], pair[1])
	}
	h.Set("Connection", "close")
	h.Set("Content-Type", "application/json; charset=utf-8")
	h.Set("Content-Length", fmt.Sprint(len(out)))
	c.vary(h)
	if c.realtimeHead(status, h) == nil {
		c.client.Write(out)
	}
}

// The window's socket opens first, as it did in the old server, and closes
// with a reason when the other side cannot be reached.
func (c *spaceCall) realtimeSocket(req *http.Request, src *bufio.Reader) {
	key := req.Header.Get("Sec-WebSocket-Key")
	accept := func(key string) string {
		sum := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
		return base64.StdEncoding.EncodeToString(sum[:])
	}
	if c.realtimeHead(101, http.Header{"Upgrade": {"websocket"}, "Connection": {"Upgrade"}, "Sec-Websocket-Accept": {accept(key)}}) != nil {
		return
	}
	piping := make(chan struct{})
	close(piping)
	end := func(code int, reason string) {
		c.client.SetWriteDeadline(parityNow().Add(time.Second))
		c.client.Write(append([]byte{0x88, byte(len(reason) + 2), byte(code >> 8), byte(code)}, reason...))
		if line, ok := c.client.(*net.TCPConn); ok && line.CloseWrite() == nil {
			line.SetReadDeadline(parityNow().Add(2 * time.Second))
			<-piping
			io.Copy(io.Discard, src)
		}
	}
	t := realtimeResolve(realtimeWindow(c.ctx), c.Target, true)
	if t == nil {
		end(1008, "Realtime proxy is unavailable")
		return
	}
	conn, back := t.socket(c.ctx, key, accept(key))
	if conn == nil {
		end(1011, "Realtime proxy upstream error")
		return
	}
	defer conn.Close()
	defer context.AfterFunc(c.ctx, func() { conn.Close() })()
	piping = make(chan struct{})
	go func() { defer close(piping); io.Copy(conn, src); conn.Close() }()
	frames := &socketFrames{}
	io.Copy(io.MultiWriter(c.client, frames), back)
	if !frames.closed {
		end(1000, "")
	}
}

// Follows the frames on their way, to tell a goodbye from a cut line.
type socketFrames struct {
	head   []byte
	left   uint64
	closed bool
}

func (f *socketFrames) Write(p []byte) (int, error) {
	n := len(p)
	for len(p) > 0 {
		if f.left > 0 {
			take := min(f.left, uint64(len(p)))
			p, f.left = p[take:], f.left-take
			continue
		}
		f.head, p = append(f.head, p[0]), p[1:]
		if len(f.head) < 2 {
			continue
		}
		size, wide := uint64(f.head[1]&127), 0
		if size > 125 {
			wide = 2 << (2 * (size - 126))
		}
		if len(f.head) < 2+wide {
			continue
		}
		if wide > 0 {
			size = 0
			for _, b := range f.head[2:] {
				size = size<<8 | uint64(b)
			}
		}
		f.closed = f.closed || f.head[0]&15 == 8
		f.left, f.head = size, f.head[:0]
	}
	return n, nil
}

func (t *realtimeTarget) socket(ctx context.Context, key, accept string) (net.Conn, *bufio.Reader) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	conn, err := t.open(ctx)
	if err != nil {
		return nil, nil
	}
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	h := http.Header{}
	for name, value := range t.headers {
		h.Set(name, value)
	}
	for name, value := range map[string]string{"Origin": t.url.Scheme + "://" + t.url.Host, "Upgrade": "websocket", "Connection": "Upgrade",
		"Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": key} {
		h.Set(name, value)
	}
	h.Del("Host")
	var ask bytes.Buffer
	fmt.Fprintf(&ask, "GET %s HTTP/1.1\r\nHost: %s\r\n", t.url.RequestURI(), t.url.Host)
	h.Write(&ask)
	ask.WriteString("\r\n")
	back := bufio.NewReader(conn)
	if _, err = conn.Write(ask.Bytes()); err == nil {
		var res *http.Response
		if res, err = http.ReadResponse(back, &http.Request{Method: "GET"}); err == nil && (res.StatusCode != 101 ||
			!strings.EqualFold(res.Header.Get("Upgrade"), "websocket") || res.Header.Get("Sec-WebSocket-Accept") != accept || res.Header.Get("Sec-WebSocket-Extensions") != "") {
			err = io.ErrUnexpectedEOF
		}
	}
	if err != nil || !stop() {
		conn.Close()
		return nil, nil
	}
	return conn, back
}
