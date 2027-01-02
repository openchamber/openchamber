package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json/v2"
	"errors"
	"io"
	"slices"
	"sync"
	"time"
)

// The encrypted channel between the relay socket and the request dispatcher.
// Its rules are in integration/transport/DOCUMENTATION.md.
const (
	eventRequest  = 1
	eventBody     = 2
	eventResponse = 3
	eventEnd      = 4
	eventAbort    = 5
	eventWSOpen   = 6
	eventWSOpened = 7
	eventWSText   = 8
	eventWSBinary = 9
	eventWSClose  = 10
	eventPing     = 11
	eventPong     = 12
	eventAck      = 13
	eventChunks   = 14

	eventMore = 0x80

	relayPlainMax   = 64 << 10
	relayMessageMax = relayPlainMax + 29
	// writeControlFrame carries at most 65535 bytes, 29 of them encryption.
	relaySendMax = 65535 - 29
	// Leaves room for the batch envelope around a single frame.
	relayPayloadMax = relaySendMax - 10
	relayPieceMax   = 8 << 10

	relayWindowMin   = 64 << 10
	relayWindowMax   = 1 << 20
	relayQueueMax    = 4 << 20
	relayQueueFrames = 4096
	relayStreamQueue = 64 << 10
	relayPongMax     = 1024
	relayBatchFrames = 32
	relayBatchBytes  = 24 << 10

	relayAssembleMax     = 16 << 20
	relayAssembleTotal   = 32 << 20
	relayAssembleStreams = 256

	relayHelloWait  = 30 * time.Second
	relayIdleWait   = 90 * time.Second
	relayCloseWait  = time.Second
	relayDelayLimit = 100 * time.Millisecond
	relayNextFrame  = 2 * time.Millisecond
	relayHeartbeat  = 250 * time.Millisecond
	// Clients that batch without delivery credit get main's older pacing.
	relayBatchWindow = 150 * time.Millisecond
)

var (
	errRelayClosed    = errors.New("relay channel closed")
	errRelayCancelled = errors.New("relay stream cancelled")
	errRelayFrame     = errors.New("invalid tunnel frame")
)

// Web relay/e2ee.ts v1. Each direction has its own standard AES-GCM key.
// One reader and one serialized writer own the counters.
type eventChannel struct {
	in, out        cipher.AEAD
	received, sent uint64
	prefix         [4]byte
}

func relayChannel(secret, nonce []byte) (*eventChannel, error) {
	keys, err := hkdf.Key(sha256.New, secret, nonce, "openchamber-relay-v1", 64)
	if err != nil {
		return nil, err
	}
	aead := func(key []byte) (cipher.AEAD, error) {
		block, err := aes.NewCipher(key)
		if err != nil {
			return nil, err
		}
		return cipher.NewGCM(block)
	}
	channel := &eventChannel{}
	if channel.in, err = aead(keys[:32]); err != nil {
		return nil, err
	}
	channel.out, err = aead(keys[32:])
	rand.Read(channel.prefix[:])
	return channel, err
}

// The counter must be the next one. A skipped, repeated or older message
// means the relay dropped, replayed or reordered it.
func (ch *eventChannel) open(data []byte) ([]byte, error) {
	if len(data) < 34 || data[0] != 1 || binary.BigEndian.Uint64(data[5:13]) != ch.received+1 {
		return nil, badPush
	}
	plain, err := ch.in.Open(nil, data[1:13], data[13:], nil)
	if err == nil {
		ch.received++
	}
	return plain, err
}

func (ch *eventChannel) seal(plain []byte) []byte {
	ch.sent++
	out := make([]byte, 0, len(plain)+29)
	out = binary.BigEndian.AppendUint64(append(append(out, 1), ch.prefix[:]...), ch.sent)
	return ch.out.Seal(out, out[1:], plain, nil)
}

func (ch *eventChannel) send(socket io.Writer, kind byte, stream uint32, payload []byte) bool {
	return writeControlFrame(socket, 2, ch.seal(relayFrameBytes(kind, stream, payload)))
}

func relayFrameBytes(kind byte, stream uint32, payload []byte) []byte {
	frame := make([]byte, 0, 5+len(payload))
	return append(binary.BigEndian.AppendUint32(append(frame, kind), stream), payload...)
}

// Reads whole relay messages. Peers built on ws send up to 64 KiB of
// plaintext, which needs the 64-bit length that readControlFrame refuses.
type relayReader struct {
	r    *bufio.Reader
	op   byte
	part []byte
}

func newRelayReader(r io.Reader) *relayReader {
	return &relayReader{r: bufio.NewReader(r)}
}

func (r *relayReader) next() (controlFrame, error) {
	for {
		var h [8]byte
		if _, err := io.ReadFull(r.r, h[:2]); err != nil {
			return controlFrame{}, err
		}
		final, op, n := h[0]&128 != 0, h[0]&15, uint64(h[1])
		control := op >= 8
		if h[0]&0x70 != 0 || n > 127 || op > 10 || op > 2 && op < 8 || control && (!final || n > 125) ||
			(op == 0) != (r.op != 0) && !control {
			return controlFrame{}, errRelayFrame
		}
		if n >= 126 {
			size := 2
			if n == 127 {
				size = 8
			}
			if _, err := io.ReadFull(r.r, h[:size]); err != nil {
				return controlFrame{}, err
			}
			if n = uint64(binary.BigEndian.Uint16(h[:])); size == 8 {
				n = binary.BigEndian.Uint64(h[:])
			}
		}
		if n > relayMessageMax || !control && uint64(len(r.part))+n > relayMessageMax {
			return controlFrame{}, errRelayFrame
		}
		body := make([]byte, n)
		if _, err := io.ReadFull(r.r, body); err != nil {
			return controlFrame{}, err
		}
		switch {
		case control || final && op != 0:
			return controlFrame{op, body}, nil
		case op != 0:
			r.op, r.part = op, body
		default:
			r.part = append(r.part, body...)
		}
		if final {
			frame := controlFrame{r.op, r.part}
			r.op, r.part = 0, nil
			return frame, nil
		}
	}
}

type relayQueue struct {
	stream    uint32
	frames    [][]byte
	bytes     int
	cancelled bool
}

type relayPart struct {
	stream uint32
	kind   byte
}

type relaySent struct {
	end uint64
	at  time.Time
}

// One goroutine calls Receive, any number call Send. Only the writer
// goroutine touches the socket's sending side.
type hostChannel struct {
	ch     *eventChannel
	socket io.ReadWriteCloser
	reader *relayReader
	hello  []byte
	ready  []byte
	idle   *time.Timer
	inbox  [][]byte
	heads  relayHeads
	chunks relayChunks
	slots  chan struct{}
	done   chan struct{}
	wake   chan struct{}

	batch, flow, compact bool

	mu        sync.Mutex
	closed    bool
	closing   []byte
	room      chan struct{}
	order     []*relayQueue
	queues    map[uint32]*relayQueue
	priority  [][]byte
	wsPong    []byte
	pong      bool
	greet     bool
	bytes     int
	frames    int
	flushAt   time.Time
	flushed   time.Time
	lastBody  uint32
	finite    map[uint32]bool
	muted     map[uint32]bool
	parts     map[relayPart][]byte
	partBytes int

	outstanding  []relaySent
	sentBytes    uint64
	acknowledged uint64
	window       uint64
	boundary     uint64
	limited      bool
	bestDelay    time.Duration
}

type relayHello struct {
	V            any    `json:"v"`
	T            any    `json:"t"`
	Nonce        string `json:"nonce"`
	ClientPubJwk struct {
		Kty string `json:"kty"`
		Crv string `json:"crv"`
		X   string `json:"x"`
		Y   string `json:"y"`
	} `json:"clientPubJwk"`
	Batch       any `json:"batch"`
	FlowControl any `json:"flowControl"`
	Compact     any `json:"compact"`
}

func (h *relayHello) key() map[string]string {
	k := h.ClientPubJwk
	return map[string]string{"kty": k.Kty, "crv": k.Crv, "x": k.X, "y": k.Y}
}

func readRelayHello(raw []byte) (relayHello, bool) {
	var hello relayHello
	err := json.Unmarshal(raw, &hello)
	return hello, err == nil && hello.V == float64(1) && hello.T == "hello"
}

// Waits for the client's hello, answers it and starts the writer. The end of
// ctx closes the socket at any point, also under a blocked write.
func newHostChannel(ctx context.Context, socket io.ReadWriteCloser, key *ecdh.PrivateKey) (*hostChannel, error) {
	h := &hostChannel{socket: socket, reader: newRelayReader(socket), window: relayWindowMin, boundary: relayWindowMin,
		done: make(chan struct{}), wake: make(chan struct{}, 1), room: make(chan struct{}), slots: make(chan struct{}, maxDeflated),
		queues: make(map[uint32]*relayQueue), finite: make(map[uint32]bool), muted: make(map[uint32]bool), parts: make(map[relayPart][]byte)}
	go h.write()
	h.idle = time.AfterFunc(relayHelloWait, func() { h.Close(1001, "client idle timeout") })
	stop := context.AfterFunc(ctx, func() { h.Close(1001, "host stopping") })
	go func() {
		<-h.done
		stop()
		h.idle.Stop()
	}()
	for {
		frame, err := h.reader.next()
		if err != nil {
			return nil, h.fail(1011, "relay socket failed")
		}
		switch frame.op {
		case 1:
			if relayRetired(frame.body) {
				return nil, h.fail(1000, "")
			}
			hello, ok := readRelayHello(frame.body)
			if !ok {
				continue
			}
			nonce := projectDecode(hello.Nonce)
			peer, err := ecdh.P256().NewPublicKey(projectPoint(hello.key()))
			if err != nil || len(nonce) != 16 {
				return nil, h.fail(1011, "malformed hello")
			}
			secret, err := key.ECDH(peer)
			if err != nil {
				return nil, h.fail(1011, "key derivation failed")
			}
			ch, err := relayChannel(secret, nonce)
			if err != nil {
				return nil, h.fail(1011, "key derivation failed")
			}
			h.accept(hello, ch)
			return h, nil
		case 8:
			return nil, h.fail(1000, "")
		case 9:
			h.answerPing(frame.body)
		case 10:
		default:
			return nil, h.fail(1011, "binary frame before handshake")
		}
	}
}

// Only a literal true turns a capability on, and only those are repeated.
func (h *hostChannel) accept(hello relayHello, ch *eventChannel) {
	ready := []byte(`{"t":"ready","v":1`)
	offer := func(value any, name string) bool {
		if value != true {
			return false
		}
		ready = append(ready, `,"`+name+`":true`...)
		return true
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.ch = ch
	h.batch = offer(hello.Batch, "batch")
	h.flow = offer(hello.FlowControl, "flowControl")
	h.compact = offer(hello.Compact, "compact")
	h.ready = append(ready, '}')
	h.hello = projectPoint(hello.key())
	h.greet = true
	h.idle.Reset(relayIdleWait)
	h.wakeWriter()
}

func relayRetired(raw []byte) bool {
	var message struct {
		Type any `json:"type"`
		Code any `json:"code"`
	}
	if json.Unmarshal(raw, &message) != nil || message.Type != "relay-retire" {
		return false
	}
	_, ok := message.Code.(float64)
	return ok
}

// Done is closed as soon as the channel stops accepting and sending frames.
func (h *hostChannel) Done() <-chan struct{} { return h.done }

// Close drops everything queued and ends the relay connection.
func (h *hostChannel) Close(code uint16, reason string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	h.closed = true
	h.closing = append(binary.BigEndian.AppendUint16(nil, code), reason...)
	h.order, h.priority, h.outstanding = nil, nil, nil
	clear(h.queues)
	clear(h.parts)
	close(h.done)
	// Frees a write blocked on a peer that stopped reading.
	time.AfterFunc(relayCloseWait, func() { h.socket.Close() })
}

func (h *hostChannel) fail(code uint16, reason string) error {
	h.Close(code, reason)
	return errRelayClosed
}

// Receive returns the next frame for the dispatcher. It handles keepalives,
// acknowledgements and announced chunks itself, so its caller must not wait
// for Send. The end of ctx closes the channel.
func (h *hostChannel) Receive(ctx context.Context) (kind byte, stream uint32, payload []byte, err error) {
	stop := context.AfterFunc(ctx, func() { h.Close(1001, "host stopping") })
	defer stop()
	for {
		for len(h.inbox) > 0 {
			frame := h.inbox[0]
			h.inbox = h.inbox[1:]
			select {
			case <-h.done:
				return 0, 0, nil, errRelayClosed
			default:
			}
			kind, stream, payload, ready, err := h.accepted(frame)
			if err != nil {
				return 0, 0, nil, h.fail(1011, "invalid tunnel frame")
			}
			if ready {
				return kind, stream, payload, nil
			}
		}
		message, err := h.reader.next()
		if err != nil {
			return 0, 0, nil, h.fail(1011, "relay socket failed")
		}
		switch message.op {
		case 1:
			if err := h.greeted(message.body); err != nil {
				return 0, 0, nil, err
			}
		case 2:
			plain, err := h.ch.open(message.body)
			if err != nil {
				return 0, 0, nil, h.fail(1011, "frame decryption failed")
			}
			h.inbox = [][]byte{plain}
			if h.batch {
				if h.inbox, err = relayUnbatch(plain); err != nil {
					return 0, 0, nil, h.fail(1011, "invalid tunnel frame")
				}
			}
		case 8:
			return 0, 0, nil, h.fail(1000, "")
		case 9:
			h.answerPing(message.body)
			continue
		case 10:
			continue
		}
		h.idle.Reset(relayIdleWait)
		select {
		case <-h.done:
			h.idle.Stop()
		default:
		}
	}
}

// Plaintext on a live channel. A client repeats its hello until the answer
// arrives; another key would replace the peer.
func (h *hostChannel) greeted(raw []byte) error {
	if relayRetired(raw) {
		return h.fail(1000, "")
	}
	hello, ok := readRelayHello(raw)
	if !ok {
		return h.fail(1011, "plaintext frame on established channel")
	}
	if point := projectPoint(hello.key()); point == nil || !bytes.Equal(point, h.hello) {
		return h.fail(1008, "rekey mismatch")
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.greet = true
	h.wakeWriter()
	return nil
}

func relayUnbatch(plain []byte) ([][]byte, error) {
	tag, plain := plain[0], plain[1:]
	if tag == 0 {
		return [][]byte{plain}, nil
	}
	if tag != 1 || len(plain) == 0 {
		return nil, errRelayFrame
	}
	var frames [][]byte
	for len(plain) > 0 {
		if len(plain) < 4 || uint64(binary.BigEndian.Uint32(plain)) > uint64(len(plain)-4) {
			return nil, errRelayFrame
		}
		end := 4 + int(binary.BigEndian.Uint32(plain))
		frames = append(frames, plain[4:end:end])
		plain = plain[end:]
	}
	return frames, nil
}

func (h *hostChannel) accepted(frame []byte) (kind byte, stream uint32, payload []byte, ready bool, err error) {
	if len(frame) < 5 {
		return 0, 0, nil, false, errRelayFrame
	}
	kind, more := frame[0]&^eventMore, frame[0]&eventMore != 0
	stream, payload = binary.BigEndian.Uint32(frame[1:5]), frame[5:]
	message := kind == eventWSText || kind == eventWSBinary
	if kind < eventRequest || kind > eventChunks || more && !message {
		return 0, 0, nil, false, errRelayFrame
	}
	switch kind {
	case eventPing:
		return 0, 0, nil, false, h.pongFor(stream)
	case eventAck:
		if stream != 0 || len(payload) != 8 {
			return 0, 0, nil, false, errRelayFrame
		}
		return 0, 0, nil, false, h.acknowledge(binary.BigEndian.Uint64(payload))
	case eventChunks:
		if h.compact && !h.chunks.know(payload) {
			return 0, 0, nil, false, errRelayFrame
		}
		return 0, 0, nil, false, nil
	case eventResponse, eventWSOpened, eventPong:
		return 0, 0, nil, false, nil
	}
	// Stream zero belongs to the channel and bypasses delivery credit.
	if stream == 0 {
		return 0, 0, nil, false, errRelayFrame
	}
	switch kind {
	case eventAbort, eventWSClose:
		h.mu.Lock()
		h.dropParts(stream)
		h.mu.Unlock()
	}
	if message {
		if payload, ready, err = h.assemble(relayPart{stream, kind}, payload, more); !ready {
			return 0, 0, nil, false, err
		}
	}
	return kind, stream, payload, true, nil
}

func (h *hostChannel) assemble(key relayPart, payload []byte, more bool) ([]byte, bool, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	part, begun := h.parts[key]
	if !begun && !more {
		return payload, true, nil
	}
	if len(part)+len(payload) > relayAssembleMax || h.partBytes+len(payload) > relayAssembleTotal ||
		!begun && len(h.parts) >= relayAssembleStreams {
		return nil, false, errRelayFrame
	}
	h.partBytes += len(payload)
	part = append(part, payload...)
	if more {
		h.parts[key] = part
		return nil, false, nil
	}
	delete(h.parts, key)
	h.partBytes -= len(part)
	return part, true, nil
}

func (h *hostChannel) dropParts(stream uint32) {
	for _, kind := range []byte{eventWSText, eventWSBinary} {
		key := relayPart{stream, kind}
		h.partBytes -= len(h.parts[key])
		delete(h.parts, key)
	}
}

func (h *hostChannel) answerPing(body []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.wsPong, h.pong = body, true
	h.wakeWriter()
}

func (h *hostChannel) pongFor(stream uint32) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.priority) >= relayPongMax {
		return errRelayFrame
	}
	h.priority = append(h.priority, relayFrameBytes(eventPong, stream, nil))
	h.wakeWriter()
	return nil
}

// Adjusts the window once per window of data. A slower delivery halves it,
// and only a sender that waited for credit may double it.
func (h *hostChannel) acknowledge(bytes uint64) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil
	}
	at, found := slices.BinarySearchFunc(h.outstanding, bytes, func(sent relaySent, end uint64) int {
		if sent.end < end {
			return -1
		}
		if sent.end > end {
			return 1
		}
		return 0
	})
	if !h.flow || !found {
		return errRelayFrame
	}
	delay := max(time.Millisecond, time.Since(h.outstanding[at].at))
	h.outstanding = h.outstanding[at+1:]
	h.acknowledged = bytes
	if h.bestDelay == 0 || delay < h.bestDelay {
		h.bestDelay = delay
	}
	if bytes >= h.boundary {
		if delay > h.bestDelay+relayDelayLimit {
			h.window = max(relayWindowMin, h.window/2)
		} else if h.limited {
			h.window = min(relayWindowMax, h.window*2)
		}
		h.limited = false
		h.boundary = bytes + h.window
	}
	h.wakeWriter()
	return nil
}

// Send queues one message and returns. It waits while the stream has 64 KiB
// unsent, which is how a slow device slows its source down. Frames of one
// stream keep their order when one goroutine sends them.
func (h *hostChannel) Send(ctx context.Context, kind byte, stream uint32, payload []byte) error {
	return h.sendAfter(ctx, kind, stream, payload, bytes.Contains(payload[:min(len(payload), 251)], []byte(":heartbeat")))
}

func (h *hostChannel) sendAfter(ctx context.Context, kind byte, stream uint32, payload []byte, heartbeat bool) error {
	message := kind == eventWSText || kind == eventWSBinary
	size := relayPayloadMax
	if h.flow && (message || kind == eventBody) {
		size = relayPieceMax
	}
	if len(payload) > size && !message && kind != eventBody {
		return errRelayFrame
	}
	heartbeat = heartbeat && len(payload) <= 251 && (kind == eventBody || kind == eventWSText)
	for {
		n := min(len(payload), size)
		more := kind
		if message && n < len(payload) {
			more |= eventMore
		}
		if err := h.enqueue(ctx, relayFrameBytes(more, stream, payload[:n]), heartbeat, n == size); err != nil {
			return err
		}
		if payload = payload[n:]; len(payload) == 0 {
			return nil
		}
	}
}

func (h *hostChannel) enqueue(ctx context.Context, frame []byte, heartbeat, full bool) error {
	kind, stream := frame[0]&^eventMore, binary.BigEndian.Uint32(frame[1:5])
	h.mu.Lock()
	defer h.mu.Unlock()
	var waited *relayQueue
	for {
		if h.closed {
			return errRelayClosed
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		if h.muted[stream] {
			if kind == eventEnd || kind == eventAbort {
				delete(h.muted, stream)
			}
			return nil
		}
		if waited != nil && waited.cancelled {
			return errRelayCancelled
		}
		q := h.queues[stream]
		if (q == nil || q.bytes < relayStreamQueue) && h.bytes+len(frame) <= relayQueueMax && h.frames < relayQueueFrames {
			break
		}
		waited = q
		room := h.room
		h.mu.Unlock()
		select {
		case <-room:
		case <-h.done:
		case <-ctx.Done():
		}
		h.mu.Lock()
	}
	q := h.queues[stream]
	if q == nil {
		q = &relayQueue{stream: stream}
		h.queues[stream] = q
		h.order = append(h.order, q)
	}
	q.frames = append(q.frames, frame)
	q.bytes += len(frame)
	h.bytes += len(frame)
	h.frames++
	at := parityNow().Add(h.wait(kind, stream, frame, heartbeat, full))
	if h.flushAt.IsZero() || at.Before(h.flushAt) || h.bytes >= relayBatchBytes || h.frames >= relayBatchFrames {
		h.flushAt = at
		if h.bytes >= relayBatchBytes || h.frames >= relayBatchFrames {
			h.flushAt = parityNow()
		}
		h.wakeWriter()
	}
	return nil
}

// How long a frame may wait for company. An answer's head and last piece are
// followed at once by its end, and heartbeats of several streams share a tick.
func (h *hostChannel) wait(kind byte, stream uint32, frame []byte, heartbeat, full bool) time.Duration {
	if kind == eventEnd || kind == eventAbort {
		delete(h.finite, stream)
		return 0
	}
	if kind == eventResponse && !bytes.Contains(frame, []byte("text/event-stream")) {
		h.finite[stream] = true
	}
	if !h.batch {
		return 0
	}
	if heartbeat && h.flow {
		return relayHeartbeat
	}
	if h.finite[stream] {
		if full {
			return 0
		}
		return relayNextFrame
	}
	if !h.flow && kind == eventBody {
		last := h.lastBody
		h.lastBody = stream
		if last == stream {
			return max(0, relayBatchWindow-time.Since(h.flushed))
		}
	}
	return 0
}

// Cancel drops the stream's queued frames and frees a waiting Send. Frames
// already sent still count against the credit the client returns.
func (h *hostChannel) Cancel(stream uint32) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.dropParts(stream)
	delete(h.finite, stream)
	delete(h.muted, stream)
	q := h.queues[stream]
	if q == nil {
		return
	}
	delete(h.queues, stream)
	h.order = slices.DeleteFunc(h.order, func(other *relayQueue) bool { return other == q })
	h.bytes -= q.bytes
	h.frames -= len(q.frames)
	q.cancelled = true
	h.freed()
	h.wakeWriter()
}

// Mute swallows the stream's frames up to its end or abort, for a request
// whose sender asked for no answer.
func (h *hostChannel) Mute(stream uint32) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.muted[stream] = true
}

func (h *hostChannel) freed() {
	close(h.room)
	h.room = make(chan struct{})
}

func (h *hostChannel) wakeWriter() {
	select {
	case h.wake <- struct{}{}:
	default:
	}
}

func (h *hostChannel) write() {
	defer h.socket.Close()
	timer := time.NewTimer(time.Hour)
	defer timer.Stop()
	for {
		h.mu.Lock()
		if h.closed {
			closing := h.closing
			h.mu.Unlock()
			writeControlFrame(h.socket, 8, closing)
			return
		}
		pong, body := h.pong, h.wsPong
		greet, ready := h.greet, h.ready
		h.pong, h.wsPong, h.greet = false, nil, false
		var plain []byte
		var wait time.Duration
		if !pong && !greet {
			plain, wait = h.pick()
		}
		h.mu.Unlock()
		sent := true
		switch {
		case pong || greet:
			sent = !pong || writeControlFrame(h.socket, 10, body)
			sent = sent && (!greet || writeControlFrame(h.socket, 1, ready))
		case plain != nil:
			sent = writeControlFrame(h.socket, 2, h.ch.seal(plain))
		default:
			timer.Reset(wait)
			select {
			case <-h.wake:
			case <-h.done:
			case <-timer.C:
			}
		}
		if !sent {
			h.Close(1011, "send failed")
		}
	}
}

// Takes the next message: pongs first, then one frame of each stream in turn.
// When the next stream lacks credit nothing overtakes it, or a run of small
// frames could starve a large one.
func (h *hostChannel) pick() (plain []byte, wait time.Duration) {
	now := parityNow()
	due := h.frames > 0 && !now.Before(h.flushAt)
	limit := 1
	if h.batch {
		limit = relayBatchFrames
	}
	var frames [][]byte
	size, freed := 1, false
	for len(frames) < limit {
		if len(h.priority) > 0 {
			frame := h.priority[0]
			if size+4+len(frame) > relaySendMax {
				break
			}
			h.priority = h.priority[1:]
			// The client counts every frame outside stream zero.
			if binary.BigEndian.Uint32(frame[1:5]) != 0 {
				h.count(len(frame), now)
			}
			frames, size = append(frames, frame), size+4+len(frame)
			continue
		}
		if len(h.order) == 0 || !due && len(frames) == 0 {
			break
		}
		q := h.order[0]
		frame := q.frames[0]
		if h.flow {
			if h.sentBytes-h.acknowledged+uint64(len(frame)) > h.window {
				h.limited = true
				break
			}
			if len(h.outstanding) >= relayQueueFrames {
				break
			}
		}
		if size+4+len(frame) > relaySendMax {
			break
		}
		h.count(len(frame), now)
		q.frames[0] = nil
		q.frames = q.frames[1:]
		q.bytes -= len(frame)
		h.bytes -= len(frame)
		h.frames--
		h.order = h.order[1:]
		if len(q.frames) > 0 {
			h.order = append(h.order, q)
		} else {
			delete(h.queues, q.stream)
		}
		frames, size, freed = append(frames, frame), size+4+len(frame), true
	}
	if h.frames == 0 {
		h.flushAt = time.Time{}
	}
	if freed {
		h.flushed = now
		h.freed()
	}
	if len(frames) == 0 {
		if h.frames > 0 && !due {
			return nil, h.flushAt.Sub(now)
		}
		return nil, time.Hour
	}
	if !h.batch {
		return frames[0], 0
	}
	if len(frames) == 1 {
		return append([]byte{0}, frames[0]...), 0
	}
	plain = append(make([]byte, 0, size), 1)
	for _, frame := range frames {
		plain = append(binary.BigEndian.AppendUint32(plain, uint32(len(frame))), frame...)
	}
	return plain, 0
}

func (h *hostChannel) count(size int, now time.Time) {
	if h.flow {
		h.sentBytes += uint64(size)
		h.outstanding = append(h.outstanding, relaySent{h.sentBytes, now})
	}
}
