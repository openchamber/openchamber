// The Relay host is a tunnel to this server's own listener. It knows no
// routes: the listener checks the device key as on a direct connection.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	relayConnectionHeader = "X-Openchamber-Relay-Connection"
	relayProofHeader      = "X-Openchamber-Relay-Proof"
	relayNoAnswer         = "x-openchamber-tunnel-no-answer"

	// A shorter body waits here until it is whole, a longer one goes on live.
	maxHeldBody = 512 << 10
	// What the listener has not read yet, per stream and per channel.
	maxStreamUpload  = 16 << 20
	maxChannelUpload = 32 << 20
	maxTunnelStreams = 256
	maxTunnelReplies = 256

	// The limits of main's fetch.
	localSilence = 5 * time.Minute
)

// How long a held body may take to arrive, and how long a full channel waits
// for the listener to read on. A variable for the tests alone.
var bodyDelivery = 15 * time.Second

// The one destination of a tunnel.
type relayLocal struct {
	address, proof string
	transport      *http.Transport
}

func newRelayLocal(port, proof string) (*relayLocal, error) {
	n, err := strconv.ParseUint(port, 10, 16)
	if err != nil || n == 0 || len(proof) < 32 || strings.ContainsFunc(proof, func(r rune) bool { return r <= ' ' || r > '~' }) {
		return nil, badPush
	}
	address := net.JoinHostPort("127.0.0.1", strconv.FormatUint(n, 10))
	return &relayLocal{address, proof, &http.Transport{
		// Whatever a request names, only the listener is dialled.
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return new(net.Dialer).DialContext(ctx, "tcp", address)
		},
		// A reused connection could close under a write that must not repeat.
		DisableKeepAlives: true, DisableCompression: true,
		ResponseHeaderTimeout: localSilence, MaxResponseHeaderBytes: 256 << 10,
	}}, nil
}

// The target is written as given, so what was checked is what is asked for.
func (l *relayLocal) request(ctx context.Context, method, path, query, connection string, body io.Reader) (*http.Request, error) {
	req, err := http.NewRequestWithContext(ctx, method, "http://"+l.address, body)
	if err != nil {
		return nil, err
	}
	req.URL = &url.URL{Scheme: "http", Host: l.address, Opaque: path, RawQuery: query}
	req.Header.Set("Accept-Encoding", "identity")
	req.Header.Set(relayConnectionHeader, connection)
	req.Header.Set(relayProofHeader, l.proof)
	req.Header["User-Agent"] = nil
	return req, nil
}

// Names that speak for the connection, for a proxy or for this host. The
// listener believes some of them because it is asked from loopback.
func relayStripped(name string) bool {
	switch name {
	case "connection", "keep-alive", "transfer-encoding", "te", "trailer", "upgrade", "host", "content-length",
		"accept-encoding", "expect", "origin", "forwarded", "x-real-ip", "cf-connecting-ip", "true-client-ip":
		return true
	}
	for _, prefix := range []string{"proxy-", "sec-", "x-forwarded-", "x-openchamber-relay-", "x-openchamber-tunnel-", "x-openchamber-embedded-"} {
		if strings.HasPrefix(name, prefix) {
			return true
		}
	}
	return false
}

func copyRelayHeaders(to http.Header, from map[string]string) {
	for name, value := range from {
		if !relayStripped(strings.ToLower(name)) && !strings.ContainsAny(name+value, "\r\n") {
			to.Set(name, value)
		}
	}
}

// Resolves a path as a URL parser does, then checks the result. Only that
// result is dialled.
func relayPath(raw string) (string, bool) {
	if !strings.HasPrefix(raw, "/") || strings.ContainsAny(raw, "\t\r\n") {
		return "", false
	}
	if i := strings.IndexAny(raw, "?#"); i >= 0 {
		raw = raw[:i]
	}
	parts := strings.Split(strings.ReplaceAll(raw, `\`, "/"), "/")[1:]
	var kept []string
	for i, part := range parts {
		switch strings.ReplaceAll(strings.ToLower(part), "%2e", ".") {
		case "..":
			kept = kept[:max(0, len(kept)-1)]
		case ".":
		default:
			kept = append(kept, part)
			continue
		}
		if i == len(parts)-1 {
			kept = append(kept, "")
		}
	}
	path := relayEscape("/"+strings.Join(kept, "/"), "\"#<>?^`{}")
	if path == "/health" || path == "/api" || path == "/auth" || strings.HasPrefix(path, "/api/") || strings.HasPrefix(path, "/auth/") {
		return path, true
	}
	return "", false
}

func relayQuery(raw string) (string, bool) {
	if strings.ContainsAny(raw, "\t\r\n") {
		return "", false
	}
	raw, _, _ = strings.Cut(raw, "#")
	return relayEscape(raw, "\"'<>"), true
}

func relayEscape(text, special string) string {
	var out strings.Builder
	for i := range len(text) {
		if b := text[i]; b <= ' ' || b > '~' || strings.IndexByte(special, b) >= 0 {
			const hex = "0123456789ABCDEF"
			out.WriteByte('%')
			out.WriteByte(hex[b>>4])
			out.WriteByte(hex[b&15])
		} else {
			out.WriteByte(b)
		}
	}
	return out.String()
}

var relaySocketPath = regexp.MustCompile(`^/api/(?:(?:global/)?event/ws|terminal/ws|dictation/ws|dev-tunnel|guests/[a-z][a-z0-9-]*/surface/ws|spaces/[0-9a-f]{12}/(?:terminal/ws|dev-tunnel|(?:global/)?event/ws))$`)

type hostTunnel struct {
	ctx        context.Context
	stop       context.CancelFunc
	ch         *hostChannel
	c          *relayControl
	connection string
	active     sync.WaitGroup

	sync.Mutex
	streams map[uint32]*tunnelStream
	closed  bool
	replies int
	// Bytes on their way to the listener, and of socket messages from it.
	uploads  *uploadBudget
	received int
}

type tunnelStream struct {
	id     uint32
	ctx    context.Context
	stop   context.CancelFunc
	queue  *uploadQueue
	silent bool

	// An HTTP request. The body is held until started.
	head     hostHead
	path     string
	query    string
	frames   int
	started  bool
	deadline *time.Timer

	// A socket. The client's close ends sending before the socket itself.
	socket, opened bool
	sending        context.Context
	mute           context.CancelFunc
}

func newHostTunnel(ctx context.Context, stop context.CancelFunc, ch *hostChannel, c *relayControl, connection string) *hostTunnel {
	return &hostTunnel{ctx: ctx, stop: stop, ch: ch, c: c, connection: connection,
		streams: make(map[uint32]*tunnelStream), uploads: &uploadBudget{room: make(chan struct{}, 1)}}
}

// The loop never waits for the client's credit: its acknowledgements arrive
// here too. Whatever sends runs beside it.
func (t *hostTunnel) run() {
	defer t.close()
	for t.ctx.Err() == nil {
		kind, id, payload, err := t.ch.Receive(t.ctx)
		if err != nil {
			return
		}
		switch kind {
		case eventRequest:
			t.openRequest(id, payload)
		case eventBody:
			t.body(id, payload)
		case eventEnd:
			t.endBody(id)
		case eventAbort:
			t.drop(id)
		case eventWSOpen:
			t.openSocket(id, payload)
		case eventWSText, eventWSBinary:
			if s := t.find(id); s != nil && s.socket && t.isOpen(s) {
				op := byte(1)
				if kind == eventWSBinary {
					op = 2
				}
				t.push(s, relayItem{op, payload})
			}
		case eventWSClose:
			t.closeSocket(id, payload)
		}
	}
}

func (t *hostTunnel) close() {
	t.stop()
	t.Lock()
	streams := t.streams
	t.streams, t.closed = nil, true
	t.Unlock()
	for _, s := range streams {
		t.end(s)
	}
	t.active.Wait()
}

func (t *hostTunnel) find(id uint32) *tunnelStream {
	t.Lock()
	defer t.Unlock()
	return t.streams[id]
}

func (t *hostTunnel) isOpen(s *tunnelStream) bool {
	t.Lock()
	defer t.Unlock()
	return s.opened
}

// Whoever removes a stream decides what the client hears about it.
func (t *hostTunnel) take(s *tunnelStream) bool {
	t.Lock()
	defer t.Unlock()
	if t.streams[s.id] != s {
		return false
	}
	delete(t.streams, s.id)
	return true
}

func (t *hostTunnel) add(id uint32) *tunnelStream {
	if s := t.find(id); s != nil {
		t.drop(id)
		t.abort(id, "duplicate stream id")
		return nil
	}
	t.Lock()
	defer t.Unlock()
	if len(t.streams) >= maxTunnelStreams {
		t.replyLocked(func() { t.sendAbort(id, "too many relay streams") })
		return nil
	}
	ctx, stop := context.WithCancel(t.ctx)
	s := &tunnelStream{id: id, ctx: ctx, stop: stop}
	s.queue = &uploadQueue{budget: t.uploads, more: make(chan struct{}, 1)}
	t.streams[id] = s
	return s
}

func (t *hostTunnel) drop(id uint32) {
	if s := t.find(id); s != nil && t.take(s) {
		t.end(s)
		t.ch.Cancel(id)
	}
}

func (t *hostTunnel) end(s *tunnelStream) {
	t.Lock()
	if s.deadline != nil {
		s.deadline.Stop()
	}
	t.Unlock()
	s.stop()
	s.queue.discard()
}

func (t *hostTunnel) finish(s *tunnelStream, kind byte, payload []byte) {
	if t.take(s) && !s.silent {
		t.ch.Send(t.ctx, kind, s.id, payload)
	}
	t.end(s)
}

func (t *hostTunnel) sendAbort(id uint32, reason string) {
	t.ch.Send(t.ctx, eventAbort, id, relayReason(reason))
}

func relayReason(reason string) []byte {
	out, _ := json.Marshal(map[string]string{"reason": reason})
	return out
}

func (t *hostTunnel) abort(id uint32, reason string) {
	t.Lock()
	defer t.Unlock()
	t.replyLocked(func() { t.sendAbort(id, reason) })
}

func (t *hostTunnel) replyLocked(send func()) {
	if t.closed {
		return
	}
	if t.replies++; t.replies > maxTunnelReplies {
		t.stop()
		return
	}
	t.active.Go(func() {
		send()
		t.Lock()
		t.replies--
		t.Unlock()
	})
}

func (t *hostTunnel) push(s *tunnelStream, item relayItem) {
	if !s.queue.push(s.ctx, item, maxStreamUpload) && t.take(s) {
		t.end(s)
		t.ch.Cancel(s.id)
		t.abort(s.id, "the server stopped reading this stream")
	}
}

func (t *hostTunnel) openRequest(id uint32, payload []byte) {
	head, err := t.ch.RequestHead(payload)
	if err != nil {
		if t.find(id) != nil {
			t.drop(id)
		}
		t.abort(id, "malformed request")
		return
	}
	s := t.add(id)
	if s == nil {
		return
	}
	head.Method = strings.ToUpper(head.Method)
	for name := range head.Headers {
		s.silent = s.silent || name == relayNoAnswer
	}
	s.head = head
	path, ok := relayPath(head.Path)
	query, fine := relayQuery(head.Query)
	if !ok || !fine {
		t.take(s)
		t.end(s)
		if !s.silent {
			t.Lock()
			t.replyLocked(func() { t.refuse(s) })
			t.Unlock()
		}
		return
	}
	s.path, s.query = path, query
	if head.Method == "GET" || head.Method == "HEAD" {
		s.started = true
		t.active.Go(func() { t.forward(s, nil, 0) })
		return
	}
	t.Lock()
	defer t.Unlock()
	s.deadline = time.AfterFunc(bodyDelivery, func() {
		t.Lock()
		late := !s.started && t.ctx.Err() == nil
		t.Unlock()
		if late && t.take(s) {
			t.end(s)
			if !s.silent {
				t.abort(s.id, "tunnel request body was not delivered in time")
			}
		}
	})
}

func (t *hostTunnel) refuse(s *tunnelStream) {
	const why = "Path is not allowed through the relay"
	body, _ := json.Marshal(map[string]string{"error": why, "reason": why, "source": "relay-tunnel-host"})
	res := &http.Response{StatusCode: 403, Header: http.Header{"Content-Type": {"application/json"}},
		ContentLength: int64(len(body)), Body: io.NopCloser(bytes.NewReader(body))}
	if t.ch.Respond(t.ctx, s.id, s.head, res) == nil {
		t.ch.Send(t.ctx, eventEnd, s.id, nil)
	}
}

// False once the deadline or an abort has ended the stream.
func (t *hostTunnel) start(s *tunnelStream) bool {
	t.Lock()
	defer t.Unlock()
	if s.started || t.streams[s.id] != s {
		return false
	}
	s.started = true
	s.deadline.Stop()
	return true
}

func (t *hostTunnel) body(id uint32, payload []byte) {
	s := t.find(id)
	if s == nil || s.socket || s.deadline == nil || s.queue.ended() {
		return
	}
	s.frames++
	t.push(s, relayItem{data: payload})
	if !s.started && s.queue.size() > maxHeldBody && t.start(s) {
		t.active.Go(func() { t.forward(s, &relayBody{ctx: s.ctx, q: s.queue}, -1) })
	}
}

func (t *hostTunnel) endBody(id uint32) {
	s := t.find(id)
	if s == nil || s.socket || s.deadline == nil || s.queue.ended() {
		return
	}
	s.queue.finish()
	if s.started || !t.start(s) {
		return
	}
	if s.head.HasBody && s.frames == 0 {
		if t.take(s) {
			t.end(s)
			if !s.silent {
				t.abort(id, "tunnel request body frames were lost")
			}
		}
		return
	}
	size := int64(s.queue.size())
	t.active.Go(func() { t.forward(s, &relayBody{ctx: s.ctx, q: s.queue}, size) })
}

func (t *hostTunnel) forward(s *tunnelStream, body io.Reader, size int64) {
	kind, payload := byte(eventAbort), relayReason("loopback request failed")
	defer func() { t.finish(s, kind, payload) }()
	if !controlAllowed(t.c.policy) {
		return
	}
	if size == 0 {
		body = http.NoBody
	}
	req, err := t.c.local.request(s.ctx, s.head.Method, s.path, s.query, t.connection, body)
	if err != nil {
		return
	}
	req.ContentLength = size
	copyRelayHeaders(req.Header, s.head.Headers)
	// One hop, never a redirect.
	res, err := t.c.local.transport.RoundTrip(req)
	if err != nil {
		return
	}
	defer res.Body.Close()
	silence := time.AfterFunc(localSilence, s.stop)
	silence.Stop()
	defer silence.Stop()
	res.Body = &quietBody{res.Body, silence}
	if s.silent {
		_, err = io.Copy(io.Discard, res.Body)
	} else {
		err = t.ch.Respond(s.ctx, s.id, s.head, res)
	}
	if err != nil {
		payload = relayReason("loopback response failed")
		return
	}
	kind, payload = eventEnd, nil
}

// Counts only the listener's silence, not a client that reads slowly.
type quietBody struct {
	io.ReadCloser
	silence *time.Timer
}

func (q *quietBody) Read(p []byte) (int, error) {
	q.silence.Reset(localSilence)
	defer q.silence.Stop()
	return q.ReadCloser.Read(p)
}

type relayItem struct {
	op   byte
	data []byte
}

// What one channel holds for the listener. Only the channel loop waits on it.
type uploadBudget struct {
	sync.Mutex
	used int
	room chan struct{}
}

func (b *uploadBudget) take(n int) bool {
	b.Lock()
	defer b.Unlock()
	if b.used > 0 && b.used+n > maxChannelUpload {
		return false
	}
	b.used += n
	return true
}

func (b *uploadBudget) free(n int) {
	b.Lock()
	b.used -= n
	b.Unlock()
	relayWake(b.room)
}

// From the channel loop to one local request or socket.
type uploadQueue struct {
	budget *uploadBudget

	sync.Mutex
	items      []relayItem
	bytes      int
	done, gone bool
	more       chan struct{}
}

var errRelayGone = errors.New("relay stream ended")

func relayWake(c chan struct{}) {
	select {
	case c <- struct{}{}:
	default:
	}
}

// Waits when this stream or the whole channel holds too much, which slows the
// client down. False when nobody on the channel has read anything meanwhile.
func (q *uploadQueue) push(ctx context.Context, item relayItem, limit int) bool {
	stalled := time.NewTimer(bodyDelivery)
	defer stalled.Stop()
	for {
		q.Lock()
		if q.gone || q.done {
			q.Unlock()
			return true
		}
		if (q.bytes == 0 || q.bytes+len(item.data) <= limit) && q.budget.take(len(item.data)) {
			q.items = append(q.items, item)
			q.bytes += len(item.data)
			q.Unlock()
			relayWake(q.more)
			return true
		}
		q.Unlock()
		select {
		case <-q.budget.room:
			stalled.Reset(bodyDelivery)
		case <-ctx.Done():
			return true
		case <-stalled.C:
			return false
		}
	}
}

func (q *uploadQueue) pop(ctx context.Context) (relayItem, error) {
	for {
		q.Lock()
		switch {
		case q.gone:
			q.Unlock()
			return relayItem{}, errRelayGone
		case len(q.items) > 0:
			item := q.items[0]
			q.items[0] = relayItem{}
			q.items = q.items[1:]
			q.bytes -= len(item.data)
			q.Unlock()
			q.budget.free(len(item.data))
			return item, nil
		case q.done:
			q.Unlock()
			return relayItem{}, io.EOF
		}
		q.Unlock()
		select {
		case <-q.more:
		case <-ctx.Done():
			return relayItem{}, ctx.Err()
		}
	}
}

func (q *uploadQueue) size() int {
	q.Lock()
	defer q.Unlock()
	return q.bytes
}

func (q *uploadQueue) ended() bool {
	q.Lock()
	defer q.Unlock()
	return q.done || q.gone
}

func (q *uploadQueue) finish() {
	q.Lock()
	q.done = true
	q.Unlock()
	relayWake(q.more)
}

func (q *uploadQueue) discard() {
	q.Lock()
	held := q.bytes
	q.gone, q.items, q.bytes = true, nil, 0
	q.Unlock()
	q.budget.free(held)
	relayWake(q.more)
}

// The request body. An abort breaks it, so a cut upload never looks whole.
type relayBody struct {
	ctx  context.Context
	q    *uploadQueue
	rest []byte
}

func (b *relayBody) Read(p []byte) (int, error) {
	for len(b.rest) == 0 {
		item, err := b.q.pop(b.ctx)
		if err != nil {
			return 0, err
		}
		b.rest = item.data
	}
	n := copy(p, b.rest)
	b.rest = b.rest[n:]
	return n, nil
}

// The transport closes it when the listener answered without reading on.
func (b *relayBody) Close() error {
	b.q.discard()
	return nil
}
