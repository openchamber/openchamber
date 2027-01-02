// The relay control socket shares the pinned profile, identity and signature
// implementation with push. Only this relay can announce devices.
package main

import (
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/sha1"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"ocplace/plat"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const relayOpenWait = 15 * time.Second

type relayControl struct {
	state, address, id, policy string
	lastError                  string
	replaced, previous         time.Time
	cancel                     context.CancelFunc
	done                       chan struct{}
	local                      *relayLocal
	encryption                 *ecdh.PrivateKey
	clients                    atomic.Int32
}

var control = struct {
	sync.Mutex
	current *relayControl
}{}

// A device of the account that wants to come calls this computer through the
// account service. The relay then stays open until nobody came for a while.
const wakeIdle = 5 * time.Minute

var wakeBusy = struct {
	sync.Mutex
	at time.Time
}{}

func relayNeeded(at time.Time) {
	wakeBusy.Lock()
	defer wakeBusy.Unlock()
	wakeBusy.at = at
}

func relayAwake() bool {
	control.Lock()
	busy := control.current != nil && control.current.clients.Load() > 0
	control.Unlock()
	wakeBusy.Lock()
	defer wakeBusy.Unlock()
	if wakeBusy.at.IsZero() {
		return false
	}
	if busy {
		wakeBusy.at = time.Now()
	} else if time.Since(wakeBusy.at) >= wakeIdle {
		wakeBusy.at = time.Time{}
	}
	return !wakeBusy.at.IsZero()
}

func controlStatus(in relayFrame) ([]byte, error) {
	control.Lock()
	c := control.current
	if c == nil {
		control.Unlock()
		return []byte(`{"state":"disabled"}`), nil
	}
	if in.Op == "host-stop" || in.Path != c.address || in.ServerID != c.id || in.Content != c.policy {
		control.current = nil
		control.Unlock()
		c.cancel()
		<-c.done
		return []byte(`{"state":"disabled"}`), nil
	}
	state := c.state
	lastError := c.lastError
	conflict := time.Since(c.previous) < 10*time.Minute
	control.Unlock()
	status := map[string]any{"state": state, "identityConflict": conflict, "lastError": lastError, "connectedClients": c.clients.Load()}
	if state == "connected" && c.encryption != nil {
		point := c.encryption.PublicKey().Bytes()
		status["hostEncPubJwk"] = map[string]string{"crv": "P-256", "kty": "EC", "x": url64.EncodeToString(point[1:33]), "y": url64.EncodeToString(point[33:])}
	}
	return json.Marshal(status)
}

// The addresses main accepts: any ws or wss URL. Blood has already applied the
// policy, which can pin one. A fragment never gets as far as a dial there.
func controlURL(address string) (*url.URL, error) {
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil || (u.Scheme != "ws" && u.Scheme != "wss") || u.Hostname() == "" || u.Fragment != "" {
		return nil, badPush
	}
	return u, nil
}

// Blood resolves policy. Pin that exact revision for the socket lifetime,
// including reconnects. A file appearing, disappearing or changing stops it.
func controlAllowed(revision string) bool {
	return policyRevisionMatches(plat.Policy, revision)
}

func policyRevisionMatches(path, revision string) bool {
	b, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return revision == "absent"
	}
	digest := sha256.Sum256(b)
	return err == nil && revision == url64.EncodeToString(digest[:])
}

func controlChange(dir int, in relayFrame) ([]byte, error) {
	if in.Op != "host-prepare" && in.Op != "host-start" && in.Op != "host-reset" {
		return nil, badPush
	}
	if in.Op != "host-reset" {
		if _, err := controlURL(in.Path); err != nil || !controlAllowed(in.Content) {
			return []byte(`{"unavailable":true}`), nil
		}
	}
	key, err := relaySigningKey(dir, in)
	if err != nil {
		return nil, err
	}
	id := relayIdentity(key)
	if in.Op == "host-start" {
		if id != in.ServerID {
			return nil, badPush
		}
		controlStatus(relayFrame{Op: "host-stop"})
		ctx, cancel := context.WithCancel(context.Background())
		c := &relayControl{address: in.Path, id: id, policy: in.Content, state: "connecting", cancel: cancel, done: make(chan struct{})}
		if in.Key != "" && in.Key != "0" {
			if err := c.configureTunnel(dir, in.Key, in.RelayProof); err != nil {
				cancel()
				return nil, err
			}
		}
		control.Lock()
		control.current = c
		control.Unlock()
		go c.run(ctx, key, in.Message)
	}
	return json.Marshal(map[string]string{"id": id})
}

func (c *relayControl) set(state string) {
	control.Lock()
	c.state = state
	if state == "connected" {
		c.lastError = ""
	}
	control.Unlock()
}

// The first reason stays until the relay answers again or a dial finds another.
func (c *relayControl) fail(reason string) {
	control.Lock()
	c.lastError = reason
	control.Unlock()
}

func (c *relayControl) closed(code int, reason string) {
	control.Lock()
	if c.lastError == "" && code != 0 && code != 1000 {
		c.lastError = relayClosed(code, reason)
	}
	control.Unlock()
}

func (c *relayControl) run(ctx context.Context, key *ecdsa.PrivateKey, version string) {
	defer close(c.done)
	defer c.cancel()
	defer c.set("disabled")
	go func() {
		t := time.NewTicker(time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if !controlAllowed(c.policy) {
					c.cancel()
					return
				}
			}
		}
	}()
	clients := &relayClients{open: make(map[string]*relayClient)}
	defer clients.close()
	backoff := time.Second
	for ctx.Err() == nil && controlAllowed(c.policy) {
		start := time.Now()
		if c.session(ctx, key, version, clients) {
			backoff = time.Second
		}
		c.set("reconnecting")
		delay := backoff
		if c.replaced.After(start) {
			delay = time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
			backoff = min(30*time.Second, 2*backoff)
		}
	}
}

func (c *relayControl) upgrade(ctx context.Context, key *ecdsa.PrivateKey, version, connection string) io.ReadWriteCloser {
	u, err := controlURL(c.address)
	if err != nil || !controlAllowed(c.policy) {
		return nil
	}
	role := "host-control"
	q := u.Query()
	q.Del("connectionId")
	if connection != "" {
		role = "host-data"
		q.Set("connectionId", connection)
	}
	ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
	raw, err := relaySignature(key, ts+"."+c.id+"."+role+"."+connection)
	var signature struct{ Sig string }
	if err != nil || json.Unmarshal(raw, &signature) != nil {
		return nil
	}
	pk, _ := json.Marshal(pushJWK(key))
	platform := os.Getenv("OPENCHAMBER_RUNTIME")
	if platform == "" {
		platform = "web"
	}
	for k, v := range map[string]string{"v": "1", "role": role, "serverId": c.id, "ts": ts, "sig": signature.Sig,
		"pk": url64.EncodeToString(pk), "appId": "openchamber", "appVersion": version, "platform": platform} {
		q.Set(k, v)
	}
	if u.Scheme == "wss" {
		u.Scheme = "https"
	} else {
		u.Scheme = "http"
	}
	u.RawQuery = q.Encode()
	return c.dial(ctx, u, connection == "")
}

func (c *relayControl) dial(ctx context.Context, u *url.URL, report bool) io.ReadWriteCloser {
	// Bounds reaching the relay. An upgraded connection outlives it.
	opening, opened := context.WithTimeout(ctx, relayOpenWait)
	defer opened()
	req, err := http.NewRequestWithContext(opening, "GET", u.String(), nil)
	if err != nil {
		return nil
	}
	if u.User != nil {
		password, _ := u.User.Password()
		req.SetBasicAuth(u.User.Username(), password)
	}
	var nonce [16]byte
	rand.Read(nonce[:])
	challenge := base64.StdEncoding.EncodeToString(nonce[:])
	req.Header.Set("Upgrade", "websocket")
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Sec-WebSocket-Version", "13")
	req.Header.Set("Sec-WebSocket-Key", challenge)
	// The system roots and the relay's own name decide. The user's proxy
	// applies as in main, and a redirect is not followed.
	tr := &http.Transport{Proxy: http.ProxyFromEnvironment, MaxResponseHeaderBytes: 16384}
	defer tr.CloseIdleConnections()
	res, err := tr.RoundTrip(req)
	if err != nil {
		if !report {
			return nil
		}
		if ctx.Err() == nil {
			c.fail(relayFault(u, err))
		}
		return nil
	}
	socket, ok := res.Body.(io.ReadWriteCloser)
	accept := sha1.Sum([]byte(challenge + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	fault := ""
	switch {
	case !ok || res.StatusCode != 101 || res.Header.Get("Upgrade") == "" || !strings.EqualFold(res.Header.Get("Connection"), "upgrade"):
		fault = "Unexpected server response: " + strconv.Itoa(res.StatusCode)
	case !strings.EqualFold(res.Header.Get("Upgrade"), "websocket"):
		fault = "Invalid Upgrade header"
	case len(res.Header.Values("Sec-WebSocket-Accept")) != 1 || res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(accept[:]):
		fault = "Invalid Sec-WebSocket-Accept header"
	case res.Header.Get("Sec-WebSocket-Protocol") != "":
		fault = "Server sent a subprotocol but none was requested"
	case res.Header.Get("Sec-WebSocket-Extensions") != "":
		fault = "Server indicated an extension that was not requested"
	}
	if fault != "" && report {
		c.fail(fault)
	}
	if fault != "" || !controlAllowed(c.policy) || ctx.Err() != nil {
		res.Body.Close()
		return nil
	}
	return socket
}

func (c *relayControl) session(ctx context.Context, key *ecdsa.PrivateKey, version string, clients *relayClients) bool {
	socket := c.upgrade(ctx, key, version, "")
	if socket == nil {
		return false
	}
	defer socket.Close()
	c.set("connected")
	start := time.Now()
	stop := context.AfterFunc(ctx, func() { socket.Close() })
	defer stop()
	frames := make(chan controlFrame)
	done := make(chan struct{})
	defer close(done)
	reader := newRelayReader(socket)
	go func() {
		defer close(frames)
		for {
			f, err := reader.next()
			if err != nil {
				return
			}
			select {
			case frames <- f:
			case <-done:
				return
			}
		}
	}()
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	await := false
	for {
		select {
		case <-ctx.Done():
			return false
		case <-tick.C:
			if await || !writeControlFrame(socket, 9, nil) {
				c.closed(1006, "")
				return false
			}
			await = true
		case f, ok := <-frames:
			if !ok {
				c.closed(1006, "")
				return time.Since(start) >= 30*time.Second
			}
			switch f.op {
			case 1, 8:
				code, reason := 0, ""
				if f.op == 1 {
					var message struct {
						Type   string
						Code   *int
						Reason json.RawMessage
					}
					if json.Unmarshal(f.body, &message) != nil {
						continue
					}
					if message.Type != "relay-retire" || message.Code == nil {
						if c.encryption != nil {
							c.announce(ctx, key, version, clients, f.body)
						}
						continue
					}
					code = *message.Code
					json.Unmarshal(message.Reason, &reason)
				} else {
					code, reason = closeWords(f.body)
				}
				c.closed(code, reason)
				if code == 4001 {
					control.Lock()
					c.previous, c.replaced = c.replaced, time.Now()
					control.Unlock()
				}
				return time.Since(start) >= 30*time.Second
			case 9:
				if !writeControlFrame(socket, 10, f.body) {
					c.closed(1006, "")
					return false
				}
			case 10:
				await = false
			}
		}
	}
}

type controlFrame struct {
	op   byte
	body []byte
}

func readControlFrame(r io.Reader) (controlFrame, error) {
	var h [2]byte
	var frame controlFrame
	if _, err := io.ReadFull(r, h[:]); err != nil {
		return frame, err
	}
	frame.op = h[0] & 15
	n := int(h[1])
	if h[0]&0xf0 != 0x80 || n >= 127 || (frame.op != 1 && frame.op != 2 && frame.op != 8 && frame.op != 9 && frame.op != 10) ||
		(frame.op >= 8 && n > 125) {
		return frame, errors.New("invalid or closed control frame")
	}
	if n == 126 {
		if _, err := io.ReadFull(r, h[:]); err != nil {
			return frame, err
		}
		n = int(binary.BigEndian.Uint16(h[:]))
		if n < 126 {
			return frame, badPush
		}
	}
	frame.body = make([]byte, n)
	_, err := io.ReadFull(r, frame.body)
	return frame, err
}

// A full encrypted message is a little over 64 KiB.
func writeControlFrame(w io.Writer, op byte, data []byte) bool {
	if len(data) > relayMessageMax {
		return false
	}
	frame := socketFrame(op, data)
	n, err := w.Write(frame)
	return err == nil && n == len(frame)
}
