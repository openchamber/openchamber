package main

import (
	"bufio"
	"bytes"
	"compress/flate"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json/v2"
	"errors"
	"io"
	"maps"
	"math/bits"
	"net/http"
	"regexp"
	"strings"
	"sync"
)

// The compact channel, negotiated in the handshake. Its wire format is in
// integration/transport/DOCUMENTATION.md. Request heads carry the device
// token and are never compressed or matched in parts.
const (
	relayTunnelHeaders = "x-openchamber-tunnel-"

	relayAccept   = "x-openchamber-tunnel-accept-encoding"
	relayEncoding = "x-openchamber-tunnel-content-encoding"
	relayReuse    = "x-openchamber-tunnel-reuse"

	maxHeaderSetBytes = 256 << 10
	maxHeaders        = 64
	maxKnownChunks    = 16384
	maxReusedBody     = 8 << 20
	// Whole pieces, and as many as one relay message holds.
	relayCopyBytes = 7 * relayPieceMax
	// A deflate context holds about 1 MB. Later streams on the same channel
	// cross as they are, which the response header tells the client.
	maxDeflated = 4
)

var errRelayAnswer = errors.New("loopback response failed")

// A request head with every header name in lower case. Values hold the raw
// bytes of an HTTP header.
type hostHead struct {
	Method, Path, Query string
	HasBody             bool
	Headers             map[string]string
}

type relayHeads struct {
	sets  map[uint8]map[string]string
	bytes int
}

type relayChunks struct {
	mu    sync.RWMutex
	known map[uint64]int
	count int
}

// RequestHead reads one request. Later heads refer to header sets of earlier
// ones, so call it in the order Receive returned them.
func (h *hostChannel) RequestHead(raw []byte) (hostHead, error) {
	return h.heads.read(raw, h.compact)
}

func (r *relayHeads) read(raw []byte, compact bool) (hostHead, error) {
	var in struct {
		Method       *string           `json:"method"`
		Path         *string           `json:"path"`
		Query        *string           `json:"query"`
		HasBody      any               `json:"hasBody"`
		Headers      map[string]string `json:"headers"`
		HeaderSet    *uint8            `json:"headerSet"`
		ExtraHeaders map[string]string `json:"extraHeaders"`
	}
	if json.Unmarshal(raw, &in) != nil || in.Method == nil || in.Path == nil || in.Query == nil {
		return hostHead{}, errors.New("malformed request")
	}
	headers := make(map[string]string)
	if in.Headers != nil && !relayHeaders(headers, in.Headers) {
		return hostHead{}, errors.New("malformed request headers")
	}
	if compact && in.HeaderSet != nil {
		if in.Headers != nil {
			size := r.bytes - headerBytes(r.sets[*in.HeaderSet]) + headerBytes(headers)
			if size > maxHeaderSetBytes {
				return hostHead{}, errors.New("too many request header sets")
			}
			if r.sets == nil {
				r.sets = make(map[uint8]map[string]string)
			}
			r.sets[*in.HeaderSet], r.bytes = maps.Clone(headers), size
		} else if set, ok := r.sets[*in.HeaderSet]; ok {
			maps.Copy(headers, set)
			in.Headers = set
		}
	}
	if in.Headers == nil {
		return hostHead{}, errors.New("unknown request header set")
	}
	if compact {
		extra := make(map[string]string)
		if !relayHeaders(extra, in.ExtraHeaders) {
			return hostHead{}, errors.New("malformed request headers")
		}
		maps.Copy(headers, extra)
	}
	return hostHead{*in.Method, *in.Path, *in.Query, in.HasBody == true, headers}, nil
}

// Two spellings of one name would leave the choice to map order.
func relayHeaders(out, in map[string]string) bool {
	if len(in) > maxHeaders {
		return false
	}
	for name, value := range in {
		if strings.ContainsAny(name, "\r\n") || strings.ContainsAny(value, "\r\n") {
			continue
		}
		raw := make([]byte, 0, len(value))
		for _, r := range value {
			if r > 255 {
				return false
			}
			raw = append(raw, byte(r))
		}
		name = strings.ToLower(name)
		if _, twice := out[name]; twice {
			return false
		}
		out[name] = string(raw)
	}
	return true
}

func headerBytes(headers map[string]string) (n int) {
	for name, value := range headers {
		n += len(name) + len(value)
	}
	return n
}

// Hashes past the limit are ignored, as the client stops at the same count.
func (r *relayChunks) know(list []byte) bool {
	if len(list)%6 != 0 {
		return false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.known == nil {
		r.known = make(map[uint64]int)
	}
	for ; len(list) > 0 && r.count < maxKnownChunks; list = list[6:] {
		hash := uint64(binary.BigEndian.Uint32(list))<<16 | uint64(binary.BigEndian.Uint16(list[4:]))
		if _, ok := r.known[hash]; !ok {
			r.known[hash] = r.count
		}
		r.count++
	}
	return true
}

func (r *relayChunks) find(hash uint64) (int, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	at, ok := r.known[hash]
	return at, ok
}

// Headers of the hop to the local listener, and those only a browser reads.
var relayHopHeaders = map[string]bool{"connection": true, "keep-alive": true, "transfer-encoding": true, "content-length": true, "content-encoding": true}
var relayBrowserHeaders = map[string]bool{
	"access-control-allow-credentials": true, "access-control-allow-headers": true, "access-control-allow-methods": true,
	"access-control-allow-origin": true, "access-control-expose-headers": true, "access-control-max-age": true,
	"content-security-policy": true, "date": true, "referrer-policy": true, "set-cookie": true, "vary": true,
	"x-accel-buffering": true, "x-content-type-options": true, "x-powered-by": true, "x-robots-tag": true,
}

var (
	relayJSON         = regexp.MustCompile(`(?i)^application/(?:[\w.+-]+\+)?json\s*(?:;|$)`)
	relayEventStream  = regexp.MustCompile(`(?i)^text/event-stream\s*(?:;|$)`)
	relayCompressible = regexp.MustCompile(`(?i)^(?:application/(?:json|[\w.+-]+\+json|javascript|xml|[\w.+-]+\+xml)|text/[\w.+-]+|image/svg\+xml)\s*(?:;|$)`)
	relayEventSocket  = regexp.MustCompile(`^/api/(?:spaces/[0-9a-f]{12}/)?(?:global/)?event/ws$`)
)

func (h *hostChannel) responseHeaders(in http.Header) map[string]string {
	out := make(map[string]string, len(in)+1)
	for name, values := range in {
		name = strings.ToLower(name)
		if relayHopHeaders[name] || h.compact && relayBrowserHeaders[name] || strings.HasPrefix(name, relayTunnelHeaders) || len(values) == 0 {
			continue
		}
		value := strings.Join(values, ", ")
		if name == "set-cookie" {
			value = values[len(values)-1]
		}
		text := make([]rune, len(value))
		for i := range len(value) {
			text[i] = rune(value[i])
		}
		out[name] = string(text)
	}
	return out
}

// Respond sends the head and the whole body of an answer, but not the end of
// the stream. A pairing answer holds a new device token and stays plain.
func (h *hostChannel) Respond(ctx context.Context, stream uint32, head hostHead, res *http.Response) error {
	body := io.Reader(res.Body)
	switch encoding := strings.ToLower(res.Header.Get("Content-Encoding")); {
	case encoding == "" || encoding == "identity" || strings.EqualFold(head.Method, "HEAD"):
	case encoding == "gzip":
		plain, err := gzip.NewReader(body)
		if err != nil {
			return errRelayAnswer
		}
		body = plain
	default:
		return errRelayAnswer
	}
	headers, kind := h.responseHeaders(res.Header), res.Header.Get("Content-Type")
	_, reuse := head.Headers[relayReuse]
	pairing := head.Path == "/api/client-auth/pairing/redeem"
	compress := false
	switch {
	case h.compact && reuse && !pairing && res.StatusCode == 200 && relayJSON.MatchString(kind):
		data, err := io.ReadAll(io.LimitReader(body, maxReusedBody+1))
		if err != nil {
			return errRelayAnswer
		}
		if len(data) > maxReusedBody {
			body = io.MultiReader(bytes.NewReader(data), body)
		} else {
			if known := h.chunks.reuse(data); known != nil {
				headers[relayReuse], data = "chunks", known
			}
			body = bytes.NewReader(data)
		}
		compress = len(data) >= 1024
	case relayEventStream.MatchString(kind):
		if d := h.deflater(); d != nil {
			defer d.Close()
			headers[relayEncoding] = "deflate-stream"
			if err := h.sendHead(ctx, stream, res.StatusCode, headers); err != nil {
				return err
			}
			return relayCopy(body, func(data []byte) error { return h.sendEvents(ctx, eventBody, stream, data, d) })
		}
	default:
		compress = !pairing && head.Headers[relayAccept] == "gzip" && !strings.EqualFold(head.Method, "HEAD") &&
			res.ContentLength != 0 && (res.ContentLength < 0 || res.ContentLength >= 1024) && relayCompressible.MatchString(kind)
	}
	if compress {
		headers[relayEncoding] = "gzip"
	}
	if err := h.sendHead(ctx, stream, res.StatusCode, headers); err != nil {
		return err
	}
	send := func(data []byte) error { return h.Send(ctx, eventBody, stream, data) }
	if !compress {
		return relayCopy(body, send)
	}
	out := bufio.NewWriterSize(relaySink(send), relayCopyBytes)
	zip := relayGzip.Get().(*gzip.Writer)
	defer func() { zip.Reset(io.Discard); relayGzip.Put(zip) }()
	zip.Reset(out)
	if err := relayCopy(body, func(data []byte) error { _, err := zip.Write(data); return err }); err != nil {
		return err
	}
	if err := zip.Close(); err != nil {
		return err
	}
	return out.Flush()
}

func (h *hostChannel) sendHead(ctx context.Context, stream uint32, status int, headers map[string]string) error {
	raw, err := json.Marshal(struct {
		Status  int               `json:"status"`
		Headers map[string]string `json:"headers"`
	}{status, headers})
	if err != nil {
		return err
	}
	return h.Send(ctx, eventResponse, stream, raw)
}

var relayGzip = sync.Pool{New: func() any { return gzip.NewWriter(nil) }}

type relaySink func([]byte) error

func (s relaySink) Write(data []byte) (int, error) { return len(data), s(data) }

// Hands on each read as it arrives, so an event is never held back.
func relayCopy(from io.Reader, to func([]byte) error) error {
	buf := make([]byte, relayCopyBytes)
	for {
		n, err := from.Read(buf)
		if n > 0 {
			if err := to(buf[:n]); err != nil {
				return err
			}
		}
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return errRelayAnswer
		}
	}
}

// Deflater returns the context of an event WebSocket, or nil when its
// messages cross as they are. WsOpened must then say "deflate":true.
func (h *hostChannel) Deflater(path string) *relayDeflate {
	if !relayEventSocket.MatchString(path) {
		return nil
	}
	return h.deflater()
}

func (h *hostChannel) deflater() *relayDeflate {
	if !h.compact {
		return nil
	}
	select {
	case h.slots <- struct{}{}:
		d := newRelayDeflate()
		d.slots = h.slots
		return d
	default:
		return nil
	}
}

// Message sends one WebSocket message. Only text is deflated.
func (h *hostChannel) Message(ctx context.Context, stream uint32, binary bool, data []byte, d *relayDeflate) error {
	kind := byte(eventWSText)
	if binary {
		kind = eventWSBinary
	}
	if d == nil || binary {
		return h.Send(ctx, kind, stream, data)
	}
	return h.sendEvents(ctx, kind, stream, data, d)
}

func (h *hostChannel) sendEvents(ctx context.Context, kind byte, stream uint32, data []byte, d *relayDeflate) error {
	heartbeat := len(data) <= 256 && bytes.Contains(data, []byte(":heartbeat"))
	return h.sendAfter(ctx, kind, stream, d.flush(data), heartbeat)
}

// SHA-256 of the body, then literals (length*2) and runs of announced chunks
// (count*2+1, first number). Nil when too little of the body is known.
func (r *relayChunks) reuse(body []byte) []byte {
	r.mu.RLock()
	empty := len(r.known) == 0
	r.mu.RUnlock()
	if empty {
		return nil
	}
	sum := sha256.Sum256(body)
	out := sum[:]
	var literal, first, run, reused int
	flush := func(end int) {
		if run > 0 {
			out = binary.AppendUvarint(out, uint64(run)*2+1)
			out = binary.AppendUvarint(out, uint64(first))
			run = 0
		}
		if end > literal {
			out = binary.AppendUvarint(out, uint64(end-literal)*2)
			out = append(out, body[literal:end]...)
		}
	}
	for start := 0; start < len(body); {
		end := chunkEnd(body, start)
		at, ok := r.find(chunkHash(body[start:end]))
		if !ok {
			flush(literal)
		} else {
			if run == 0 || at != first+run {
				flush(start)
				first = at
			}
			run++
			reused += end - start
			literal = end
		}
		start = end
	}
	flush(len(body))
	if reused < 2048 {
		return nil
	}
	return out
}

// The client cuts and hashes with the same constants. Both must stay in step.
var chunkGear = func() (table [256]uint32) {
	state := uint32(0x9e3779b9)
	for i := range table {
		state ^= state << 13
		state ^= state >> 17
		state ^= state << 5
		table[i] = state
	}
	return table
}()

func chunkEnd(body []byte, start int) int {
	limit := min(len(body), start+16384)
	var hash uint32
	for i := start + 1024 - 32; i < limit; i++ {
		hash = hash<<1 + chunkGear[body[i]]
		if i >= start+1024 && bits.LeadingZeros32(hash) >= 12 {
			return i + 1
		}
	}
	return limit
}

func chunkHash(chunk []byte) uint64 {
	left, right := 0x243f6a88^uint32(len(chunk)), uint32(0x85a308d3)
	for _, b := range chunk {
		left = (left ^ uint32(b)) * 0x9e3779b1
		right = (right ^ uint32(b)) * 0x5f356495
	}
	left = (left^left>>16)*0x85ebca6b ^ (right^right>>13)*0xc2b2ae35
	right = (right^right>>16)*0x85ebca6b ^ (left^left>>13)*0xc2b2ae35
	return uint64(left)<<16 | uint64(right>>16)
}

// One context per event stream. Each read is flushed whole, so an event never
// waits for the next one. The client puts back the four fixed tail bytes.
type relayDeflate struct {
	out   bytes.Buffer
	w     *flate.Writer
	slots chan struct{}
}

func newRelayDeflate() *relayDeflate {
	d := &relayDeflate{}
	// Lower levels find few matches across flushes of single events.
	d.w, _ = flate.NewWriter(&d.out, 7)
	return d
}

// Close frees the channel's slot for another stream. Safe on nil.
func (d *relayDeflate) Close() {
	if d != nil && d.slots != nil {
		<-d.slots
		d.slots = nil
	}
}

func (d *relayDeflate) flush(data []byte) []byte {
	if d.out.Cap() > 1<<20 {
		d.out = bytes.Buffer{}
	}
	d.out.Reset()
	d.w.Write(data)
	d.w.Flush()
	return d.out.Bytes()[:d.out.Len()-4]
}
