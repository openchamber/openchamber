// Local transport for the Blood dispatcher. Never opens a network connection:
// the only upstream is a process that Blood named for this space.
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
	"regexp"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"
	"unsafe"

	"ocplace/plat"
)

const spaceHost = "127.0.0.1:27600"
const spaceProgram = `const net = require("node:net"); const [host, port] = process.argv.slice(1); const socket = net.connect({ host, port: Number(port) }); const leave = (code) => process.stdout.write("", () => process.exit(code)); socket.on("error", (error) => { process.stderr.write(String(error.code || error.message)); leave(1); }); socket.on("connect", () => { process.stdin.pipe(socket); socket.pipe(process.stdout, { end: false }); }); socket.on("close", () => leave(0)); process.stdin.on("error", () => socket.destroy()); process.stdout.on("error", () => socket.destroy());`

var spaceToken = regexp.MustCompile(`^[a-zA-Z0-9_-]{32,128}$`)
var spaceAPI = regexp.MustCompile(`(?i)^(?:application/(?:json|x-ndjson|ndjson|octet-stream)|text/(?:plain|event-stream))(?:[ \t]*;[ \t]*charset=(?:utf-8|"utf-8"))?$`)
var spaceMedia = regexp.MustCompile(`(?i)^(?:image/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)|(?:video|audio)/[a-z0-9.+-]+)$`)

// As forwarder.ts and websocket.ts of the old server.
const (
	spaceStreams   = 8
	spaceSockets   = 72
	spaceIdle      = 4 * time.Second
	spaceLogin     = 30 * time.Second
	spaceHandshake = 30 * time.Second
	spaceSecret    = 512 << 10
)

type spaceHead struct {
	Serial, Browser          uint64
	ID, Wire                 string
	WS, Expect, Body, Secret bool
	// What every answer of this server says to its caller.
	Extra [][2]string
	// The server would compress a text answer at this address.
	Squeeze bool
	// Where another machine answers on this computer; 0 for a space.
	Port uint16
	// The address a desktop window wants live updates from, see realtime_proxy.go.
	Realtime bool
	Target   string
}

// What Blood decided about a request: the command that reaches the space, or
// why there is none.
type spaceGrant struct {
	Argv          []string
	Status        int
	Code, Message string
}

type spaceFault struct {
	status        int
	code, message string
	stale         bool
}

func (f *spaceFault) Error() string { return f.message }

func spaceShort(text string) string {
	text = strings.Join(strings.Fields(text), " ")
	if utf8.RuneCountInString(text) > 300 {
		text = string([]rune(text)[:300])
	}
	return text
}

func spaceFaultOf(err error) *spaceFault {
	var known *spaceFault
	if errors.As(err, &known) {
		return known
	}
	why := err.Error()
	if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
		why = "socket hang up"
	}
	return &spaceFault{status: 502, code: "space_unreachable", message: "The server inside the space could not be reached: " + spaceShort(why)}
}

type spaceCall struct {
	spaceHead
	ctx        context.Context
	cancel     context.CancelFunc
	client     net.Conn
	grant      chan *spaceGrant
	granted    bool
	generation uint64
}

// One login and its streams for each space.
type spaceSession struct {
	argv          []string
	lock          chan struct{}
	cookie, token string
	renew         time.Time
	transport     *http.Transport
	ctx           context.Context
	cancel        context.CancelFunc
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
	c := &spaceCall{client: client, grant: make(chan *spaceGrant, 1)}
	if n > 1<<20 || size > 16<<20 || json.Unmarshal(C.GoBytes(unsafe.Pointer(head), C.int(n)), &c.spaceHead) != nil {
		client.Close()
		return 0
	}
	early := C.GoBytes(unsafe.Pointer(tail), C.int(size))
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if spaceRegistry.calls[c.Serial] != nil {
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
	g := &spaceGrant{}
	if n > 65536 || json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), g) != nil {
		g = &spaceGrant{Status: 502, Code: "space_unreachable", Message: "The server inside the space could not be reached: "}
	}
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if c := spaceRegistry.calls[uint64(serial)]; c != nil && c.ctx.Err() == nil {
		select {
		case c.grant <- g:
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
		followStop("")
	}
	spaceRegistry.Lock()
	defer spaceRegistry.Unlock()
	if browser == 0 {
		spaceForget()
		spaceRegistry.generation++
	}
	for _, c := range spaceRegistry.calls {
		if browser == 0 && (c.Port != 0 || c.Realtime) || browser != 0 && c.Browser != uint64(browser) {
			continue
		}
		if browser == 0 && !c.granted {
			select {
			case c.grant <- &spaceGrant{Status: 404, Code: "isolated_spaces_off", Message: "Isolated spaces are turned off."}:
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
	followStop("")
	spaceRegistry.Lock()
	for _, c := range spaceRegistry.calls {
		c.cancel()
	}
	spaceForget()
	spaceRegistry.Unlock()
	spaceRegistry.running.Wait()
}

// The caller holds the lock.
func spaceForget() {
	for _, s := range spaceRegistry.sessions {
		s.cancel()
	}
	clear(spaceRegistry.sessions)
}

func (c *spaceCall) refuse(status int, code, message string) {
	var body bytes.Buffer
	text := json.NewEncoder(&body)
	text.SetEscapeHTML(false)
	text.Encode(struct {
		Error string `json:"error"`
		Code  string `json:"code"`
	}{message, code})
	out := bytes.TrimSuffix(body.Bytes(), []byte("\n"))
	c.client.SetWriteDeadline(parityNow().Add(time.Second))
	h := make(http.Header)
	if !c.WS {
		for _, pair := range c.Extra {
			h.Add(pair[0], pair[1])
		}
	}
	h.Set("Connection", "close")
	h.Set("Content-Type", "application/json; charset=utf-8")
	h.Set("Content-Length", strconv.Itoa(len(out)))
	c.vary(h)
	fmt.Fprintf(c.client, "HTTP/1.1 %d %s\r\n", status, http.StatusText(status))
	h.Write(c.client)
	c.client.Write(append([]byte("\r\n"), out...))
}

var spaceSqueezable = regexp.MustCompile(`(?i)^(?:text/[^;]*|[^;]*\+(?:json|xml|text)|application/x-virtualbox-[^;]*|application/dart|application/ecmascript|application/javascript|application/json|application/octet-stream|application/postscript|application/raml\+yaml|application/rtf|application/tar|application/toml|application/vnd\.dart|application/vnd\.ms-fontobject|application/vnd\.ms-opentype|application/wasm|application/x-httpd-php|application/x-javascript|application/x-ns-proxy-autoconfig|application/x-sh|application/x-tar|application/x-www-form-urlencoded|application/xml|application/xml-dtd|font/otf|font/ttf|image/bmp|image/vnd\.adobe\.photoshop|image/vnd\.microsoft\.icon|image/vnd\.ms-dds|image/x-icon|image/x-ms-bmp|message/rfc822|model/gltf-binary|x-shader/x-fragment|x-shader/x-vertex)\s*(?:;|$)`)

// Answers that could be compressed say that they depend on the caller's encodings.
func (c *spaceCall) vary(h http.Header) {
	if !c.Squeeze || h.Get("Content-Range") != "" ||
		!spaceSqueezable.MatchString(h.Get("Content-Type")) || strings.HasPrefix(strings.ToLower(h.Get("Content-Type")), "text/event-stream") ||
		strings.Contains(strings.ToLower(h.Get("Cache-Control")), "no-transform") {
		return
	}
	old := strings.Join(h.Values("Vary"), ", ")
	for _, part := range strings.Split(old, ",") {
		if part = strings.TrimSpace(part); part == "*" || strings.EqualFold(part, "accept-encoding") {
			return
		}
	}
	if old != "" {
		old += ", "
	}
	h.Set("Vary", old+"Accept-Encoding")
}

func (c *spaceCall) fail(err error) {
	if c.ctx.Err() == nil {
		f := spaceFaultOf(err)
		c.refuse(f.status, f.code, f.message)
	}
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
		c.refuse(400, "invalid_request", "Invalid request")
		return
	}
	if c.WS {
		key, err := base64.StdEncoding.DecodeString(req.Header.Get("Sec-WebSocket-Key"))
		if err != nil || len(key) != 16 {
			c.refuse(400, "invalid_request", "Invalid request")
			return
		}
	}
	if c.Realtime {
		c.realtime(req, src)
		return
	}
	if c.Port != 0 {
		c.machine(req, src)
		return
	}
	if c.Secret && !c.withoutSecret(req) {
		return
	}
	var g *spaceGrant
	select {
	case <-c.ctx.Done():
		return
	case <-time.After(2 * time.Minute):
		c.refuse(503, "place_unreachable", "The machine this space runs on cannot be reached.")
		return
	case g = <-c.grant:
	}
	if g.Code != "" || len(g.Argv) < 2 {
		c.refuse(g.Status, g.Code, g.Message)
		return
	}
	spaceRegistry.Lock()
	if c.generation != spaceRegistry.generation || c.ctx.Err() != nil {
		spaceRegistry.Unlock()
		return
	}
	if c.WS {
		count := 0
		for _, other := range spaceRegistry.calls {
			if other.ID == c.ID && other.WS && other.granted {
				count++
			}
		}
		if count >= spaceSockets {
			spaceRegistry.Unlock()
			c.refuse(503, "space_socket_limit", "Space "+c.ID+" has too many open sockets.")
			return
		}
	}
	c.granted = true
	s := spaceSessionFor(c.ID, g.Argv)
	spaceRegistry.Unlock()
	if c.Expect {
		fmt.Fprint(c.client, "HTTP/1.1 100 Continue\r\n\r\n")
	}
	cookie, err := s.login(c.ctx, "")
	if err != nil {
		c.fail(err)
		return
	}
	if c.WS {
		c.socket(s, req, src, cookie)
		return
	}
	req.URL.Scheme, req.URL.Host, req.RequestURI = "http", spaceHost, ""
	req = req.WithContext(c.ctx)
	res, err := s.send(req, cookie, !c.Body)
	if err == nil && res.StatusCode == 401 {
		spaceDrain(res)
		if cookie, err = s.login(c.ctx, cookie); err == nil {
			if c.Body {
				c.refuse(503, "space_session_expired", "The session with the server inside the space had expired and was renewed. Send the request again.")
				return
			}
			if res, err = s.send(req, cookie, true); err == nil && res.StatusCode == 401 {
				spaceDrain(res)
				err = spaceRefusedAgain()
			}
		}
	}
	if err != nil {
		c.fail(err)
		return
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 && res.StatusCode < 400 && res.StatusCode != 304 {
		c.refuse(502, "space_redirected", "The server inside the space answered with a redirect, which is not followed")
		return
	}
	c.reply(req, res)
}

func spaceRefusedAgain() error {
	return &spaceFault{status: 502, code: "space_login_failed", message: "The server inside the space refused a session it had just issued"}
}

func spaceDrain(res *http.Response) {
	io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10))
	res.Body.Close()
}

// A window that others can read on the way may say no to a request for a
// secret. It may not carry the secret itself.
func (c *spaceCall) withoutSecret(req *http.Request) bool {
	raw, err := io.ReadAll(io.LimitReader(req.Body, spaceSecret+1))
	if err != nil {
		c.cancel()
		return false
	}
	if len(raw) > spaceSecret {
		c.refuse(413, "body_too_large", "This secret answer is larger than the host reads.")
		return false
	}
	var answer map[string]json.RawMessage
	if json.Unmarshal(raw, &answer) != nil || answer == nil {
		c.refuse(400, "invalid_body", "This secret answer is not a JSON object.")
		return false
	}
	_, one := answer["value"]
	many, some := answer["values"]
	if some {
		var fields map[string]json.RawMessage
		some = json.Unmarshal(many, &fields) != nil || fields == nil || len(fields) > 0
	}
	if one || some {
		c.refuse(403, "insecure_connection", "This window reaches OpenChamber over plain HTTP from another computer, so the secret was not sent. Open OpenChamber over HTTPS, through the relay, or on the computer it runs on.")
		return false
	}
	// Written again, so the space cannot read more in it than was checked here.
	clean, err := json.Marshal(answer)
	if err != nil {
		c.refuse(400, "invalid_body", "This secret answer is not a JSON object.")
		return false
	}
	req.Body, req.ContentLength, req.TransferEncoding = io.NopCloser(bytes.NewReader(clean)), int64(len(clean)), nil
	req.Header.Del("Content-Encoding")
	req.Header.Set("Content-Type", "application/json")
	return true
}

// The caller holds the lock.
func spaceSessionFor(id string, argv []string) *spaceSession {
	s := spaceRegistry.sessions[id]
	if s != nil && strings.Join(s.argv, "\x00") == strings.Join(argv, "\x00") {
		return s
	}
	if s != nil {
		s.cancel()
	}
	s = &spaceSession{argv: argv, lock: make(chan struct{}, 1)}
	s.ctx, s.cancel = context.WithCancel(context.Background())
	s.transport = &http.Transport{
		DisableCompression: true, MaxConnsPerHost: spaceStreams, MaxIdleConnsPerHost: spaceStreams,
		IdleConnTimeout: spaceIdle, MaxResponseHeaderBytes: 64 << 10,
		DialContext: func(context.Context, string, string) (net.Conn, error) { return s.dial() },
	}
	context.AfterFunc(s.ctx, s.transport.CloseIdleConnections)
	spaceRegistry.sessions[id] = s
	return s
}

// A stream to the server inside, over the input and output of a process.
type spaceConn struct {
	net.Conn
	name   string
	cancel context.CancelFunc
	said   *spaceSaid
	ended  chan error
	once   sync.Once
	why    error
	got    atomic.Bool
}

type spaceSaid struct {
	sync.Mutex
	text []byte
}

func (w *spaceSaid) Write(p []byte) (int, error) {
	w.Lock()
	defer w.Unlock()
	if left := 4096 - len(w.text); left > 0 {
		w.text = append(w.text, p[:min(left, len(p))]...)
	}
	return len(p), nil
}

func (s *spaceSession) dial() (net.Conn, error) {
	ctx, cancel := context.WithCancel(s.ctx)
	args := append(s.argv[1:len(s.argv):len(s.argv)], "/usr/local/bin/node", "-e", spaceProgram, "127.0.0.1", "27600")
	cmd := plat.Command(ctx, s.argv[0], args...)
	c := &spaceConn{name: s.argv[0] + " " + s.argv[1], cancel: cancel, said: &spaceSaid{}, ended: make(chan error, 1)}
	cmd.Stderr = c.said
	conn, err := plat.Bridge(cmd, func(err error) { c.ended <- err })
	if err != nil {
		cancel()
		return nil, &spaceFault{status: 502, code: "space_unreachable", message: "The server inside the space could not be reached: " + spaceShort("Could not start "+s.argv[0]+": "+err.Error())}
	}
	c.Conn = conn
	return c, nil
}

func (c *spaceConn) Read(p []byte) (int, error) {
	n, err := c.Conn.Read(p)
	if n > 0 {
		c.got.Store(true)
	}
	if err == nil || n > 0 {
		return n, nil
	}
	return 0, c.reason(err)
}

func (c *spaceConn) Write(p []byte) (int, error) {
	n, err := c.Conn.Write(p)
	if err != nil {
		err = c.reason(err)
	}
	return n, err
}

// The process says why the stream ended.
func (c *spaceConn) reason(err error) error {
	c.once.Do(func() {
		c.why = err
		select {
		case end := <-c.ended:
			if end == nil && c.got.Load() {
				return
			}
			what := "exited with code 0"
			if end != nil {
				what = spaceEnding(end)
			}
			c.said.Lock()
			if text := strings.TrimSpace(string(c.said.text)); text != "" {
				what += ": " + text
			}
			c.said.Unlock()
			c.why = &spaceFault{status: 502, code: "space_unreachable", stale: true,
				message: "The server inside the space could not be reached: " + spaceShort(c.name+" "+what)}
		case <-time.After(time.Second):
		}
	})
	return c.why
}

func spaceEnding(err error) string {
	text := err.Error()
	if code, ok := strings.CutPrefix(text, "exit status "); ok {
		return "exited with code " + code
	}
	return "stopped by " + text
}

func (c *spaceConn) Close() error {
	c.cancel()
	return c.Conn.Close()
}

func spaceHeaders(h http.Header, cookie string) {
	h.Set("Cookie", cookie)
	h.Set("Accept-Encoding", "identity")
	if h.Get("User-Agent") == "" {
		h["User-Agent"] = []string{""}
	}
}

// A stream that died while it waited for work is replaced once.
func (s *spaceSession) send(req *http.Request, cookie string, again bool) (*http.Response, error) {
	spaceHeaders(req.Header, cookie)
	res, err := s.transport.RoundTrip(req)
	if err != nil && again && spaceFaultOf(err).stale && req.Context().Err() == nil {
		res, err = s.transport.RoundTrip(req)
	}
	return res, err
}

func (s *spaceSession) readToken(ctx context.Context) (string, error) {
	unreadable := func(why string) error {
		return &spaceFault{status: 502, code: "space_token_unreadable",
			message: "The token file of the server inside the space " + why + ". Something inside the space changed it."}
	}
	ctx, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	cmd := plat.Command(ctx, s.argv[0], append(s.argv[1:len(s.argv):len(s.argv)], "/bin/cat", "/home/space/.openchamber-space/token")...)
	out := &spaceBounded{left: 64 << 10, cancel: stop}
	said := &spaceSaid{}
	cmd.Stdout, cmd.Stderr = out, said
	err := cmd.Run()
	if out.over {
		return "", unreadable("is far too large")
	}
	if ctx.Err() != nil {
		return "", unreadable("could not be read in time")
	}
	if err != nil {
		why := strings.TrimSpace(string(said.text))
		if why == "" {
			why = strings.Replace(err.Error(), "exit status", "exit code", 1)
		}
		return "", &spaceFault{status: 502, code: "space_setup_failed", message: spaceShort("Could not read the server token inside the space: " + why)}
	}
	token := strings.TrimSpace(string(out.data))
	if token == "" {
		return "", unreadable("is empty")
	}
	if !spaceToken.MatchString(token) {
		return "", unreadable("does not hold a token")
	}
	return token, nil
}

type spaceBounded struct {
	data   []byte
	left   int
	over   bool
	cancel context.CancelFunc
}

func (w *spaceBounded) Write(p []byte) (int, error) {
	if len(p) > w.left {
		w.over = true
		w.cancel()
		return 0, errors.New("too large")
	}
	w.left -= len(p)
	w.data = append(w.data, p...)
	return len(p), nil
}

// The cookie of this server inside the space. `expired` is the one it refused.
func (s *spaceSession) login(ctx context.Context, expired string) (string, error) {
	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case s.lock <- struct{}{}:
	}
	defer func() { <-s.lock }()
	if s.cookie != "" && s.cookie != expired && parityNow().Before(s.renew) {
		return s.cookie, nil
	}
	s.cookie = ""
	if expired != "" {
		s.token = ""
	}
	status := 0
	for attempt := 0; attempt < 2; attempt++ {
		if s.token == "" {
			token, err := s.readToken(ctx)
			if err != nil {
				return "", err
			}
			s.token = token
		}
		limit, stop := context.WithTimeout(ctx, spaceLogin)
		body, _ := json.Marshal(map[string]string{"password": s.token})
		req, _ := http.NewRequestWithContext(limit, "POST", "http://"+spaceHost+"/auth/session", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept-Encoding", "identity")
		req.Header["User-Agent"] = []string{""}
		res, err := s.transport.RoundTrip(req)
		if err != nil {
			late := limit.Err() != nil && ctx.Err() == nil
			stop()
			if late {
				err = &spaceFault{status: 502, code: "space_login_failed", message: "The server inside the space did not answer the login in time"}
			}
			return "", err
		}
		lines := res.Header.Values("Set-Cookie")
		spaceDrain(res)
		stop()
		status = res.StatusCode
		if status == 200 && len(lines) > 0 {
			parts := strings.Split(lines[0], ";")
			if strings.Index(parts[0], "=") > 0 {
				ttl := 12 * time.Hour
				for _, part := range parts[1:] {
					name, value, _ := strings.Cut(strings.TrimSpace(part), "=")
					if age, err := strconv.ParseUint(value, 10, 31); err == nil && strings.EqualFold(name, "max-age") {
						ttl = time.Duration(age) * time.Second
					}
				}
				s.cookie, s.renew = strings.TrimSpace(parts[0]), parityNow().Add(ttl*9/10)
				return s.cookie, nil
			}
		}
		s.token = ""
		if expired != "" {
			break
		}
	}
	return "", &spaceFault{status: 502, code: "space_login_failed", message: fmt.Sprintf("The server inside the space did not accept the space's token (status %d)", status)}
}

func (c *spaceCall) reply(req *http.Request, res *http.Response) {
	h := make(http.Header)
	for _, pair := range c.Extra {
		h.Add(pair[0], pair[1])
	}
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
	if strings.Contains(strings.ToLower(ct), "text/event-stream") {
		h.Set("Cache-Control", "no-cache")
		h.Set("X-Accel-Buffering", "no")
	}
	h.Set("X-Content-Type-Options", "nosniff")
	h.Add("Content-Security-Policy", "default-src 'none'; sandbox")
	h.Set("Connection", "close")
	c.vary(h)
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

// The upgrade goes over a stream of its own, so it takes none of the eight.
func (s *spaceSession) upgrade(ctx context.Context, req *http.Request, cookie string) (net.Conn, *bufio.Reader, *http.Response, error) {
	conn, err := s.dial()
	if err != nil {
		return nil, nil, nil, err
	}
	gone := context.AfterFunc(ctx, func() { conn.Close() })
	late := time.AfterFunc(spaceHandshake, func() { conn.Close() })
	defer late.Stop()
	var ask bytes.Buffer
	fmt.Fprintf(&ask, "GET %s HTTP/1.1\r\nHost: %s\r\n", req.URL.RequestURI(), spaceHost)
	h := req.Header.Clone()
	h.Set("Cookie", cookie)
	h.Write(&ask)
	ask.WriteString("\r\n")
	_, err = conn.Write(ask.Bytes())
	var res *http.Response
	src := bufio.NewReader(conn)
	if err == nil {
		res, err = http.ReadResponse(src, req)
	}
	if err == nil {
		return conn, src, res, nil
	}
	gone()
	conn.Close()
	message := "The server inside the space closed the upgrade"
	if !late.Stop() {
		message = "The server inside the space did not answer the upgrade in time"
	} else if known := spaceFaultOf(err); known.stale {
		return nil, nil, nil, known
	}
	return nil, nil, nil, &spaceFault{status: 502, code: "space_unreachable", message: "The server inside the space could not be reached: " + message}
}

func (c *spaceCall) socket(s *spaceSession, req *http.Request, src *bufio.Reader, cookie string) {
	conn, back, res, err := s.upgrade(c.ctx, req, cookie)
	if err == nil && res.StatusCode == 401 {
		conn.Close()
		if cookie, err = s.login(c.ctx, cookie); err == nil {
			conn, back, res, err = s.upgrade(c.ctx, req, cookie)
		}
	}
	if err != nil {
		c.fail(err)
		return
	}
	defer conn.Close()
	accept := sha1.Sum([]byte(req.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if res.StatusCode != 101 || !strings.EqualFold(res.Header.Get("Upgrade"), "websocket") ||
		res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(accept[:]) {
		status := res.StatusCode
		if status < 400 || status >= 600 {
			status = 502
		}
		c.refuse(status, "space_socket_refused", fmt.Sprintf("The server inside the space refused the socket with status %d.", res.StatusCode))
		return
	}
	var head bytes.Buffer
	head.WriteString("HTTP/1.1 101 Switching Protocols\r\n")
	for _, k := range []string{"Upgrade", "Connection", "Sec-WebSocket-Accept", "Sec-WebSocket-Protocol", "Sec-WebSocket-Extensions"} {
		if value := res.Header.Get(k); value != "" {
			fmt.Fprintf(&head, "%s: %s\r\n", strings.ToLower(k), value)
		}
	}
	head.WriteString("\r\n")
	if _, err := c.client.Write(head.Bytes()); err != nil {
		return
	}
	go func() { io.Copy(conn, src); c.cancel() }()
	_, err = io.Copy(c.client, back)
	c.client.SetWriteDeadline(parityNow().Add(time.Second))
	if err != nil {
		io.WriteString(c.client, "\x88\x13\x03\xf3space_unreachable")
	} else {
		io.WriteString(c.client, "\x88\x0e\x03\xf4space_closed")
	}
}

// A request of this server itself to the server inside a space.
type spaceInside struct {
	ID, Method, Path, Body string
	Argv                   []string
	Seconds, Limit         int
}

func (a *spaceInside) ask() (int, []byte, error) {
	spaceRegistry.Lock()
	s := spaceSessionFor(a.ID, a.Argv)
	spaceRegistry.Unlock()
	ctx, stop := context.WithCancel(s.ctx)
	defer stop()
	limit := time.Duration(a.Seconds) * time.Second
	var late atomic.Bool
	idle := time.AfterFunc(limit, func() { late.Store(true); stop() })
	defer idle.Stop()
	failed := func(err error) (int, []byte, error) {
		if late.Load() {
			err = &spaceFault{status: 502, code: "space_unreachable", message: "The server inside the space did not answer in time"}
		}
		return 0, nil, err
	}
	once := func(cookie string) (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, a.Method, "http://"+spaceHost+a.Path, strings.NewReader(a.Body))
		if err != nil {
			return nil, err
		}
		if a.Body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		req.Header.Set("Accept", "application/json")
		return s.send(req, cookie, false)
	}
	cookie, err := s.login(ctx, "")
	if err != nil {
		return failed(err)
	}
	res, err := once(cookie)
	if err != nil && spaceFaultOf(err).stale && ctx.Err() == nil {
		res, err = once(cookie)
	}
	if err == nil && res.StatusCode == 401 {
		spaceDrain(res)
		if cookie, err = s.login(ctx, cookie); err == nil {
			if res, err = once(cookie); err == nil && res.StatusCode == 401 {
				spaceDrain(res)
				err = spaceRefusedAgain()
			}
		}
	}
	if err != nil {
		return failed(err)
	}
	defer res.Body.Close()
	var out []byte
	part := make([]byte, 32<<10)
	for {
		n, err := res.Body.Read(part)
		idle.Reset(limit)
		out = append(out, part[:n]...)
		if len(out) > a.Limit {
			return 0, nil, &spaceFault{status: 502, code: "answer_too_large", message: fmt.Sprintf("the answer exceeds %d bytes", a.Limit)}
		}
		if err == io.EOF {
			return res.StatusCode, out, nil
		}
		if err != nil {
			return failed(err)
		}
	}
}

var spaceAnswers = struct {
	sync.Mutex
	next uint64
	held map[uint64][]byte
}{held: make(map[uint64][]byte)}

// Answers a ticket that ocspaceio_answer then trades for the answer.
// The first byte is 1 for an answer: four digits of status and the body.
// Otherwise a code, a zero byte and a message follow.
//
//export ocspaceio_inside
func ocspaceio_inside(p *C.char, n C.uint64_t) C.uint64_t {
	var a spaceInside
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &a) != nil || len(a.Argv) < 2 || a.Seconds <= 0 || a.Limit <= 0 {
		return 0
	}
	status, body, err := a.ask()
	var out []byte
	if err != nil {
		f := spaceFaultOf(err)
		out = append([]byte{0}, f.code+"\x00"+f.message...)
	} else {
		out = append([]byte{1}, append(fmt.Appendf(nil, "%04d", status), body...)...)
	}
	spaceAnswers.Lock()
	defer spaceAnswers.Unlock()
	spaceAnswers.next++
	spaceAnswers.held[spaceAnswers.next] = out
	return C.uint64_t(spaceAnswers.next)
}

// Answers the size and hands the answer over, once, when it fits.
//
//export ocspaceio_answer
func ocspaceio_answer(ticket C.uint64_t, out *C.char, size C.uint64_t) C.uint64_t {
	spaceAnswers.Lock()
	defer spaceAnswers.Unlock()
	held := spaceAnswers.held[uint64(ticket)]
	if len(held) > 0 && uint64(len(held)) <= uint64(size) {
		copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), len(held)), held)
		delete(spaceAnswers.held, uint64(ticket))
	}
	return C.uint64_t(len(held))
}
