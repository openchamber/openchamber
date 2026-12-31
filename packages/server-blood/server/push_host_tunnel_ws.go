package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	maxSocketMessage = 16 << 20
	// Messages read from the listener that the client has not taken yet.
	maxChannelSockets = 16 << 20
	socketCloseWait   = 30 * time.Second
	socketOverflow    = "upstream WebSocket exceeded downstream queue limit"
)

var (
	errSocketFrame    = errors.New("invalid WebSocket frame")
	errSocketOverflow = errors.New(socketOverflow)
)

func (t *hostTunnel) openSocket(id uint32, payload []byte) {
	var open struct {
		Path, Query *string
		Protocols   []string
	}
	malformed := json.Unmarshal(payload, &open) != nil || open.Path == nil || open.Query == nil
	s := t.add(id)
	if s == nil {
		return
	}
	reason := ""
	var query string
	if malformed {
		reason = "malformed ws open"
	} else if fine := false; !relaySocketPath.MatchString(*open.Path) {
		reason = "Path is not allowed through the relay"
	} else if query, fine = relayQuery(*open.Query); !fine || strings.Contains(*open.Query, "#") {
		reason = "invalid WebSocket query"
	} else if !socketProtocols(open.Protocols) {
		reason = "invalid WebSocket subprotocol"
	}
	if reason != "" {
		t.take(s)
		t.end(s)
		t.abort(id, reason)
		return
	}
	s.sending, s.mute = context.WithCancel(s.ctx)
	t.Lock()
	s.socket = true
	t.Unlock()
	t.active.Go(func() { t.serveSocket(s, *open.Path, query, open.Protocols) })
}

func (t *hostTunnel) serveSocket(s *tunnelStream, path, query string, protocols []string) {
	kind, payload := byte(eventAbort), relayReason("ws dial failed")
	defer func() { t.finish(s, kind, payload) }()
	if !controlAllowed(t.c.policy) {
		return
	}
	conn, protocol, err := t.c.local.dial(s.ctx, path, query, t.connection, protocols)
	if err != nil {
		payload = relayReason(err.Error())
		return
	}
	defer conn.Close()
	defer context.AfterFunc(s.ctx, func() { conn.Close() })()
	deflater := t.ch.Deflater(path)
	if deflater != nil {
		defer deflater.Close()
	}
	opened, _ := json.Marshal(struct {
		Protocol string `json:"protocol,omitempty"`
		Deflate  bool   `json:"deflate,omitempty"`
	}{protocol, deflater != nil})
	if !t.opened(s) || t.ch.Send(s.ctx, eventWSOpened, s.id, opened) != nil {
		return
	}
	t.active.Go(func() {
		for {
			item, err := s.queue.pop(s.ctx)
			if err != nil || conn.write(item.op, item.data) != nil {
				return
			}
		}
	})
	code, why := 1006, ""
	for {
		held := 0
		op, data, err := conn.next(func(n int) bool {
			held += n
			return t.receive(n)
		})
		if err == errSocketOverflow {
			t.receive(-held)
			t.ch.Cancel(s.id)
			payload = relayReason(socketOverflow)
			return
		}
		if err == nil && op == 8 {
			code, why = socketCloseReason(data)
			conn.write(8, data)
		}
		if err != nil || op == 8 {
			t.receive(-held)
			break
		}
		// After the client's own close the rest is read only to finish it.
		if t.current(s) {
			err = t.ch.Message(s.sending, s.id, op == 2, data, deflater)
		}
		t.receive(-held)
		if err != nil && t.current(s) {
			payload = relayReason("upstream WebSocket forwarding failed")
			return
		}
	}
	kind = eventWSClose
	payload, _ = json.Marshal(map[string]any{"code": code, "reason": why})
}

func (t *hostTunnel) opened(s *tunnelStream) bool {
	t.Lock()
	defer t.Unlock()
	s.opened = true
	return t.streams[s.id] == s
}

func (t *hostTunnel) current(s *tunnelStream) bool {
	t.Lock()
	defer t.Unlock()
	return t.streams[s.id] == s
}

func (t *hostTunnel) receive(n int) bool {
	t.Lock()
	defer t.Unlock()
	t.received += n
	return t.received <= maxChannelSockets
}

// Messages the client sent before its close still go out first.
func (t *hostTunnel) closeSocket(id uint32, payload []byte) {
	s := t.find(id)
	if s == nil || !s.socket || !t.take(s) {
		return
	}
	s.mute()
	t.ch.Cancel(id)
	t.Lock()
	opened := s.opened
	t.Unlock()
	var end struct{ Code, Reason any }
	json.Unmarshal(payload, &end)
	code, _ := end.Code.(float64)
	reason, _ := end.Reason.(string)
	if code < 1000 || code > 4999 || code != float64(int(code)) {
		code = 1000
	}
	if !opened || !socketCode(int(code)) || len(reason) > 123 {
		t.end(s)
		return
	}
	s.queue.push(s.ctx, relayItem{8, append(binary.BigEndian.AppendUint16(nil, uint16(code)), reason...)}, maxStreamUpload)
	s.queue.finish()
	late := time.AfterFunc(socketCloseWait, s.stop)
	context.AfterFunc(s.ctx, func() { late.Stop() })
}

func socketCode(code int) bool {
	return code >= 1000 && code <= 1014 && code != 1004 && code != 1005 && code != 1006 || code >= 3000 && code <= 4999
}

func socketCloseReason(data []byte) (int, string) {
	if len(data) == 0 {
		return 1005, ""
	}
	return int(binary.BigEndian.Uint16(data)), string(data[2:])
}

func socketProtocols(names []string) bool {
	for i, name := range names {
		if name == "" || slices.Contains(names[:i], name) || strings.ContainsFunc(name, func(r rune) bool {
			return r <= ' ' || r > '~' || strings.ContainsRune(`"(),/:;<=>?@[\]{}`, r)
		}) {
			return false
		}
	}
	return true
}

// The server's side of one WebSocket, over the only address there is.
type localSocket struct {
	io.ReadWriteCloser
	r *bufio.Reader
	sync.Mutex
}

func (l *relayLocal) dial(ctx context.Context, path, query, connection string, protocols []string) (*localSocket, string, error) {
	req, err := l.request(ctx, "GET", path, query, connection, nil)
	if err != nil {
		return nil, "", errors.New("ws dial failed")
	}
	var nonce [16]byte
	rand.Read(nonce[:])
	challenge := base64.StdEncoding.EncodeToString(nonce[:])
	req.Header.Del("Accept-Encoding")
	req.Header.Set("Origin", "http://"+l.address)
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Upgrade", "websocket")
	req.Header.Set("Sec-WebSocket-Version", "13")
	req.Header.Set("Sec-WebSocket-Key", challenge)
	if len(protocols) > 0 {
		req.Header.Set("Sec-WebSocket-Protocol", strings.Join(protocols, ","))
	}
	res, err := l.transport.RoundTrip(req)
	if err != nil {
		return nil, "", errors.New("ws dial failed")
	}
	if res.StatusCode != 101 {
		res.Body.Close()
		return nil, "", fmt.Errorf("Unexpected server response: %d", res.StatusCode)
	}
	conn, ok := res.Body.(io.ReadWriteCloser)
	accept := sha1.Sum([]byte(challenge + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	protocol := res.Header.Get("Sec-WebSocket-Protocol")
	if !ok || !strings.EqualFold(res.Header.Get("Upgrade"), "websocket") || res.Header.Get("Sec-WebSocket-Extensions") != "" ||
		res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(accept[:]) ||
		protocol == "" != (len(protocols) == 0) || protocol != "" && !slices.Contains(protocols, protocol) {
		res.Body.Close()
		return nil, "", errors.New("invalid WebSocket handshake")
	}
	return &localSocket{ReadWriteCloser: conn, r: bufio.NewReaderSize(conn, 32<<10)}, protocol, nil
}

func (s *localSocket) write(op byte, data []byte) error {
	s.Lock()
	defer s.Unlock()
	_, err := s.Write(socketFrame(op, data))
	return err
}

func socketFrame(op byte, data []byte) []byte {
	frame := make([]byte, 0, 14+len(data))
	switch n := len(data); {
	case n < 126:
		frame = append(frame, 128|op, 128|byte(n))
	case n < 1<<16:
		frame = binary.BigEndian.AppendUint16(append(frame, 128|op, 128|126), uint16(n))
	default:
		frame = binary.BigEndian.AppendUint64(append(frame, 128|op, 128|127), uint64(n))
	}
	var mask [4]byte
	rand.Read(mask[:])
	frame = append(frame, mask[:]...)
	for i, b := range data {
		frame = append(frame, b^mask[i&3])
	}
	return frame
}

// The next whole message or close. Pings are answered here. Space is asked
// for before a frame's body is read.
func (s *localSocket) next(reserve func(int) bool) (byte, []byte, error) {
	var message []byte
	var kind byte
	for {
		var h [8]byte
		if _, err := io.ReadFull(s.r, h[:2]); err != nil {
			return 0, nil, err
		}
		final, op, n := h[0]&128 != 0, h[0]&15, uint64(h[1])
		if h[0]&0x70 != 0 || n > 127 || op > 10 || op > 2 && op < 8 || op >= 8 && (!final || n > 125) || op < 8 && (op == 0) != (kind != 0) {
			return 0, nil, errSocketFrame
		}
		if n >= 126 {
			size := 2 << ((n - 126) * 2)
			if _, err := io.ReadFull(s.r, h[:size]); err != nil {
				return 0, nil, err
			}
			if size == 2 {
				n = uint64(binary.BigEndian.Uint16(h[:]))
			} else {
				n = binary.BigEndian.Uint64(h[:])
			}
		}
		if op >= 8 {
			data := make([]byte, n)
			if _, err := io.ReadFull(s.r, data); err != nil {
				return 0, nil, err
			}
			if op == 8 {
				if n == 1 || n >= 2 && (!socketCode(int(binary.BigEndian.Uint16(data))) || !utf8.Valid(data[2:])) {
					return 0, nil, errSocketFrame
				}
				return 8, data, nil
			}
			if op == 9 {
				if err := s.write(10, data); err != nil {
					return 0, nil, err
				}
			}
			continue
		}
		if n > maxSocketMessage || uint64(len(message))+n > maxSocketMessage {
			return 0, nil, errSocketFrame
		}
		if !reserve(int(n)) {
			return 0, nil, errSocketOverflow
		}
		if op != 0 {
			kind = op
		}
		start := len(message)
		message = slices.Grow(message, int(n))[:start+int(n)]
		if _, err := io.ReadFull(s.r, message[start:]); err != nil {
			return 0, nil, err
		}
		if final {
			if kind == 1 && !utf8.Valid(message) {
				return 0, nil, errSocketFrame
			}
			return kind, message, nil
		}
	}
}
