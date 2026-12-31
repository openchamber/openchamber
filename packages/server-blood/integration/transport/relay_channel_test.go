package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// The device's end of a host channel, as the relay forwards it.
type channelPeer struct {
	t        *testing.T
	conn     net.Conn
	ch       *eventChannel
	hello    string
	batch    bool
	received uint64
	messages int
	inbox    [][]byte
}

type channelFrame struct {
	kind    byte
	stream  uint32
	payload []byte
}

const channelNew = `,"batch":true,"flowControl":true,"compact":true`

func (p *channelPeer) raw(op byte, body []byte) {
	header := []byte{128 | op, byte(len(body))}
	if len(body) > 65535 {
		header = binary.BigEndian.AppendUint64([]byte{128 | op, 127}, uint64(len(body)))
	} else if len(body) > 125 {
		header = binary.BigEndian.AppendUint16([]byte{128 | op, 126}, uint16(len(body)))
	}
	p.conn.Write(append(header, body...))
}

func (p *channelPeer) seal(frames ...[]byte) []byte {
	if !p.batch {
		return p.ch.seal(frames[0])
	}
	plain := []byte{0}
	if len(frames) == 1 {
		return p.ch.seal(append(plain, frames[0]...))
	}
	plain[0] = 1
	for _, f := range frames {
		plain = append(binary.BigEndian.AppendUint32(plain, uint32(len(f))), f...)
	}
	return p.ch.seal(plain)
}

func (p *channelPeer) send(kind byte, stream uint32, payload []byte) {
	p.raw(2, p.seal(relayFrameBytes(kind, stream, payload)))
}

func (p *channelPeer) message() (byte, []byte, error) {
	var h [4]byte
	if _, err := io.ReadFull(p.conn, h[:2]); err != nil {
		return 0, nil, err
	}
	n := int(h[1] & 127)
	if n == 126 {
		io.ReadFull(p.conn, h[2:])
		n = int(binary.BigEndian.Uint16(h[2:]))
	}
	body := make([]byte, 4+n)
	_, err := io.ReadFull(p.conn, body)
	for i := range n {
		body[4+i] ^= body[i%4]
	}
	return h[0] & 15, body[4:], err
}

func (p *channelPeer) next() (channelFrame, bool) {
	p.t.Helper()
	for len(p.inbox) == 0 {
		op, body, err := p.message()
		if err != nil || op == 8 {
			return channelFrame{}, false
		}
		plain, err := p.ch.open(body)
		if op != 2 || err != nil {
			p.t.Fatal("unreadable message", op, err)
		}
		p.messages++
		p.inbox = [][]byte{plain}
		if p.batch {
			if p.inbox, err = relayUnbatch(plain); err != nil {
				p.t.Fatal(err)
			}
		}
	}
	f := p.inbox[0]
	p.inbox = p.inbox[1:]
	frame := channelFrame{f[0], binary.BigEndian.Uint32(f[1:5]), f[5:]}
	if frame.stream != 0 {
		p.received += uint64(len(f))
	}
	return frame, true
}

func (p *channelPeer) ack() { p.send(eventAck, 0, binary.BigEndian.AppendUint64(nil, p.received)) }

// Ends the channel and returns the code the host closed it with.
func (p *channelPeer) closed() int {
	for {
		op, body, err := p.message()
		if err != nil {
			return 0
		}
		if op == 8 {
			return int(binary.BigEndian.Uint16(body))
		}
	}
}

// Opens a channel inside a synctest bubble. No extra means a client without
// any capability.
func channelPair(t *testing.T, extra string) (*channelPeer, *hostChannel) {
	t.Helper()
	near, far := net.Pipe()
	key, _ := ecdh.P256().GenerateKey(rand.Reader)
	own, _ := ecdh.P256().GenerateKey(rand.Reader)
	nonce := make([]byte, 16)
	rand.Read(nonce)
	secret, _ := own.ECDH(key.PublicKey())
	ch, err := relayChannel(secret, nonce)
	if err != nil {
		t.Fatal(err)
	}
	ch.in, ch.out = ch.out, ch.in
	p := &channelPeer{t: t, conn: near, ch: ch, hello: channelHello(own, nonce, extra), batch: strings.Contains(extra, `"batch":true`)}
	opened := make(chan *hostChannel, 1)
	go func() {
		h, _ := newHostChannel(t.Context(), far, key)
		opened <- h
	}()
	p.raw(1, []byte(p.hello))
	op, ready, err := p.message()
	if op != 1 || err != nil {
		t.Fatal("no ready", op, err)
	}
	h := <-opened
	t.Cleanup(func() { h.Close(1001, ""); near.Close() })
	want := `{"t":"ready","v":1`
	for _, name := range []string{"batch", "flowControl", "compact"} {
		if strings.Contains(extra, `"`+name+`":true`) {
			want += `,"` + name + `":true`
		}
	}
	if string(ready) != want+"}" {
		t.Fatalf("ready %s, want %s}", ready, want)
	}
	return p, h
}

func channelHello(own *ecdh.PrivateKey, nonce []byte, extra string) string {
	point := own.PublicKey().Bytes()
	return fmt.Sprintf(`{"t":"hello","v":1,"clientPubJwk":{"kty":"EC","crv":"P-256","x":"%s","y":"%s"},"nonce":"%s"%s}`,
		url64.EncodeToString(point[1:33]), url64.EncodeToString(point[33:]), url64.EncodeToString(nonce), extra)
}

// Collects what the dispatcher would see until the channel ends.
func channelReceive(t *testing.T, h *hostChannel) <-chan channelFrame {
	got := make(chan channelFrame, 1000)
	go func() {
		defer close(got)
		for {
			kind, stream, payload, err := h.Receive(t.Context())
			if err != nil {
				return
			}
			got <- channelFrame{kind, stream, payload}
		}
	}()
	return got
}

func TestRelayChannelNegotiation(t *testing.T) {
	for n := range 8 {
		extra := ""
		for i, name := range []string{"batch", "flowControl", "compact"} {
			if n>>i&1 == 1 {
				extra += `,"` + name + `":true`
			}
		}
		synctest.Test(t, func(t *testing.T) {
			p, h := channelPair(t, extra)
			channelReceive(t, h)
			for _, stream := range []uint32{0, 2} {
				p.send(eventPing, stream, nil)
				if f, ok := p.next(); !ok || f.kind != eventPong || f.stream != stream {
					t.Fatal("no pong", extra, f)
				}
			}
			big := bytes.Repeat([]byte("слово "), 5000)
			go h.Send(t.Context(), eventWSText, 1, big)
			var got []byte
			for {
				f, ok := p.next()
				if !ok || f.kind&^eventMore != eventWSText {
					t.Fatal("lost a fragment", f.kind)
				}
				if got = append(got, f.payload...); f.kind&eventMore == 0 {
					break
				}
			}
			if !bytes.Equal(got, big) {
				t.Fatal("damaged message", extra, len(got))
			}
		})
	}
	// Only a literal true may turn a format on.
	for _, extra := range []string{`,"batch":"true"`, `,"flowControl":1`, `,"compact":null`, `,"batch":false,"other":true`} {
		synctest.Test(t, func(t *testing.T) { channelPair(t, extra) })
	}
}

func TestRelayChannelPlaintext(t *testing.T) {
	other, _ := ecdh.P256().GenerateKey(rand.Reader)
	for name, c := range map[string]struct {
		text func(p *channelPeer) string
		code int
	}{
		"other key":    {func(*channelPeer) string { return channelHello(other, make([]byte, 16), channelNew) }, 1008},
		"request":      {func(*channelPeer) string { return `{"method":"GET","path":"/api"}` }, 1011},
		"not json":     {func(*channelPeer) string { return `hello` }, 1011},
		"host's ready": {func(*channelPeer) string { return `{"v":1,"t":"ready"}` }, 1011},
		"retire":       {func(*channelPeer) string { return `{"type":"relay-retire","code":4001,"reason":"x"}` }, 1000},
	} {
		synctest.Test(t, func(t *testing.T) {
			p, h := channelPair(t, channelNew)
			got := channelReceive(t, h)
			// A slow relay makes the client repeat itself.
			p.raw(1, []byte(p.hello))
			if op, body, _ := p.message(); op != 1 || !strings.Contains(string(body), `"ready"`) {
				t.Fatal("repeated hello lost the channel")
			}
			p.raw(1, []byte(c.text(p)))
			if code := p.closed(); code != c.code {
				t.Error(name, "closed with", code)
			}
			if _, ok := <-got; ok {
				t.Error(name, "reached the dispatcher")
			}
		})
	}
	key, _ := ecdh.P256().GenerateKey(rand.Reader)
	own, _ := ecdh.P256().GenerateKey(rand.Reader)
	hello := channelHello(own, make([]byte, 16), "")
	for name, c := range map[string]struct {
		op   byte
		text string
		code int
	}{
		"encrypted first": {2, strings.Repeat("x", 40), 1011}, "short nonce": {1, channelHello(own, make([]byte, 15), ""), 1011},
		"foreign curve": {1, strings.Replace(hello, "P-256", "P-384", 1), 1011}, "point off curve": {1, strings.Replace(hello, `"x":"`, `"x":"A`, 1), 1011},
		"retire": {1, `{"type":"relay-retire","code":1001}`, 1000}, "nothing useful": {1, `{"v":2,"t":"hello"}`, 1001},
	} {
		synctest.Test(t, func(t *testing.T) {
			near, far := net.Pipe()
			go newHostChannel(t.Context(), far, key)
			start := time.Now()
			p := &channelPeer{t: t, conn: near}
			p.raw(c.op, []byte(c.text))
			if code := p.closed(); code != c.code {
				t.Error(name, "closed with", code)
			}
			// Unknown text is ignored, but not for longer than a client tries.
			if waited := time.Since(start); (c.code == 1001) != (waited == relayHelloWait) {
				t.Error(name, "waited", waited)
			}
			near.Close()
		})
	}
}

func TestRelayChannelRejectsForgery(t *testing.T) {
	ping := relayFrameBytes(eventPing, 0, nil)
	frame := func(p *channelPeer) []byte { return p.seal(relayFrameBytes(eventRequest, 1, []byte("{}"))) }
	for name, forge := range map[string]func(p *channelPeer) []byte{
		"repeated":        func(p *channelPeer) []byte { f := frame(p); p.raw(2, f); return f },
		"older":           func(p *channelPeer) []byte { f := frame(p); p.raw(2, f); p.raw(2, frame(p)); return f },
		"skipped":         func(p *channelPeer) []byte { frame(p); return frame(p) },
		"changed":         func(p *channelPeer) []byte { f := frame(p); f[len(f)-20] ^= 1; return f },
		"changed counter": func(p *channelPeer) []byte { f := frame(p); f[12]++; return f },
		"other version":   func(p *channelPeer) []byte { f := frame(p); f[0] = 2; return f },
		"short":           func(p *channelPeer) []byte { return frame(p)[:20] },
		"empty":           func(p *channelPeer) []byte { return nil },
		"wrong direction": func(p *channelPeer) []byte { p.ch.out = p.ch.in; return frame(p) },
		"no frame":        func(p *channelPeer) []byte { return p.ch.seal([]byte{0, 1, 2, 3, 4, 5}[:5]) },
		"unknown tag":     func(p *channelPeer) []byte { return p.ch.seal(append([]byte{2}, ping...)) },
		"empty batch":     func(p *channelPeer) []byte { return p.ch.seal(append([]byte{1, 0, 0, 0, 0}, ping...)) },
		"torn batch":      func(p *channelPeer) []byte { return p.ch.seal(append([]byte{1, 0, 0, 0, 5}, append(ping, 0, 0)...)) },
		"long batch":      func(p *channelPeer) []byte { return p.ch.seal(append([]byte{1, 255, 255, 255, 255}, ping...)) },
		"unknown kind":    func(p *channelPeer) []byte { return p.seal(relayFrameBytes(15, 1, nil)) },
		"kind zero":       func(p *channelPeer) []byte { return p.seal(relayFrameBytes(0, 1, nil)) },
		"part of a head":  func(p *channelPeer) []byte { return p.seal(relayFrameBytes(eventRequest|eventMore, 1, []byte("{}"))) },
		"stream zero":     func(p *channelPeer) []byte { return p.seal(relayFrameBytes(eventRequest, 0, []byte("{}"))) },
		"torn chunks":     func(p *channelPeer) []byte { return p.seal(relayFrameBytes(eventChunks, 0, make([]byte, 7))) },
		"early ack":       func(p *channelPeer) []byte { return p.seal(relayFrameBytes(eventAck, 0, make([]byte, 8))) },
	} {
		synctest.Test(t, func(t *testing.T) {
			p, h := channelPair(t, channelNew)
			got := channelReceive(t, h)
			sent := map[string]int{"repeated": 1, "older": 2}[name]
			go func() {
				p.raw(2, forge(p))
				p.raw(2, frame(p))
			}()
			if code := p.closed(); code != 1011 {
				t.Error(name, "closed with", code)
			}
			for range got {
				sent--
			}
			if sent != 0 {
				t.Error(name, "reached the dispatcher", -sent)
			}
			p.conn.Close()
		})
	}
}

// Reads in the background without returning credit. The result hands over
// what arrived once nothing more can.
func (p *channelPeer) listen() func() []channelFrame {
	var mu sync.Mutex
	var frames []channelFrame
	go func() {
		for {
			f, ok := p.next()
			if !ok {
				return
			}
			mu.Lock()
			frames = append(frames, f)
			mu.Unlock()
		}
	}()
	return func() []channelFrame {
		synctest.Wait()
		mu.Lock()
		defer mu.Unlock()
		out := frames
		frames = nil
		return out
	}
}

func TestRelayChannelCredit(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		take := p.listen()
		body := make([]byte, 3<<20)
		rand.Read(body)
		done := make(chan error, 1)
		go func() { done <- h.Send(t.Context(), eventBody, 1, body) }()
		got := take()
		if p.received > 64<<10 || p.received < 56<<10 {
			t.Fatal("window without credit", p.received)
		}
		if h.bytes > relayStreamQueue+relayPieceMax+5 || len(done) != 0 {
			t.Fatal("did not hold its sender", h.bytes)
		}
		// A pong passes the blocked body, on stream zero and on its own stream.
		p.send(eventPing, 0, nil)
		p.send(eventPing, 1, nil)
		if pongs := take(); len(pongs) != 2 || pongs[0].kind != eventPong || pongs[1].stream != 1 {
			t.Fatal("a pong waited for credit", len(pongs))
		}
		var out []byte
		for _, f := range got {
			out = append(out, f.payload...)
		}
		peak := uint64(0)
		for len(out) < len(body) {
			before := p.received
			p.ack()
			for _, f := range take() {
				if len(f.payload) > relayPieceMax {
					t.Fatal("piece too large", len(f.payload))
				}
				out = append(out, f.payload...)
			}
			if p.received == before {
				t.Fatal("stopped with credit left", len(out))
			}
			peak = max(peak, p.received-before)
		}
		if err := <-done; err != nil || !bytes.Equal(out, body) {
			t.Fatal("damaged body", err)
		}
		// It grows for a fast device, at most to 1 MiB.
		if h.window != relayWindowMax || peak > relayWindowMax || peak < relayWindowMax/2 {
			t.Fatal("window", h.window, peak)
		}
		p.ack()
		take()
		// Slow delivery shrinks it again, never below 64 KiB.
		for n := 0; h.window > relayWindowMin; n++ {
			if n > 60 {
				t.Fatal("window did not shrink", h.window)
			}
			go h.Send(t.Context(), eventBody, 1, make([]byte, 128<<10))
			take()
			time.Sleep(300 * time.Millisecond)
			p.ack()
			take()
		}
	})
}

func TestRelayChannelAcknowledgements(t *testing.T) {
	number := func(n uint64) []byte { return binary.BigEndian.AppendUint64(nil, n) }
	const size = 105
	for name, c := range map[string]struct {
		extra  string
		stream uint32
		body   []byte
		code   int
	}{
		"exact":       {channelNew, 0, number(size), 0},
		"nothing":     {channelNew, 0, number(0), 1011},
		"inside":      {channelNew, 0, number(size - 1), 1011},
		"beyond":      {channelNew, 0, number(size + 1), 1011},
		"huge":        {channelNew, 0, number(1 << 63), 1011},
		"short":       {channelNew, 0, number(size)[1:], 1011},
		"on a stream": {channelNew, 1, number(size), 1011},
		"not agreed":  {`,"batch":true`, 0, number(size), 1011},
	} {
		synctest.Test(t, func(t *testing.T) {
			p, h := channelPair(t, c.extra)
			channelReceive(t, h)
			go h.Send(t.Context(), eventBody, 1, make([]byte, size-5))
			p.next()
			p.send(eventAck, c.stream, c.body)
			if c.code == 0 {
				p.send(eventPing, 0, nil)
				if f, ok := p.next(); !ok || f.kind != eventPong {
					t.Fatal(name, "closed the channel")
				}
				// The same number again is a replay.
				p.send(eventAck, c.stream, c.body)
			}
			if code := p.closed(); code != 1011 {
				t.Error(name, "closed with", code)
			}
		})
	}
}

// An event must not wait behind a large answer, nor behind many of them.
func TestRelayChannelFairness(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		take := p.listen()
		ctx, stop := context.WithCancel(t.Context())
		defer stop()
		for stream := uint32(1); stream <= 9; stream += 2 {
			go h.Send(ctx, eventBody, stream, make([]byte, 2<<20))
		}
		take()
		for n := range 8 {
			if err := h.Send(ctx, eventBody, 11, fmt.Appendf(nil, "event %d", n)); err != nil {
				t.Fatal(err)
			}
			p.ack()
			at, counts := -1, make(map[uint32]int)
			for i, f := range take() {
				if f.stream == 11 {
					at = i
				}
				counts[f.stream]++
			}
			if at < 0 || at > 5 {
				t.Fatal("event out of turn", n, at)
			}
			for stream := uint32(1); stream <= 9; stream += 2 {
				if counts[stream] == 0 {
					t.Fatal("large answer starved", n, counts)
				}
			}
		}
	})
}

func TestRelayChannelCancel(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		take := p.listen()
		blocked := make(chan error, 2)
		go func() { blocked <- h.Send(t.Context(), eventBody, 1, make([]byte, 1<<20)) }()
		synctest.Wait()
		h.Cancel(1)
		if err := <-blocked; !errors.Is(err, errRelayCancelled) {
			t.Fatal("still waiting after cancel", err)
		}
		// The number can be used again, for example to refuse a repeated id.
		if err := h.Send(t.Context(), eventAbort, 1, []byte(`{"reason":"x"}`)); err != nil {
			t.Fatal(err)
		}
		if frames := take(); frames[len(frames)-1].kind != eventAbort || p.received > 64<<10 {
			t.Fatal("kept sending", p.received)
		}
		// What was sent still counts, and the rest of the window is free.
		p.ack()
		ctx, stop := context.WithCancel(t.Context())
		go func() { blocked <- h.Send(ctx, eventBody, 3, make([]byte, 1<<20)) }()
		synctest.Wait()
		stop()
		if err := <-blocked; !errors.Is(err, context.Canceled) {
			t.Fatal("still waiting after its request ended", err)
		}
		if h.Send(ctx, eventBody, 3, nil) == nil {
			t.Fatal("sent a late frame of an ended request")
		}
		h.Cancel(3)
		take()
		if h.bytes != 0 || h.frames != 0 || len(h.queues) != 0 || len(h.order) != 0 {
			t.Fatal("accounting drifted", h.bytes, h.frames)
		}
	})
}

func TestRelayChannelMute(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		h.Mute(1)
		for _, kind := range []byte{eventResponse, eventBody, eventEnd} {
			h.Send(t.Context(), kind, 1, []byte("{}"))
		}
		h.Send(t.Context(), eventEnd, 3, nil)
		if f, _ := p.next(); f.stream != 3 || len(h.muted) != 0 {
			t.Fatal("answered a request that asked for none", f)
		}
	})
}

// One goroutine writes, but a device that stops reading must not outlive its
// key: the end of ctx closes the socket under a blocked write.
func TestRelayChannelBlockedWrite(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, "")
		ctx, stop := context.WithCancel(t.Context())
		ended := make(chan error, 2)
		go func() { _, _, _, err := h.Receive(ctx); ended <- err }()
		go func() { ended <- h.Send(t.Context(), eventBody, 1, make([]byte, 8<<20)) }()
		synctest.Wait()
		if h.bytes > relayStreamQueue+relayPlainMax {
			t.Fatal("queued without bound", h.bytes)
		}
		start := time.Now()
		stop()
		if err := <-ended; !errors.Is(err, errRelayClosed) || time.Since(start) > 0 {
			t.Fatal("sender outlived its channel", err)
		}
		if err := <-ended; !errors.Is(err, errRelayClosed) || time.Since(start) > relayCloseWait {
			t.Fatal("reader outlived its channel", err)
		}
		if _, err := p.conn.Write([]byte{0}); err == nil {
			t.Fatal("socket left open")
		}
	})
}

func TestRelayChannelIdle(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		channelReceive(t, h)
		for range 5 {
			time.Sleep(80 * time.Second)
			p.send(eventPing, 0, nil)
			if f, ok := p.next(); !ok || f.kind != eventPong {
				t.Fatal("dropped a live device")
			}
		}
		start := time.Now()
		// The relay's own pings say nothing about the device.
		time.Sleep(50 * time.Second)
		p.raw(9, nil)
		p.message()
		if code := p.closed(); code != 1001 || time.Since(start) != relayIdleWait {
			t.Fatal("silent device", code, time.Since(start))
		}
	})
}

func TestRelayChannelAssembly(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, channelNew)
		got := channelReceive(t, h)
		full := make([]byte, 65526)
		rand.Read(full)
		// The largest message a main client sends, also split by the relay.
		p.send(eventBody, 1, full)
		if f := <-got; !bytes.Equal(f.payload, full) {
			t.Fatal("lost a full message")
		}
		sealed := p.seal(relayFrameBytes(eventBody, 1, full[:1000]))
		p.conn.Write(append([]byte{2, 100}, sealed[:100]...))
		p.raw(9, []byte("between"))
		if op, _, _ := p.message(); op != 10 {
			t.Fatal("no pong inside a split message")
		}
		p.conn.Write(append(binary.BigEndian.AppendUint16([]byte{128, 126}, uint16(len(sealed)-100)), sealed[100:]...))
		if f := <-got; !bytes.Equal(f.payload, full[:1000]) {
			t.Fatal("lost a split message")
		}
		// Parts of two sockets and of text and binary interleave.
		p.send(eventWSText|eventMore, 3, []byte("a"))
		p.send(eventWSText|eventMore, 5, []byte("x"))
		p.send(eventWSBinary, 3, []byte("whole"))
		p.send(eventWSText, 3, []byte("b"))
		p.send(eventWSText, 5, []byte("y"))
		for _, want := range []string{"whole", "ab", "xy"} {
			if f := <-got; string(f.payload) != want {
				t.Fatalf("got %q, want %q", f.payload, want)
			}
		}
		// A closed socket leaves no half message for its number.
		p.send(eventWSText|eventMore, 7, []byte("old "))
		p.send(eventAbort, 7, []byte("{}"))
		<-got
		p.send(eventWSText, 7, []byte("new"))
		if f := <-got; string(f.payload) != "new" || h.partBytes != 0 {
			t.Fatalf("got %q", f.payload)
		}
	})
	part := func(p *channelPeer, stream uint32) {
		p.send(eventWSText|eventMore, stream, make([]byte, 60000))
	}
	limits := map[string]func(p *channelPeer, h *hostChannel){
		"one message": func(p *channelPeer, h *hostChannel) {
			h.parts[relayPart{1, eventWSText}] = make([]byte, relayAssembleMax-60000)
			part(p, 1)
			part(p, 1)
		},
		"all messages": func(p *channelPeer, h *hostChannel) {
			for n := range uint32(4) {
				h.parts[relayPart{1 + n, eventWSText}] = make([]byte, relayAssembleTotal/4-20000)
			}
			h.partBytes = relayAssembleTotal - 80000
			part(p, 1)
			part(p, 5)
		},
		"open messages": func(p *channelPeer, h *hostChannel) {
			for n := range uint32(300) {
				p.send(eventWSText|eventMore, 1+n, nil)
			}
		},
		"pings": func(p *channelPeer, h *hostChannel) {
			for range 3000 {
				p.send(eventPing, 0, nil)
			}
		},
	}
	for name, flood := range limits {
		synctest.Test(t, func(t *testing.T) {
			p, h := channelPair(t, channelNew)
			var got <-chan channelFrame
			ready := make(chan struct{})
			go func() { <-ready; flood(p, h) }()
			got = channelReceive(t, h)
			close(ready)
			// Read nothing until the flood is over.
			synctest.Wait()
			select {
			case <-h.Done():
			default:
				t.Error(name, "stayed open")
			}
			if code := p.closed(); code != 1011 && name != "pings" {
				t.Error(name, "closed with", code)
			}
			if len(got) != 0 || len(h.parts) != 0 || len(h.priority) != 0 {
				t.Error(name, "kept state")
			}
			p.conn.Close()
		})
	}
}

// The relay is billed by message. A small answer costs one, and heartbeats of
// two streams share one.
func TestRelayChannelMessages(t *testing.T) {
	answer := func(t *testing.T, h *hostChannel, stream uint32) {
		h.Send(t.Context(), eventResponse, stream, []byte(`{"status":200,"headers":{"content-type":"application/json"}}`))
		time.Sleep(500 * time.Microsecond)
		h.Send(t.Context(), eventBody, stream, []byte(`{"ok":true}`))
		time.Sleep(500 * time.Microsecond)
		h.Send(t.Context(), eventEnd, stream, nil)
	}
	for extra, want := range map[string][2]int{channelNew: {1, 1}, `,"batch":true`: {1, 2}, "": {3, 2}} {
		synctest.Test(t, func(t *testing.T) {
			p, h := channelPair(t, extra)
			channelReceive(t, h)
			start := time.Now()
			go answer(t, h, 1)
			for f, _ := p.next(); f.kind != eventEnd; f, _ = p.next() {
			}
			if p.messages != want[0] || time.Since(start) > 3*time.Millisecond {
				t.Error("answer took", p.messages, "messages", time.Since(start), extra)
			}
			p.messages = 0
			start = time.Now()
			go func() {
				h.Send(t.Context(), eventBody, 3, []byte("event: openchamber:heartbeat\n\n"))
				time.Sleep(20 * time.Millisecond)
				h.Send(t.Context(), eventBody, 5, []byte("event: openchamber:heartbeat\n\n"))
			}()
			p.next()
			p.next()
			if p.messages != want[1] || time.Since(start) > relayHeartbeat {
				t.Error("heartbeats took", p.messages, "messages", time.Since(start), extra)
			}
			// An event is sent at once and takes a waiting heartbeat along.
			go h.Send(t.Context(), eventBody, 5, []byte("event: openchamber:heartbeat\n\n"))
			synctest.Wait()
			start = time.Now()
			go h.Send(t.Context(), eventBody, 3, []byte("data: {}\n\n"))
			p.next()
			p.next()
			if time.Since(start) > 0 {
				t.Error("held an event back", time.Since(start), extra)
			}
		})
	}
	// An older client that batches gets a token stream in 150 ms steps.
	synctest.Test(t, func(t *testing.T) {
		p, h := channelPair(t, `,"batch":true`)
		channelReceive(t, h)
		go func() {
			for range 100 {
				h.Send(t.Context(), eventBody, 1, []byte("data: {}\n\n"))
				time.Sleep(10 * time.Millisecond)
			}
		}()
		for range 100 {
			p.next()
		}
		if p.messages < 6 || p.messages > 9 {
			t.Error("token stream took", p.messages, "messages")
		}
	})
}
