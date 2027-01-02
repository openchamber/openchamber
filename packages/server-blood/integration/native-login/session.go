package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Installed by account-activation. The callback owns channel admission,
// policy, and registration with accountActivate. Never infer permission here.
var loginActivated func(*loginSession) (func(), bool)

type loginSession struct {
	b              accountBinding
	profile, token string
	devices        []string
	members        map[string]struct{ Enc, Sign []byte }
	directory      []pageMember
	space          loginSpace
	ctx            context.Context
	confirmed      int64
	cancel         context.CancelFunc
	snapshot       loginFiles
	mu             sync.Mutex
	enc            *ecdh.PrivateKey
	sign           *ecdsa.PrivateKey
	id, adk        []byte
	previous       [][]byte
	head           pageSignedHead
	channel        *loginChannel
	// Ask for the next session while this one is valid. Never extends it.
	renew atomic.Bool
	// Activation failed because the service could not be reached.
	outage      bool
	localConfig string
}

const loginWindowMS = int64(7 * 24 * time.Hour / time.Millisecond)

func (s *loginSession) arm(confirmed int64) {
	s.confirmed = confirmed
	// Web includes the last millisecond. Cancellation also stops in-flight IO.
	s.ctx, s.cancel = context.WithDeadline(context.Background(), time.UnixMilli(confirmed+loginWindowMS+1))
	context.AfterFunc(s.ctx, s.Lock)
}

func (s *loginSession) Binding() accountBinding { return s.b }
func (s *loginSession) Done() <-chan struct{}   { return s.ctx.Done() }
func (s *loginSession) inWindow(now int64) bool {
	return s.ctx.Err() == nil && now >= s.confirmed && now-s.confirmed <= loginWindowMS
}
func (s *loginSession) Current() bool {
	if !s.inWindow(parityNow().UnixMilli()) || !s.snapshot.current() {
		s.Lock()
		return false
	}
	return s.ctx.Err() == nil
}
func (s *loginSession) Lock() {
	s.cancel()
	s.mu.Lock()
	defer s.mu.Unlock()
	clear(s.adk)
	for _, key := range s.previous {
		clear(key)
	}
	clear(s.previous)
	clear(s.id)
	s.enc, s.sign = nil, nil
}
func (s *loginSession) LiveDevices() []string {
	if !s.Current() {
		return nil
	}
	return slices.Clone(s.devices)
}
func (s *loginSession) ClientSigningKey(device string) ([]byte, string, bool) {
	m, ok := s.members[device]
	if !ok || !slices.Contains(s.LiveDevices(), device) {
		return nil, "", false
	}
	return bytes.Clone(m.Sign), s.b.Machine, true
}
func (s *loginSession) Sign(message []byte) ([]byte, bool) {
	if !s.Current() {
		return nil, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sign == nil {
		return nil, false
	}
	raw := loginSignature(s.sign, message)
	return raw, len(raw) == 64 && s.ctx.Err() == nil
}
func (s *loginSession) Derive(raw []byte) ([]byte, bool) {
	peer, err := ecdh.P256().NewPublicKey(raw)
	if err != nil || !s.Current() {
		return nil, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.enc == nil {
		return nil, false
	}
	data, err := s.enc.ECDH(peer)
	if err != nil || s.ctx.Err() != nil {
		clear(data)
		return nil, false
	}
	return data, true
}
func (s *loginSession) EncryptionPublic() ([]byte, bool) {
	if !s.Current() {
		return nil, false
	}
	return bytes.Clone(s.members[s.b.Device].Enc), true
}

// Only a live member with a verified successor keyring can read the prior
// generation. Never use this for writes or replaying a pending journal.
func (s *loginSession) previousSyncKey(generation uint32) []byte {
	if !s.Current() || generation == 0 || generation >= s.space.Generation {
		return nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil {
		return nil
	}
	if int(generation) > len(s.previous) {
		return nil
	}
	return bytes.Clone(s.previous[generation-1])
}

func (s *loginSession) SyncMaterial() ([]byte, []byte, uint32, bool) {
	if !s.Current() {
		return nil, nil, 0, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.ctx.Err() != nil {
		return nil, nil, 0, false
	}
	return bytes.Clone(s.id), bytes.Clone(s.adk), s.space.Generation, true
}
func (s *loginSession) SyncKey() ([]byte, bool) {
	id, key, _, ok := s.SyncMaterial()
	clear(id)
	return key, ok
}
func (s *loginSession) Request(ctx context.Context, method, path string, body []byte) (int, []byte, error) {
	if !s.Current() {
		return 0, nil, accountUnavailable
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(s.ctx, cancel)
	defer stop()
	code, data, err := loginHTTP(ctx, s.b.API, s.token, method, path, body)
	if code == 401 || !s.Current() {
		s.Lock()
		clear(data)
		return 0, nil, accountUnavailable
	}
	return code, data, err
}

// An authenticated channel that nobody reads yet. A message that arrives
// before activation stays buffered and ends the lease at the first read.
type loginChannel struct {
	res  *http.Response
	stop func()
}

// The status is 0 when the service did not answer.
func loginDial(parent context.Context, api, token string) (*loginChannel, int) {
	return loginDialWithin(parent, api, token, 5*time.Second)
}

func loginDialWithin(parent context.Context, api, token string, limit time.Duration) (*loginChannel, int) {
	ctx, cancel := context.WithCancel(parent)
	timeout := time.AfterFunc(limit, cancel)
	defer timeout.Stop()
	req, err := http.NewRequestWithContext(ctx, "GET", api+"/v1/account/channel", nil)
	if err != nil {
		cancel()
		return nil, 0
	}
	key := base64.StdEncoding.EncodeToString(pageRandom(16))
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("User-Agent", "") // ws names none
	req.Header.Set("Upgrade", "websocket")
	req.Header.Set("Sec-WebSocket-Version", "13")
	req.Header.Set("Sec-WebSocket-Key", key)
	req.Header.Set("Sec-WebSocket-Protocol", "openchamber.channel, token."+token)
	client, ok := loginClientFor()
	if !ok {
		cancel()
		return nil, 0
	}
	// A whole-request limit would wrap the body, and the socket could not be
	// written to. The dial above has its own.
	lasting := *client
	lasting.Timeout = 0
	res, err := lasting.Do(req)
	if err != nil {
		cancel()
		return nil, 0
	}
	stop := sync.OnceFunc(func() { cancel(); res.Body.Close() })
	challenge := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	if !timeout.Stop() || res.StatusCode != 101 || !strings.EqualFold(res.Header.Get("Connection"), "upgrade") ||
		!strings.EqualFold(res.Header.Get("Upgrade"), "websocket") ||
		res.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(challenge[:]) ||
		res.Header.Get("Sec-WebSocket-Protocol") != "openchamber.channel" || ctx.Err() != nil {
		stop()
		return nil, res.StatusCode
	}
	return &loginChannel{res, stop}, res.StatusCode
}

// Read until something could change access. A ping is answered and says
// nothing about it. A sync notice asks for a renewal while the lease holds, as
// in Web. Any other message, frame or loss returns, and the lease ends.
func (c *loginChannel) listen(notice func()) {
	peer, ok := c.res.Body.(io.Writer)
	in := bufio.NewReader(c.res.Body)
	var head [4]byte
	for ok {
		if _, err := io.ReadFull(in, head[:2]); err != nil {
			return
		}
		// The service never masks, and nothing negotiated an extension.
		kind, size := head[0], int(head[1])
		if size == 126 && kind == 0x81 {
			if _, err := io.ReadFull(in, head[2:]); err != nil {
				return
			}
			size = int(head[2])<<8 | int(head[3])
		} else if size > 125 {
			return
		}
		if kind != 0x81 && kind != 0x89 || size > 4096 {
			return
		}
		data := make([]byte, size)
		if _, err := io.ReadFull(in, data); err != nil {
			return
		}
		if kind == 0x81 {
			var message struct{ T, Namespace string }
			if !loginUnique(data) || json.Unmarshal(data, &message) != nil || message.T != "sync" || message.Namespace == "" {
				return
			}
			notice()
			continue
		}
		mask := pageRandom(4)
		frame := append([]byte{0x8a, 0x80 | byte(size)}, mask...)
		for i, b := range data {
			frame = append(frame, b^mask[i%4])
		}
		if _, err := peer.Write(frame); err != nil {
			return
		}
	}
}

// The resolved proxy of the account call in progress. Empty means direct.
var loginProxy atomic.Pointer[string]

func setLoginProxy(proxy string) { loginProxy.Store(&proxy) }

var loginAgent atomic.Pointer[string]

// The account service sees the version of this server in every request.
func setLoginVersion(version string) {
	if agent := "OpenChamber/" + version; version != "" {
		loginAgent.Store(&agent)
	}
}

func currentLoginProxy() string {
	if value := loginProxy.Load(); value != nil {
		return *value
	}
	return ""
}

// Kept as a variable so tests can supply their own TLS roots and dialer.
var loginClient = &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{DisableCompression: true},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

// A proxy that cannot be used returns false and never connects directly.
func loginClientFor() (*http.Client, bool) { return loginClientVia(currentLoginProxy()) }

func loginClientVia(proxy string) (*http.Client, bool) {
	via, ok := outboundProxyURL(proxy)
	if !ok {
		return nil, false
	}
	if via == nil {
		return loginClient, true
	}
	if loginClient == nil {
		return nil, false
	}
	var base *http.Transport
	if loginClient.Transport == nil {
		base = http.DefaultTransport.(*http.Transport)
	} else {
		base, ok = loginClient.Transport.(*http.Transport)
		if !ok {
			return nil, false
		}
	}
	tr := base.Clone()
	tr.Proxy = http.ProxyURL(via)
	client := *loginClient
	client.Transport = tr
	return &client, true
}

func loginHTTP(ctx context.Context, api, token, method, path string, body []byte) (int, []byte, error) {
	u, err := url.ParseRequestURI(path)
	if err != nil || u.IsAbs() || !strings.HasPrefix(u.Path, "/v1/") || strings.Contains(u.Path, "..") || strings.ContainsAny(u.Path, "\\\x00") {
		return 0, nil, accountUnavailable
	}
	kind := "application/json"
	if u.Path == "/v1/sync/blobs" {
		kind = "application/octet-stream"
	}
	return loginSend(ctx, api, token, method, path, body, kind)
}

// The deadline of the context alone ends such a request.
type loginPatient struct{}

func loginSend(ctx context.Context, origin, token, method, path string, body []byte, kind string) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, origin+path, bytes.NewReader(body))
	if err != nil {
		return 0, nil, accountUnavailable
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if len(body) > 0 {
		req.Header.Set("Content-Type", kind)
	}
	req.Header.Set("Accept", "application/json")
	if agent := loginAgent.Load(); agent != nil {
		req.Header.Set("User-Agent", *agent)
	}
	client, ok := loginClientFor()
	if !ok {
		return 0, nil, accountUnavailable
	}
	if ctx.Value(loginPatient{}) != nil {
		patient := *client
		patient.Timeout = 0
		client = &patient
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, accountUnavailable
	}
	defer resp.Body.Close()
	// A truncated error body cannot turn an explicit denial into an outage.
	if (path == "/v1/instances/heartbeat" || path == "/v1/account") && resp.StatusCode != 200 {
		return resp.StatusCode, nil, nil
	}
	max := int64(64 << 20)
	raw, err := io.ReadAll(io.LimitReader(resp.Body, max+1))
	if err != nil || int64(len(raw)) > max {
		clear(raw)
		return 0, nil, accountUnavailable
	}
	return resp.StatusCode, raw, nil
}
