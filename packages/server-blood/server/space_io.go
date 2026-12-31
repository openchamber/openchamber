// Local transport for the Blood dispatcher. Never opens a network connection:
// the only upstream is a socketpair with the verified Place command.
package main

/*
#include <stdint.h>
*/
import "C"

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unsafe"

	"ocplace/plat"
)

const spaceHost = "127.0.0.1:27600"
const spaceProgram = `const net = require("node:net"); const [host, port] = process.argv.slice(1); const socket = net.connect({ host, port: Number(port) }); const leave = (code) => process.stdout.write("", () => process.exit(code)); socket.on("error", (error) => { process.stderr.write(String(error.code || error.message)); leave(1); }); socket.on("connect", () => { process.stdin.pipe(socket); socket.pipe(process.stdout, { end: false }); }); socket.on("close", () => leave(0)); process.stdin.on("error", () => socket.destroy()); process.stdout.on("error", () => socket.destroy());`

var spaceToken = regexp.MustCompile(`^[a-zA-Z0-9_-]{32,128}$`)
var spaceAPI = regexp.MustCompile(`(?i)^(?:application/(?:json|x-ndjson|ndjson|octet-stream)|text/(?:plain|event-stream))(?:[ \t]*;[ \t]*charset=(?:utf-8|"utf-8"))?$`)
var spaceMedia = regexp.MustCompile(`(?i)^(?:image/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)|(?:video|audio)/[a-z0-9.+-]+)$`)

type spaceHead struct {
	Serial, Browser  uint64
	ID, Wire         string
	WS, Expect, Body bool
	DesktopPreview   bool
}
type spaceCall struct {
	spaceHead
	ctx        context.Context
	cancel     context.CancelFunc
	client     net.Conn
	grant      chan []string
	argv       []string
	generation uint64
}
type spaceSession struct {
	lock          chan struct{}
	cookie, token string
	renew         time.Time
}

var spaceRegistry = struct {
	sync.Mutex
	calls      map[uint64]*spaceCall
	sessions   map[string]*spaceSession
	generation uint64
	running    sync.WaitGroup
}{calls: make(map[uint64]*spaceCall), sessions: make(map[string]*spaceSession)}

//export ocspaceio_open
func ocspaceio_open(fd C.int32_t, head *C.char, n C.uint64_t, tail *C.char, size C.uint64_t) C.int32_t {
	file := os.NewFile(uintptr(fd), "space-client")
	if file == nil {
		return 0
	}
	client, err := net.FileConn(file)
	file.Close()
	if err != nil {
		return 0
	}
	c := &spaceCall{client: client, grant: make(chan []string, 1)}
	if n > 1<<20 || size > 16<<20 || json.Unmarshal(C.GoBytes(unsafe.Pointer(head), C.int(n)), &c.spaceHead) != nil {
		client.Close()
		return 0
	}
	early := C.GoBytes(unsafe.Pointer(tail), C.int(size))
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	count := 0
	for _, other := range spaceRegistry.calls {
		if other.ID == c.ID && other.WS == c.WS {
			count++
		}
	}
	if len(spaceRegistry.calls) >= 256 || spaceRegistry.calls[c.Serial] != nil || c.WS && count >= 72 || !c.WS && count >= 8 {
		c.refuse(503, "space_socket_limit")
		client.Close()
		return 0
	}
	c.ctx, c.cancel = context.WithCancel(context.Background())
	c.generation = spaceRegistry.generation
	spaceRegistry.calls[c.Serial] = c
	spaceRegistry.running.Add(1)
	go c.run(early)
	return 1
}

//export ocspaceio_pending
func ocspaceio_pending(serial C.uint64_t) C.int32_t {
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if c := spaceRegistry.calls[uint64(serial)]; c != nil && c.ctx.Err() == nil {
		return 1
	}
	return 0
}

//export ocspaceio_resolve
func ocspaceio_resolve(serial C.uint64_t, p *C.char, n C.uint64_t) {
	var argv []string
	if n > 65536 || json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &argv) != nil {
		argv = nil
	}
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if c := spaceRegistry.calls[uint64(serial)]; c != nil && c.ctx.Err() == nil {
		select {
		case c.grant <- argv:
		default:
		}
	}
}

//export ocspaceio_active
func ocspaceio_active() C.int32_t {
	spaceFollow.Lock()
	following := len(spaceFollow.live)
	spaceFollow.Unlock()
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if len(spaceRegistry.calls)+len(spaceRegistry.sessions)+following > 0 {
		return 1
	}
	return 0
}

//export ocspaceio_revoke
func ocspaceio_revoke(browser C.uint64_t) {
	if browser == 0 {
		ocspaceio_unfollow()
	}
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if browser == 0 {
		clear(spaceRegistry.sessions)
		spaceRegistry.generation++
	}
	for _, c := range spaceRegistry.calls {
		if browser != 0 && c.Browser != uint64(browser) {
			continue
		}
		if browser == 0 && c.argv == nil {
			select {
			case c.grant <- nil:
			default:
				c.cancel()
			}
		} else {
			c.cancel()
		}
	}
}

//export ocspaceio_shutdown
func ocspaceio_shutdown() {
	ocspaceio_unfollow()
	spaceRegistry.Lock()
	for _, c := range spaceRegistry.calls {
		c.cancel()
	}
	clear(spaceRegistry.sessions)
	spaceRegistry.Unlock()
	spaceRegistry.running.Wait()
}

func (c *spaceCall) refuse(status int, code string) {
	c.client.SetWriteDeadline(time.Now().Add(time.Second))
	fmt.Fprintf(c.client, "HTTP/1.1 %d %s\r\nConnection: close\r\nContent-Type: application/json\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n\r\n{\"code\":%q,\"error\":%q}", status, http.StatusText(status), code, code)
}

// Detect a departed client even during login, handshake or silent SSE,
// without consuming early WS bytes or competing with the request body reader.
func (c *spaceCall) monitor() {
	raw, err := c.client.(*net.TCPConn).SyscallConn()
	if err != nil {
		c.cancel()
		return
	}
	t := time.NewTicker(50 * time.Millisecond)
	defer t.Stop()
	for {
		select {
		case <-c.ctx.Done():
			return
		case <-t.C:
			gone := false
			if raw.Control(func(fd uintptr) { gone = plat.Departed(int(fd)) }) != nil || gone {
				c.cancel()
				return
			}
		}
	}
}

func (c *spaceCall) run(early []byte) {
	defer spaceRegistry.running.Done()
	defer func() {
		c.cancel()
		c.client.Close()
		spaceRegistry.Lock()
		delete(spaceRegistry.calls, c.Serial)
		spaceRegistry.Unlock()
	}()
	context.AfterFunc(c.ctx, func() { c.client.Close() })
	go c.monitor()
	src := bufio.NewReader(io.MultiReader(strings.NewReader(c.Wire), bytes.NewReader(early), c.client))
	req, err := http.ReadRequest(src)
	if err != nil || req.Host != spaceHost || req.URL.IsAbs() || !strings.HasPrefix(req.URL.Path, "/") {
		c.refuse(400, "invalid_request")
		return
	}
	if c.WS {
		key, err := base64.StdEncoding.DecodeString(req.Header.Get("Sec-WebSocket-Key"))
		if err != nil || len(key) != 16 {
			c.refuse(400, "invalid_request")
			return
		}
	}
	var argv []string
	select {
	case <-c.ctx.Done():
		return
	case <-time.After(30 * time.Second):
		c.refuse(503, "place_unreachable")
		return
	case argv = <-c.grant:
	}
	if len(argv) == 0 {
		if argv == nil {
			c.refuse(404, "isolated_spaces_off")
		} else {
			c.refuse(404, "space_not_found")
		}
		return
	}
	if len(argv) == 1 && argv[0] == "stopped" {
		c.refuse(503, "space_not_running")
		return
	}
	if !filepath.IsAbs(argv[0]) {
		c.refuse(503, "place_unreachable")
		return
	}
	// The pinned container identity is part of argv. A recycled space ID
	// must not receive the previous incarnation's credential.
	key := c.ID + "\x00" + strings.Join(argv, "\x00")
	spaceRegistry.Lock()
	if c.generation != spaceRegistry.generation || c.ctx.Err() != nil {
		spaceRegistry.Unlock()
		return
	}
	c.argv = argv
	s := spaceRegistry.sessions[key]
	if s == nil {
		if len(spaceRegistry.sessions) >= 256 {
			spaceRegistry.Unlock()
			c.refuse(503, "space_socket_limit")
			return
		}
		s = &spaceSession{lock: make(chan struct{}, 1)}
		spaceRegistry.sessions[key] = s
	}
	spaceRegistry.Unlock()
	if c.Expect {
		fmt.Fprint(c.client, "HTTP/1.1 100 Continue\r\n\r\n")
	}
	req.URL.Scheme, req.URL.Host, req.RequestURI = "http", spaceHost, ""
	req = req.WithContext(c.ctx)
	cookie, code := c.login(s, "")
	if code != "" {
		c.refuse(502, code)
		return
	}
	for attempt := 0; attempt < 2; attempt++ {
		req.Header.Set("Cookie", cookie)
		res, err := c.roundTrip(req)
		if err != nil {
			c.refuse(502, "space_unreachable")
			return
		}
		if res.StatusCode == 401 && attempt == 0 {
			res.Body.Close()
			cookie, code = c.login(s, cookie)
			if code != "" {
				c.refuse(502, code)
				return
			}
			if c.Body {
				c.refuse(503, "space_session_expired")
				return
			}
			continue
		}
		defer res.Body.Close()
		if c.WS {
			c.socket(req, res, src)
			return
		}
		if res.StatusCode == 401 {
			c.refuse(502, "space_login_failed")
			return
		}
		if res.StatusCode >= 300 && res.StatusCode < 400 && res.StatusCode != 304 {
			c.refuse(502, "space_redirected")
			return
		}
		if res.StatusCode < 200 || res.StatusCode > 599 {
			c.refuse(502, "space_unreachable")
			return
		}
		c.reply(req, res)
		return
	}
}

func (c *spaceCall) command(ctx context.Context, args ...string) *plat.Cmd {
	cmd := plat.Command(ctx, c.argv[0], append(c.argv[1:len(c.argv):len(c.argv)], args...)...)
	plat.DockerEnv(cmd)
	return cmd
}

func (c *spaceCall) token() string {
	ctx, stop := context.WithTimeout(c.ctx, 10*time.Second)
	defer stop()
	cmd := c.command(ctx, "/bin/cat", "/home/space/.openchamber-space/token")
	out := &placeBounded{remaining: 130, cancel: stop}
	cmd.Stdout = out
	if cmd.Run() != nil || ctx.Err() != nil {
		return ""
	}
	token := strings.TrimSuffix(strings.TrimSuffix(out.buf.String(), "\n"), "\r")
	if !spaceToken.MatchString(token) {
		return ""
	}
	return token
}

func (c *spaceCall) login(s *spaceSession, expired string) (string, string) {
	select {
	case <-c.ctx.Done():
		return "", "space_unreachable"
	case s.lock <- struct{}{}:
	}
	defer func() { <-s.lock }()
	if s.cookie != "" && s.cookie != expired && time.Now().Before(s.renew) {
		return s.cookie, ""
	}
	s.cookie = ""
	if expired != "" {
		s.token = ""
	}
	for attempt := 0; attempt < 2; attempt++ {
		if s.token == "" {
			s.token = c.token()
		}
		if s.token == "" {
			return "", "space_token_unreadable"
		}
		ctx, stop := context.WithTimeout(c.ctx, 30*time.Second)
		body, _ := json.Marshal(map[string]string{"password": s.token})
		req, _ := http.NewRequestWithContext(ctx, "POST", "http://"+spaceHost+"/auth/session", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept-Encoding", "identity")
		res, err := c.roundTrip(req)
		if err != nil {
			stop()
			return "", "space_unreachable"
		}
		cookies := res.Header.Values("Set-Cookie")
		res.Body.Close()
		stop()
		if res.StatusCode == 200 && len(cookies) > 0 {
			ck, err := http.ParseSetCookie(cookies[0])
			if err == nil && ck.Value != "" && ck.MaxAge >= 0 {
				ttl := 12 * time.Hour
				if ck.MaxAge > 0 && ck.MaxAge < 31536000 {
					ttl = time.Duration(ck.MaxAge) * time.Second
				}
				s.cookie = strings.TrimSpace(strings.SplitN(cookies[0], ";", 2)[0])
				s.renew = time.Now().Add(ttl * 9 / 10)
				return s.cookie, ""
			}
		}
		s.token = ""
		if expired != "" {
			break
		}
	}
	return "", "space_login_failed"
}

func (c *spaceCall) roundTrip(req *http.Request) (*http.Response, error) {
	// The exec channel is a separate client of the inner server. Login
	// and subsequent cookie requests must both name its loopback origin.
	// Never carry the browser's host origin across the boundary.
	req.Header.Set("Origin", "http://"+spaceHost)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	ctx := req.Context()
	tr := &http.Transport{DisableCompression: true, DisableKeepAlives: true, MaxResponseHeaderBytes: 16384, ResponseHeaderTimeout: 30 * time.Second}
	if req.Method == "POST" && req.URL.Path == "/api/config/reload" && c.client == nil {
		tr.ResponseHeaderTimeout = 180 * time.Second
	}
	tr.DialContext = func(_ context.Context, _, addr string) (net.Conn, error) {
		if addr != spaceHost || ctx.Err() != nil {
			return nil, errors.New("invalid bridge")
		}
		cmd := c.command(ctx, "/usr/local/bin/node", "-e", spaceProgram, "127.0.0.1", "27600")
		return plat.Bridge(cmd)
	}
	return tr.RoundTrip(req)
}

func (c *spaceCall) reply(req *http.Request, res *http.Response) {
	h := make(http.Header)
	for _, k := range []string{"Content-Disposition", "Content-Range", "Accept-Ranges", "Cache-Control", "Expires", "Pragma", "Etag", "Last-Modified", "Vary", "Date", "X-Accel-Buffering", "X-Next-Cursor", "X-File-Encoding"} {
		if value := res.Header.Get(k); value != "" {
			h.Set(k, value)
		}
	}
	if res.ContentLength >= 0 && res.StatusCode != 204 {
		h.Set("Content-Length", fmt.Sprint(res.ContentLength))
	}
	ct := strings.TrimSpace(res.Header.Get("Content-Type"))
	raw := strings.EqualFold(req.URL.Path, "/api/fs/raw")
	switch {
	case spaceMedia.MatchString(ct) || !raw && spaceAPI.MatchString(ct):
		h.Set("Content-Type", ct)
	case raw || strings.Contains(ct, ","):
		h.Set("Content-Type", "application/octet-stream")
		h.Set("Content-Disposition", "attachment")
	default:
		h.Set("Content-Type", "text/plain; charset=utf-8")
	}
	if strings.HasPrefix(strings.ToLower(ct), "text/event-stream") {
		h.Set("Cache-Control", "no-cache")
		h.Set("X-Accel-Buffering", "no")
	}
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	if c.DesktopPreview {
		h.Set("Access-Control-Allow-Origin", "openchamber-ui://app")
		h.Set("Cache-Control", "no-store")
	}
	h.Set("Connection", "close")
	fmt.Fprintf(c.client, "HTTP/1.1 %d %s\r\n", res.StatusCode, http.StatusText(res.StatusCode))
	if h.Write(c.client) != nil {
		return
	}
	if _, err := io.WriteString(c.client, "\r\n"); err != nil {
		return
	}
	if req.Method != "HEAD" {
		io.Copy(c.client, res.Body)
	}
}

func (c *spaceCall) socket(req *http.Request, res *http.Response, src *bufio.Reader) {
	socket, ok := res.Body.(io.ReadWriteCloser)
	accept := sha1.Sum([]byte(req.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if !ok || res.StatusCode != 101 || !strings.EqualFold(res.Header.Get("Upgrade"), "websocket") ||
		res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(accept[:]) {
		status := res.StatusCode
		if status < 400 || status >= 600 {
			status = 502
		}
		c.refuse(status, "space_socket_refused")
		return
	}
	h := make(http.Header)
	for _, k := range []string{"Sec-WebSocket-Accept", "Sec-WebSocket-Protocol", "Sec-WebSocket-Extensions"} {
		if value := res.Header.Get(k); value != "" {
			h.Set(k, value)
		}
	}
	fmt.Fprint(c.client, "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n")
	if h.Write(c.client) != nil {
		return
	}
	if _, err := io.WriteString(c.client, "\r\n"); err != nil {
		return
	}
	go func() { io.Copy(socket, src); c.cancel() }()
	_, err := io.Copy(c.client, socket)
	c.client.SetWriteDeadline(time.Now().Add(time.Second))
	if err != nil {
		io.WriteString(c.client, "\x88\x13\x03\xf3space_unreachable")
	} else {
		io.WriteString(c.client, "\x88\x0e\x03\xf4space_closed")
	}
}
