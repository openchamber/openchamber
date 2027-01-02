// This computer as a client of another machine behind the relay. All requests
// and sockets to one machine share one encrypted channel, opened on demand.
package main

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	tunnelHelloEvery = time.Second
	tunnelHelloWait  = 30 * time.Second
	tunnelSilence    = 35 * time.Second
	tunnelPongWait   = 15 * time.Second
	tunnelIdle       = 5 * time.Minute
	tunnelHold       = time.Minute
	tunnelRetryMin   = time.Second
	tunnelRetryMax   = 30 * time.Second
	tunnelAckBytes   = 16 << 10
	tunnelAckAlive   = 40 * time.Second
	tunnelUnreadMax  = 16 << 20
	tunnelPiece      = 32 << 10
	socketOpenWait   = 15 * time.Second
)

var tunnelCloses = map[int]string{
	4002: "relay connection replaced by another client",
	4010: "relay authentication failed",
	4029: "relay connection limit reached",
}

type machineTunnel struct {
	address *url.URL
	dialURL string
	host    *ecdh.PublicKey
	policy  string
	server  string

	mu       sync.Mutex
	woken    bool
	link     *tunnelLink
	opening  chan struct{}
	failure  error
	code     int
	failures int
	failedAt time.Time
}

// A computer of the account may sleep: it holds its side of the relay only
// while somebody needs it. The account module asks the service to call it.
var callMachine = func(string) {}

var tunnels = struct {
	sync.Mutex
	open map[string]*machineTunnel
}{open: make(map[string]*machineTunnel)}

func tunnelKey(route bridgeRoute) string {
	key, _ := json.Marshal([]string{route.RelayURL, route.ServerID, route.HostEncPubJwk["x"], route.HostEncPubJwk["y"]})
	return string(key)
}

func newMachineTunnel(route bridgeRoute, policy, version string) (*machineTunnel, error) {
	u, err := controlURL(route.RelayURL)
	if err != nil {
		return nil, err
	}
	peer, err := ecdh.P256().NewPublicKey(projectPoint(route.HostEncPubJwk))
	if err != nil {
		return nil, err
	}
	tunnels.Lock()
	defer tunnels.Unlock()
	if known := tunnels.open[tunnelKey(route)]; known != nil && known.policy == policy {
		return known, nil
	}
	dial := *u
	dial.Scheme = strings.Replace(dial.Scheme, "ws", "http", 1)
	q := dial.Query()
	platform := runtime.GOOS
	if platform == "windows" {
		platform = "win32"
	}
	for name, value := range map[string]string{"v": "1", "role": "client", "serverId": route.ServerID,
		"appId": "openchamber", "appVersion": version, "platform": platform} {
		q.Set(name, value)
	}
	dial.RawQuery = q.Encode()
	t := &machineTunnel{address: u, dialURL: dial.String(), host: peer, policy: policy, server: route.ServerID}
	tunnels.open[tunnelKey(route)] = t
	return t, nil
}

// wake lets a refused relay be asked at once. Without it the machine is gone
// and everything open to it ends.
func tunnelRetire(route bridgeRoute, wake bool) {
	tunnels.Lock()
	t := tunnels.open[tunnelKey(route)]
	tunnels.Unlock()
	if t == nil {
		return
	}
	t.mu.Lock()
	link := t.link
	if wake {
		t.code, t.failures = 0, 0
	} else {
		t.woken = false
	}
	t.mu.Unlock()
	if link != nil && !wake {
		link.end(errors.New("relay tunnel closed"), 0)
	}
}

func tunnelLost(err error, code int) error {
	if code == 4029 {
		return machineFailed("node_unreachable", "The relay refused more connections to this machine for now")
	}
	return machineFailed("node_unreachable", "The machine could not be reached through the relay: "+err.Error())
}

func (t *machineTunnel) channel(ctx context.Context) (*tunnelLink, error) {
	for {
		if !controlAllowed(t.policy) {
			return nil, machineFailed("relay_not_allowed", "The administrator allows the relay only on the organization's own relay")
		}
		t.mu.Lock()
		if t.link != nil {
			link := t.link
			t.mu.Unlock()
			return link, nil
		}
		if t.code != 0 && time.Since(t.failedAt) < tunnelHold {
			defer t.mu.Unlock()
			return nil, tunnelLost(t.failure, t.code)
		}
		wait := time.Duration(0)
		if t.failures > 0 {
			wait = time.Until(t.failedAt.Add(min(tunnelRetryMax, tunnelRetryMin<<min(t.failures-1, 10))))
		}
		opening := t.opening
		if opening == nil {
			opening = make(chan struct{})
			t.opening = opening
			go t.attempt(opening, wait)
		}
		t.mu.Unlock()
		select {
		case <-opening:
			t.mu.Lock()
			link, failure, code := t.link, t.failure, t.code
			t.mu.Unlock()
			if link == nil {
				return nil, tunnelLost(failure, code)
			}
		case <-ctx.Done():
			return nil, machineFailed("node_unreachable", "The machine did not answer in time through the relay")
		}
	}
}

func (t *machineTunnel) attempt(done chan struct{}, wait time.Duration) {
	if wait > 0 {
		time.Sleep(wait)
	}
	t.mu.Lock()
	// A way nobody used for a while is a new one. One that only broke is not.
	asleep := !t.woken || !t.failedAt.IsZero() && time.Since(t.failedAt) > tunnelIdle
	t.woken = true
	t.mu.Unlock()
	if asleep {
		callMachine(t.server)
	}
	link, code, err := t.open()
	t.mu.Lock()
	t.link, t.code, t.failure, t.opening = link, code, err, nil
	if err == nil {
		t.failures = 0
	} else {
		t.failures++
		t.failedAt = parityNow()
	}
	t.mu.Unlock()
	close(done)
	if err == nil {
		go link.read()
		go link.keep()
	}
}

func (t *machineTunnel) open() (*tunnelLink, int, error) {
	ctx, cancel := context.WithTimeout(context.Background(), tunnelHelloWait)
	defer cancel()
	u, err := url.Parse(t.dialURL)
	if err != nil {
		return nil, 0, err
	}
	dialer := relayControl{policy: t.policy}
	socket := dialer.dial(ctx, u, false)
	if socket == nil {
		return nil, 0, errors.New("relay socket closed (code 1006)")
	}
	stop := context.AfterFunc(ctx, func() { socket.Close() })
	defer stop()
	fail := func(code int, err error) (*tunnelLink, int, error) {
		socket.Close()
		if ctx.Err() != nil {
			err = errors.New("relay handshake timeout")
		}
		return nil, code, err
	}
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return fail(0, err)
	}
	secret, err := key.ECDH(t.host)
	if err != nil {
		return fail(0, err)
	}
	nonce := make([]byte, 16)
	rand.Read(nonce)
	ch, err := relayChannel(secret, nonce)
	if err != nil {
		return fail(0, err)
	}
	ch.in, ch.out = ch.out, ch.in
	point := key.PublicKey().Bytes()
	hello, _ := json.Marshal(map[string]any{"v": 1, "t": "hello", "nonce": url64.EncodeToString(nonce), "batch": true, "flowControl": true,
		"clientPubJwk": map[string]string{"crv": "P-256", "kty": "EC", "x": url64.EncodeToString(point[1:33]), "y": url64.EncodeToString(point[33:])}})
	var greeting sync.Mutex
	greet := func() bool {
		greeting.Lock()
		defer greeting.Unlock()
		return writeControlFrame(socket, 1, hello)
	}
	if !greet() {
		return fail(0, errors.New("relay socket closed (code 1006)"))
	}
	// The machine may reach the relay after this hello, so repeat it.
	ready := make(chan struct{})
	repeated := make(chan struct{})
	go func() {
		defer close(repeated)
		tick := time.NewTicker(tunnelHelloEvery)
		defer tick.Stop()
		for {
			select {
			case <-ready:
				return
			case <-tick.C:
				greet()
			}
		}
	}()
	defer func() { <-repeated }()
	defer close(ready)
	reader := newRelayReader(socket)
	for {
		frame, err := reader.next()
		if err != nil {
			return fail(0, errors.New("relay socket closed (code 1006)"))
		}
		switch frame.op {
		case 1:
			if code, ok := retiredCode(frame.body); ok {
				return fail(closeCode(code))
			}
			var answer struct {
				V                  int
				T                  string
				Batch, FlowControl any
			}
			if json.Unmarshal(frame.body, &answer) != nil || answer.V != 1 || answer.T != "ready" {
				continue
			}
			if !stop() {
				return fail(0, ctx.Err())
			}
			return &tunnelLink{tunnel: t, socket: socket, reader: reader, ch: ch, batch: answer.Batch == true, flow: answer.FlowControl == true,
				streams: make(map[uint32]*machineStream), done: make(chan struct{}), wake: make(chan struct{}, 1), heard: parityNow(), sent: parityNow()}, 0, nil
		case 8:
			return fail(closeCode(frameCode(frame.body)))
		case 9:
			greeting.Lock()
			writeControlFrame(socket, 10, frame.body)
			greeting.Unlock()
		case 2:
			return fail(0, errors.New("encrypted frame before handshake completed"))
		}
	}
}

func frameCode(body []byte) int {
	if len(body) < 2 {
		return 1005
	}
	return int(binary.BigEndian.Uint16(body))
}

func retiredCode(raw []byte) (int, bool) {
	var message struct {
		Type string
		Code *int
	}
	if json.Unmarshal(raw, &message) != nil || message.Type != "relay-retire" || message.Code == nil {
		return 0, false
	}
	return *message.Code, true
}

// A refusal of the relay itself is not retried for a minute.
func closeCode(code int) (int, error) {
	if text := tunnelCloses[code]; text != "" {
		return code, errors.New(text)
	}
	return 0, errors.New("relay socket closed (code " + strconv.Itoa(code) + ")")
}

type tunnelLink struct {
	tunnel *machineTunnel
	socket io.ReadWriteCloser
	reader *relayReader
	batch  bool
	flow   bool
	done   chan struct{}
	wake   chan struct{}

	// Serializes the counter of the cipher with the order on the wire.
	writing sync.Mutex
	ch      *eventChannel
	sent    time.Time

	mu       sync.Mutex
	streams  map[uint32]*machineStream
	last     uint32
	ended    bool
	received uint64
	acked    uint64
	heard    time.Time
	free     time.Time
	pongs    []uint32
	wsPong   []byte
	pong     bool
}

func (l *tunnelLink) send(kind byte, stream uint32, payload []byte) bool {
	frame := relayFrameBytes(kind, stream, payload)
	if l.batch {
		frame = append([]byte{0}, frame...)
	}
	l.writing.Lock()
	defer l.writing.Unlock()
	select {
	case <-l.done:
		return false
	default:
	}
	l.sent = parityNow()
	if !writeControlFrame(l.socket, 2, l.ch.seal(frame)) {
		l.end(errors.New("relay encrypt/send failed"), 0)
		return false
	}
	return true
}

func (l *tunnelLink) end(err error, code int) {
	l.mu.Lock()
	if l.ended {
		l.mu.Unlock()
		return
	}
	l.ended = true
	streams := l.streams
	l.streams = nil
	l.mu.Unlock()
	t := l.tunnel
	t.mu.Lock()
	if t.link == l {
		t.link, t.failure, t.code, t.failedAt = nil, err, code, parityNow()
		if code != 0 {
			t.failures = 1
		}
	}
	t.mu.Unlock()
	close(l.done)
	l.socket.Close()
	for _, s := range streams {
		s.finish(errors.New("relay tunnel reset: " + err.Error()))
	}
}

func (l *tunnelLink) read() {
	for {
		message, err := l.reader.next()
		if err != nil {
			l.end(errors.New("relay socket closed (code 1006)"), 0)
			return
		}
		switch message.op {
		case 1:
			if code, ok := retiredCode(message.body); ok {
				code, err := closeCode(code)
				l.end(err, code)
				return
			}
			var answer struct{ T string }
			if json.Unmarshal(message.body, &answer) != nil || answer.T != "ready" {
				l.end(errors.New("plaintext frame on established channel"), 0)
				return
			}
		case 2:
			plain, err := l.ch.open(message.body)
			if err != nil || len(plain) == 0 {
				l.end(errors.New("frame decryption failed"), 0)
				return
			}
			frames := [][]byte{plain}
			if l.batch {
				if frames, err = relayUnbatch(plain); err != nil {
					l.end(err, 0)
					return
				}
			}
			for _, frame := range frames {
				if err := l.handle(frame); err != nil {
					l.end(err, 0)
					return
				}
			}
			l.nudge()
		case 8:
			code, err := closeCode(frameCode(message.body))
			l.end(err, code)
			return
		case 9:
			l.mu.Lock()
			l.wsPong, l.pong = message.body, true
			l.mu.Unlock()
			l.nudge()
		}
	}
}

func (l *tunnelLink) nudge() {
	select {
	case l.wake <- struct{}{}:
	default:
	}
}

func (l *tunnelLink) handle(frame []byte) error {
	if len(frame) < 5 {
		return errRelayFrame
	}
	kind, more := frame[0]&^eventMore, frame[0]&eventMore != 0
	stream, payload := binary.BigEndian.Uint32(frame[1:5]), frame[5:]
	message := kind == eventWSText || kind == eventWSBinary
	if kind < eventRequest || kind > eventChunks || kind == eventAck || more && !message {
		return errRelayFrame
	}
	l.mu.Lock()
	l.heard = parityNow()
	if l.flow && stream != 0 {
		l.received += uint64(len(frame))
	}
	s := l.streams[stream]
	if kind == eventPing && len(l.pongs) < relayPongMax {
		l.pongs = append(l.pongs, stream)
	}
	l.mu.Unlock()
	if s == nil || kind == eventPing || kind == eventPong {
		return nil
	}
	if message {
		s.part = append(s.part, payload...)
		if len(s.part) > relayAssembleMax {
			return errRelayFrame
		}
		if more {
			return nil
		}
		payload, s.part = s.part, nil
	}
	s.handle(kind, payload)
	return nil
}

// Answers what the reader met. The reader itself never waits for a write, or
// two full directions could hold each other.
func (l *tunnelLink) keep() {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	var asked time.Time
	for {
		select {
		case <-l.done:
			return
		case <-l.wake:
		case <-tick.C:
		}
		quiet := time.Since(l.lastSent())
		l.mu.Lock()
		pongs, body, pong := l.pongs, l.wsPong, l.pong
		l.pongs, l.wsPong, l.pong = nil, nil, false
		received, heard, free := l.received, l.heard, l.free
		due := received != l.acked && (received-l.acked >= tunnelAckBytes || quiet >= tunnelAckAlive)
		if due {
			l.acked = received
		}
		busy := len(l.streams) > 0
		if busy || free.IsZero() {
			l.free = parityNow()
		}
		l.mu.Unlock()
		if pong {
			l.writing.Lock()
			writeControlFrame(l.socket, 10, body)
			l.writing.Unlock()
		}
		for _, stream := range pongs {
			l.send(eventPong, stream, nil)
		}
		if due {
			l.send(eventAck, 0, binary.BigEndian.AppendUint64(nil, received))
		}
		switch {
		case !busy && !free.IsZero() && time.Since(free) > tunnelIdle:
			l.tunnel.mu.Lock()
			l.tunnel.woken = false
			l.tunnel.mu.Unlock()
			l.end(errors.New("relay tunnel closed"), 0)
		case heard.After(asked):
			asked = time.Time{}
			if time.Since(heard) >= tunnelSilence {
				asked = parityNow()
				l.send(eventPing, 0, nil)
			}
		case time.Since(asked) > tunnelPongWait:
			l.end(errors.New("relay keepalive timeout"), 0)
		}
	}
}

func (l *tunnelLink) lastSent() time.Time {
	l.writing.Lock()
	defer l.writing.Unlock()
	return l.sent
}

func (l *tunnelLink) stream(socket bool) *machineStream {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.ended {
		return nil
	}
	l.last++
	s := &machineStream{link: l, id: l.last, head: make(chan tunnelHead, 1), socket: socket}
	s.more = sync.NewCond(&s.mu)
	l.streams[s.id] = s
	return s
}

func (l *tunnelLink) drop(id uint32) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.streams, id)
	l.free = parityNow()
}

type tunnelHead struct {
	status   int
	headers  map[string]string
	protocol string
	err      error
}

// What came back for one request or socket and was not read yet.
type machineStream struct {
	link   *tunnelLink
	id     uint32
	head   chan tunnelHead
	socket bool
	part   []byte

	mu     sync.Mutex
	more   *sync.Cond
	chunks [][]byte
	unread int
	headed bool
	ended  bool
	err    error
}

func (s *machineStream) answer(head tunnelHead) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.headed {
		return false
	}
	s.headed = true
	s.head <- head
	return true
}

// A nil reason is the regular end of the body.
func (s *machineStream) finish(err error) {
	failure := err
	if failure == nil {
		failure = errors.New("tunnel stream ended before response head")
	}
	s.answer(tunnelHead{err: failure})
	s.mu.Lock()
	if !s.ended {
		s.ended, s.err = true, err
	}
	s.mu.Unlock()
	s.more.Broadcast()
}

func (s *machineStream) abort(reason string) {
	payload, _ := json.Marshal(map[string]string{"reason": reason})
	s.link.send(eventAbort, s.id, payload)
}

func (s *machineStream) push(data []byte) {
	s.mu.Lock()
	over := false
	if !s.ended {
		s.chunks = append(s.chunks, data)
		s.unread += len(data)
		if over = s.unread > tunnelUnreadMax; over {
			s.ended, s.err = true, errors.New("relay response body left more than "+strconv.Itoa(tunnelUnreadMax)+" bytes unread")
		}
	}
	s.mu.Unlock()
	s.more.Broadcast()
	if over {
		s.link.drop(s.id)
		go s.abort("response body overflow")
	}
}

func tunnelReason(payload []byte, fallback string) string {
	var said struct{ Reason *string }
	if json.Unmarshal(payload, &said) != nil || said.Reason == nil {
		return fallback
	}
	return *said.Reason
}

func (s *machineStream) handle(kind byte, payload []byte) {
	switch kind {
	case eventResponse:
		var head struct {
			Status  int
			Headers map[string]string
		}
		if s.socket {
			return
		}
		if json.Unmarshal(payload, &head) != nil || head.Status < 200 || head.Status > 599 || head.Headers == nil {
			s.link.drop(s.id)
			s.finish(errors.New("malformed response head"))
			go s.abort("malformed response head")
			return
		}
		s.answer(tunnelHead{status: head.Status, headers: head.Headers})
	case eventBody:
		if !s.socket {
			s.push(payload)
		}
	case eventEnd:
		s.link.drop(s.id)
		s.finish(nil)
	case eventAbort:
		s.link.drop(s.id)
		s.finish(errors.New(tunnelReason(payload, "stream aborted by host")))
	case eventWSOpened:
		var opened struct{ Protocol string }
		json.Unmarshal(payload, &opened)
		s.answer(tunnelHead{protocol: opened.Protocol})
	case eventWSText:
		s.push(serverFrame(1, payload))
	case eventWSBinary:
		s.push(serverFrame(2, payload))
	case eventWSClose:
		closing := struct {
			Code   int
			Reason string
		}{1000, ""}
		json.Unmarshal(payload, &closing)
		s.push(serverFrame(8, closeBody(closing.Code, closing.Reason)))
		s.link.drop(s.id)
		s.finish(nil)
	}
}

func closeBody(code int, reason string) []byte {
	if code == 1005 || code == 1006 || code == 1015 || code < 1000 || code > 4999 {
		return nil
	}
	body := append(binary.BigEndian.AppendUint16(nil, uint16(code)), reason...)
	return body[:min(len(body), 125)]
}

// A server's frames carry no mask.
func serverFrame(op byte, data []byte) []byte {
	frame := make([]byte, 0, 10+len(data))
	switch n := len(data); {
	case n < 126:
		frame = append(frame, 128|op, byte(n))
	case n < 1<<16:
		frame = binary.BigEndian.AppendUint16(append(frame, 128|op, 126), uint16(n))
	default:
		frame = binary.BigEndian.AppendUint64(append(frame, 128|op, 127), uint64(n))
	}
	return append(frame, data...)
}

func (s *machineStream) Read(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for len(s.chunks) == 0 {
		if s.ended {
			if s.err != nil {
				return 0, s.err
			}
			return 0, io.EOF
		}
		s.more.Wait()
	}
	n := copy(p, s.chunks[0])
	if s.chunks[0] = s.chunks[0][n:]; len(s.chunks[0]) == 0 {
		s.chunks[0] = nil
		s.chunks = s.chunks[1:]
	}
	s.unread -= n
	return n, nil
}

// Close before the end tells the machine to stop working on the answer.
func (s *machineStream) Close() error {
	s.mu.Lock()
	open := !s.ended
	s.ended, s.chunks = true, nil
	if s.err == nil {
		s.err = io.ErrClosedPipe
	}
	s.mu.Unlock()
	s.more.Broadcast()
	s.link.drop(s.id)
	if open {
		s.abort("response body cancelled")
	}
	return nil
}

var tunnelHops = map[string]bool{"host": true, "connection": true, "keep-alive": true, "content-length": true, "transfer-encoding": true, "upgrade": true}

func (t *machineTunnel) RoundTrip(r *http.Request) (*http.Response, error) {
	link, err := t.channel(r.Context())
	if err != nil {
		return nil, err
	}
	if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		return t.socket(r, link)
	}
	s := link.stream(false)
	if s == nil {
		return nil, tunnelLost(errors.New("relay tunnel reset"), 0)
	}
	headers := map[string]string{"x-openchamber-tunnel-accept-encoding": "gzip"}
	for name, values := range r.Header {
		if name = strings.ToLower(name); len(values) > 0 && !tunnelHops[name] {
			headers[name] = strings.Join(values, ", ")
		}
	}
	if r.URL.Path == "/api/event" {
		headers["x-openchamber-deltas"] = "visible"
	}
	hasBody := r.Body != nil && r.Body != http.NoBody && r.ContentLength != 0
	head, _ := json.Marshal(map[string]any{"method": r.Method, "path": r.URL.EscapedPath(), "query": r.URL.RawQuery, "headers": headers, "hasBody": hasBody})
	if len(head) > relayPayloadMax {
		s.Close()
		return nil, errRelayFrame
	}
	if !link.send(eventRequest, s.id, head) {
		return nil, tunnelLost(errors.New("relay encrypt/send failed"), 0)
	}
	go s.upload(r.Body, hasBody)
	select {
	case head := <-s.head:
		if head.err != nil {
			return nil, tunnelLost(head.err, 0)
		}
		return tunnelResponse(r, s, head), nil
	case <-r.Context().Done():
		s.Close()
		return nil, machineFailed("node_unreachable", "The machine did not answer in time through the relay")
	}
}

func (s *machineStream) upload(body io.ReadCloser, hasBody bool) {
	if body != nil {
		defer body.Close()
	}
	if hasBody {
		piece := make([]byte, tunnelPiece)
		sent := false
		for {
			n, err := body.Read(piece)
			s.mu.Lock()
			over := s.ended
			s.mu.Unlock()
			if over {
				return
			}
			if n > 0 {
				sent = true
				if !s.link.send(eventBody, s.id, piece[:n]) {
					return
				}
			}
			if err == io.EOF {
				break
			}
			if err != nil {
				s.link.drop(s.id)
				s.finish(err)
				s.abort("request body failed")
				return
			}
		}
		if !sent {
			s.link.send(eventBody, s.id, nil)
		}
	}
	s.link.send(eventEnd, s.id, nil)
}

type unzipped struct {
	*machineStream
	zip *gzip.Reader
}

// The head of the archive arrives with the first bytes, so open it there.
func (u *unzipped) Read(p []byte) (int, error) {
	if u.zip == nil {
		zip, err := gzip.NewReader(bufio.NewReader(u.machineStream))
		if err != nil {
			return 0, err
		}
		u.zip = zip
	}
	return u.zip.Read(p)
}

func tunnelResponse(r *http.Request, s *machineStream, head tunnelHead) *http.Response {
	res := &http.Response{StatusCode: head.status, Status: strconv.Itoa(head.status) + " " + http.StatusText(head.status), Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1,
		Header: make(http.Header), ContentLength: -1, Request: r, Body: s}
	zipped := false
	for name, value := range head.headers {
		lower := strings.ToLower(name)
		if lower == "x-openchamber-tunnel-content-encoding" {
			zipped = value == "gzip"
		} else if !tunnelHops[lower] || lower == "content-length" {
			res.Header.Set(name, value)
		}
	}
	if zipped {
		res.Header.Del("Content-Length")
		res.Body = &unzipped{machineStream: s}
	}
	if size, err := strconv.ParseInt(res.Header.Get("Content-Length"), 10, 64); err == nil && size >= 0 {
		res.ContentLength = size
	}
	if head.status == 204 || head.status == 205 || head.status == 304 {
		s.link.drop(s.id)
		s.finish(nil)
		res.Body, res.ContentLength = http.NoBody, 0
	}
	return res
}

// The machine's host authenticates a socket by a short-lived token in the
// address, as the socket of a browser.
func (t *machineTunnel) socket(r *http.Request, link *tunnelLink) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(r.Context(), socketOpenWait)
	defer cancel()
	query := r.URL.RawQuery
	ask, err := http.NewRequestWithContext(ctx, "POST", "http://machine/auth/url-token", bytes.NewReader([]byte("{}")))
	if err != nil {
		return nil, err
	}
	ask.Header.Set("Content-Type", "application/json")
	ask.Header.Set("Authorization", r.Header.Get("Authorization"))
	if res, err := t.RoundTrip(ask); err != nil {
		return nil, err
	} else {
		var given struct{ Token string }
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 65536))
		res.Body.Close()
		if res.StatusCode >= 200 && res.StatusCode < 300 && json.Unmarshal(raw, &given) == nil && given.Token != "" {
			if query != "" {
				query += "&"
			}
			query += "oc_url_token=" + url.QueryEscape(given.Token)
		}
	}
	s := link.stream(true)
	if s == nil {
		return nil, tunnelLost(errors.New("relay tunnel reset"), 0)
	}
	open := map[string]any{"path": r.URL.EscapedPath(), "query": query}
	if wanted := r.Header.Get("Sec-WebSocket-Protocol"); wanted != "" {
		protocols := strings.Split(wanted, ",")
		for i := range protocols {
			protocols[i] = strings.TrimSpace(protocols[i])
		}
		open["protocols"] = protocols
	}
	head, _ := json.Marshal(open)
	if len(head) > relayPayloadMax || !link.send(eventWSOpen, s.id, head) {
		s.Close()
		return nil, tunnelLost(errors.New("relay encrypt/send failed"), 0)
	}
	var opened tunnelHead
	select {
	case opened = <-s.head:
	case <-ctx.Done():
		opened.err = ctx.Err()
	}
	if opened.err != nil {
		s.Close()
		return nil, machineFailed("node_socket_refused", "The machine refused the socket through the relay (1006)")
	}
	accept := sha1.Sum([]byte(r.Header.Get("Sec-WebSocket-Key") + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	res := &http.Response{StatusCode: 101, Status: "101 Switching Protocols", Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1, Request: r, Header: http.Header{
		"Upgrade": {"websocket"}, "Connection": {"Upgrade"}, "Sec-Websocket-Accept": {base64.StdEncoding.EncodeToString(accept[:])}}}
	if opened.protocol != "" {
		res.Header.Set("Sec-WebSocket-Protocol", opened.protocol)
	}
	reader, writer := io.Pipe()
	res.Body = &tunnelSocket{s, writer}
	go s.carry(reader)
	return res, nil
}

type tunnelSocket struct {
	*machineStream
	in *io.PipeWriter
}

func (t *tunnelSocket) Write(p []byte) (int, error) { return t.in.Write(p) }

func (t *tunnelSocket) Close() error {
	t.in.Close()
	return t.machineStream.Close()
}

// Turns this side's masked frames into tunnel messages.
func (s *machineStream) carry(in *io.PipeReader) {
	defer in.Close()
	r := bufio.NewReader(in)
	var message []byte
	var kind byte
	for {
		var h [8]byte
		if _, err := io.ReadFull(r, h[:2]); err != nil {
			return
		}
		final, op, n := h[0]&128 != 0, h[0]&15, uint64(h[1]&127)
		size := 0
		if n == 126 {
			size = 2
		} else if n == 127 {
			size = 8
		}
		if size > 0 {
			if _, err := io.ReadFull(r, h[:size]); err != nil {
				return
			}
			if n = uint64(binary.BigEndian.Uint16(h[:])); size == 8 {
				n = binary.BigEndian.Uint64(h[:])
			}
		}
		if n > maxSocketMessage || uint64(len(message))+n > maxSocketMessage {
			s.Close()
			return
		}
		var mask [4]byte
		if _, err := io.ReadFull(r, mask[:]); err != nil {
			return
		}
		body := make([]byte, n)
		if _, err := io.ReadFull(r, body); err != nil {
			return
		}
		for i := range body {
			body[i] ^= mask[i&3]
		}
		switch op {
		case 8:
			closing := map[string]any{"code": 1000, "reason": ""}
			if len(body) >= 2 {
				closing = map[string]any{"code": frameCode(body), "reason": string(body[2:])}
			}
			payload, _ := json.Marshal(closing)
			s.link.send(eventWSClose, s.id, payload)
			s.link.drop(s.id)
			s.push(serverFrame(8, body))
			s.finish(nil)
			return
		case 9:
			s.push(serverFrame(10, body))
			continue
		case 10:
			continue
		case 1:
			kind = eventWSText
		case 2:
			kind = eventWSBinary
		}
		message = append(message, body...)
		if !final {
			continue
		}
		for first := true; first || len(message) > 0; first = false {
			n := min(len(message), tunnelPiece)
			flag := kind
			if n < len(message) {
				flag |= eventMore
			}
			if !s.link.send(flag, s.id, message[:n]) {
				return
			}
			message = message[n:]
		}
		message = nil
	}
}
