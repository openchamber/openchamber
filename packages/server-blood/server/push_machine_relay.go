package main

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"encoding/json/jsontext"
	"io"
	"net/url"
	"strings"
	"sync"
	"time"
)

// An explicit machine operation owns its channel. Check the application
// identity inside the encrypted channel before sending a secret on it.
func machineRelay(in relayFrame) ([]byte, error) {
	return machineRelayRun(context.Background(), in, nil)
}

func machineRelayRun(parent context.Context, in relayFrame, stream *machineEvents) ([]byte, error) {
	var request struct {
		Route struct {
			RelayURL, ServerID string
			HostEncPubJwk      map[string]string
		}
		Method, Path, Token, Directory string
		Data                           json.RawMessage
	}
	if !controlAllowed(in.Content) || !jsontext.Value(in.Body).IsValid() || json.Unmarshal(in.Body, &request) != nil {
		return nil, badPush
	}
	route := request.Route
	u, err := controlURL(route.RelayURL)
	if err != nil || u.Scheme != "wss" || len(projectDecode(route.ServerID)) != 32 || in.ServerID == "" {
		return nil, badPush
	}
	peer, err := ecdh.P256().NewPublicKey(projectPoint(route.HostEncPubJwk))
	if err != nil {
		return nil, err
	}
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	secret, err := key.ECDH(peer)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, 16)
	rand.Read(nonce)
	channel, err := relayChannel(secret, nonce)
	if err != nil {
		return nil, err
	}
	channel.in, channel.out = channel.out, channel.in
	point := key.PublicKey().Bytes()
	hello, _ := json.Marshal(map[string]any{"v": 1, "t": "hello", "nonce": url64.EncodeToString(nonce),
		"clientPubJwk": map[string]string{"crv": "P-256", "kty": "EC", "x": url64.EncodeToString(point[1:33]), "y": url64.EncodeToString(point[33:])}})
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	deadline := time.AfterFunc(5*time.Second, cancel)
	defer deadline.Stop()
	q := u.Query()
	q.Set("role", "client")
	q.Set("serverId", route.ServerID)
	q.Set("v", "1")
	u.Scheme, u.RawQuery = "https", q.Encode()
	c := relayControl{policy: in.Content}
	socket := c.dial(ctx, u, false)
	if socket == nil {
		return nil, badPush
	}
	defer socket.Close()
	stop := context.AfterFunc(ctx, func() { socket.Close() })
	defer stop()
	if !writeControlFrame(socket, 1, hello) {
		return nil, badPush
	}
	frame, err := readControlFrame(socket)
	var ready struct {
		V int
		T string
	}
	if err != nil || frame.op != 1 || json.Unmarshal(frame.body, &ready) != nil || ready.V != 1 || ready.T != "ready" {
		return nil, badPush
	}
	status, health := channel.request(socket, 1, "GET", "/health", "", "", nil)
	var identity struct{ ServerID string }
	if status != 200 || json.Unmarshal(health, &identity) != nil || identity.ServerID != in.ServerID || !controlAllowed(in.Content) {
		return nil, badPush
	}
	if stream != nil {
		if !deadline.Stop() || ctx.Err() != nil || len(request.Token) != 53 || !strings.HasPrefix(request.Token, "oc_client_") {
			return nil, badPush
		}
		if request.Path != "/api/event" && request.Path != machineControlPath {
			return nil, badPush
		}
		return nil, stream.run(ctx, cancel, channel, socket, request.Path, request.Token, in.Content)
	}
	if path, _, _ := strings.Cut(request.Path, "?"); request.Method != "GET" {
		if known, _ := relaySessionPath(request.Method, path); known {
			deadline.Reset(relaySessionWait)
		}
	}
	status, data := channel.request(socket, 2, request.Method, request.Path, request.Token, request.Directory, request.Data)
	if status == 0 || !controlAllowed(in.Content) {
		return nil, badPush
	}
	return json.Marshal(map[string]any{"status": status, "data": json.RawMessage(data)})
}

// Each subscription owns one authenticated channel. Only the opaque handle
// crosses the bridge after opening; closing it also interrupts a blocked read.
type machineEvents struct {
	cancel context.CancelFunc
	chunks chan []byte
	server string
}

var machineStreams = struct {
	sync.Mutex
	active map[string]*machineEvents
}{active: make(map[string]*machineEvents)}

func machineEventsCall(in relayFrame) ([]byte, error) {
	machineStreams.Lock()
	defer machineStreams.Unlock()
	if in.Op == "machine-events-open" {
		if len(machineStreams.active) >= 64 || in.ServerID == "" || !controlAllowed(in.Content) {
			return nil, badPush
		}
		var handle [24]byte
		rand.Read(handle[:])
		id := url64.EncodeToString(handle[:])
		ctx, cancel := context.WithCancel(context.Background())
		stream := &machineEvents{cancel, make(chan []byte, 16), in.ServerID}
		machineStreams.active[id] = stream
		go func() {
			defer cancel()
			defer close(stream.chunks)
			_, _ = machineRelayRun(ctx, in, stream)
		}()
		return json.Marshal(map[string]string{"id": id})
	}
	stream := machineStreams.active[in.Key]
	if stream == nil || stream.server != in.ServerID {
		return nil, badPush
	}
	if in.Op == "machine-events-close" {
		delete(machineStreams.active, in.Key)
		stream.cancel()
		return []byte(`{}`), nil
	}
	select {
	case data, ok := <-stream.chunks:
		if !ok {
			return nil, badPush
		}
		return json.Marshal(map[string][]byte{"data": data})
	default:
		return []byte(`{}`), nil
	}
}

func (s *machineEvents) run(ctx context.Context, cancel context.CancelFunc, ch *eventChannel, socket io.ReadWriter, path, token, policy string) error {
	const id = 2
	headers := map[string]string{"authorization": "Bearer " + token, "accept": "text/event-stream"}
	if path != machineControlPath {
		headers["x-openchamber-deltas"] = "visible"
	}
	head, _ := json.Marshal(map[string]any{"method": "GET", "path": path, "query": "origin=own", "hasBody": false, "headers": headers})
	timer := time.AfterFunc(5*time.Second, cancel)
	defer timer.Stop()
	if !ch.send(socket, eventRequest, id, head) || !ch.send(socket, eventEnd, id, nil) {
		return badPush
	}
	opened := false
	ping := time.Now().Add(25 * time.Second)
	for ctx.Err() == nil {
		frame, err := readControlFrame(socket)
		if err != nil || !controlAllowed(policy) {
			return badPush
		}
		if frame.op == 9 && writeControlFrame(socket, 10, frame.body) {
			continue
		}
		if frame.op != 2 {
			return badPush
		}
		raw, err := ch.open(frame.body)
		if err != nil || binary.BigEndian.Uint32(raw[1:5]) != id {
			return badPush
		}
		switch raw[0] {
		case eventResponse:
			var response struct {
				Status  int
				Headers map[string]string
			}
			if opened || json.Unmarshal(raw[5:], &response) != nil || response.Status != 200 ||
				strings.Split(response.Headers["content-type"], ";")[0] != "text/event-stream" {
				return badPush
			}
			opened = true
			timer.Reset(45 * time.Second)
		case eventBody:
			if !opened {
				return badPush
			}
			select {
			case s.chunks <- raw[5:]:
			case <-ctx.Done():
				return ctx.Err()
			}
			timer.Reset(45 * time.Second)
			if time.Now().After(ping) {
				if !ch.send(socket, eventPing, id, nil) {
					return badPush
				}
				ping = time.Now().Add(25 * time.Second)
			}
		case eventPong:
			if !opened {
				return badPush
			}
		default:
			return badPush
		}
	}
	return ctx.Err()
}

const (
	relayWatchPath     = "/api/experimental/fs/watch"
	relayWaitsPath     = "/api/extension-waits"
	machineControlPath = "/api/openchamber/events"
)

// A hub reads this machine's waits or stops those of one session. Blood
// checks the token and the session again.
func relayWaits(head relayRequest) bool {
	auth := head.Headers["authorization"]
	if head.HasBody || !strings.HasPrefix(auth, "Bearer oc_client_") || len(auth) != 60 {
		return false
	}
	for name := range head.Headers {
		switch name {
		case "authorization", "accept", "x-openchamber-tunnel-accept-encoding":
		default:
			return false
		}
	}
	if head.Path == relayWaitsPath {
		return head.Method == "GET" && head.Query == ""
	}
	id, ok := strings.CutPrefix(head.Path, relayWaitsPath+"/sessions/")
	query, err := url.ParseQuery(head.Query)
	if !ok || head.Method != "DELETE" || err != nil || strings.ContainsAny(head.Query, "#?\r\n") ||
		len(query) > 1 || len(query["waitId"]) != len(query) || !strings.HasPrefix(id, "ses_") {
		return false
	}
	return strings.IndexFunc(id, func(r rune) bool {
		return r != '_' && r != '-' && (r < '0' || r > '9') && (r < 'A' || r > 'Z') && (r < 'a' || r > 'z')
	}) < 0
}

// Only transport the project views served by node_background_allowed.
// The receiving hub checks the decoded directory against its own grants.
func relayBackground(head relayRequest) bool {
	h := head.Headers
	auth := h["authorization"]
	if !strings.HasPrefix(auth, "Bearer oc_client_") || len(auth) != 60 {
		return false
	}
	watch := head.Path == relayWatchPath
	if watch != head.HasBody || (watch && (head.Method != "POST" && head.Method != "DELETE" || h["content-type"] != "application/json")) ||
		(!watch && head.Method != "GET") {
		return false
	}
	for k := range h {
		switch k {
		case "authorization", "accept", "x-openchamber-tunnel-accept-encoding", "x-opencode-directory", "x-opencode-directory-encoding":
		case "content-type":
			if !watch {
				return false
			}
		default:
			return false
		}
	}
	dir, present := h["x-opencode-directory"]
	encoding, encoded := h["x-opencode-directory-encoding"]
	quota := head.Path == "/api/quota/providers" || head.Path == "/api/quota/extensions"
	if !present {
		return !encoded && head.Query == "" && (quota || head.Path == "/api/message-queue")
	}
	root, err := url.PathUnescape(dir)
	if quota || encoding != "uri" || err != nil || root == "" || strings.ContainsAny(root, "\x00\r\n") {
		return false
	}
	query, err := url.ParseQuery(head.Query)
	if err != nil || strings.ContainsAny(head.Query, "#?\r\n") {
		return false
	}
	for key, values := range query {
		if len(values) != 1 && key != "name" {
			return false
		}
		switch key {
		case "directory":
			if values[0] != root {
				return false
			}
		case "path":
			if head.Path != "/api/git/file-diff" && !(head.Path == "/api/fs/git-dirs" && values[0] == root) {
				return false
			}
		case "context", "staged":
			if head.Path != "/api/git/file-diff" {
				return false
			}
		case "name":
			if head.Path != "/api/config/command-configs" {
				return false
			}
		default:
			return false
		}
	}
	switch head.Path {
	case relayWatchPath:
		return head.Query == ""
	case "/api/git/file-diff", "/api/fs/git-dirs":
		return query.Get("path") != ""
	case "/api/config/command-configs", "/api/config/machine-mcp", "/api/git/branches", "/api/message-queue", "/api/source-control/binding":
		return true
	}
	name, ok := strings.CutPrefix(head.Path, "/api/config/agents/")
	if !ok {
		command, found := strings.CutPrefix(head.Path, "/api/config/commands/")
		name, ok = strings.CutSuffix(command, "/config")
		if !found || !ok {
			return false
		}
	}
	part, err := url.PathUnescape(name)
	return err == nil && part != "" && part != "." && part != ".." && !strings.ContainsAny(part, "/\\?#\x00\r\n")
}

func (ch *eventChannel) request(socket io.ReadWriter, id uint32, method, path, token, directory string, body []byte) (int, []byte) {
	headers := map[string]string{"accept": "application/json"}
	path, query, _ := strings.Cut(path, "?")
	if directory != "" {
		headers["x-opencode-directory"] = directory
		headers["x-opencode-directory-encoding"] = "uri"
	}
	if token != "" {
		headers["authorization"] = "Bearer " + token
	}
	if len(body) != 0 {
		headers["content-type"] = "application/json"
	}
	head, _ := json.Marshal(map[string]any{"method": method, "path": path, "headers": headers, "query": query, "hasBody": len(body) != 0})
	parsed, ok := machineRequest(head)
	if (!ok && !pairingRequest(head)) || len(body) > parsed.bodyLimit() {
		return 0, nil
	}
	if !ch.send(socket, eventRequest, id, head) {
		return 0, nil
	}
	for len(body) > 0 {
		n := min(len(body), 32768)
		if !ch.send(socket, eventBody, id, body[:n]) {
			return 0, nil
		}
		body = body[n:]
	}
	if !ch.send(socket, eventEnd, id, nil) {
		return 0, nil
	}
	var response struct{ Status int }
	var data []byte
	for len(data) <= 1048576 {
		frame, err := readControlFrame(socket)
		if err == nil && frame.op == 9 && writeControlFrame(socket, 10, frame.body) {
			continue
		}
		if err != nil || frame.op != 2 {
			break
		}
		raw, err := ch.open(frame.body)
		if err != nil || binary.BigEndian.Uint32(raw[1:5]) != id {
			break
		}
		switch raw[0] {
		case eventResponse:
			if response.Status != 0 || json.Unmarshal(raw[5:], &response) != nil || response.Status < 200 || response.Status > 599 {
				return 0, nil
			}
		case eventBody:
			if response.Status == 0 {
				return 0, nil
			}
			data = append(data, raw[5:]...)
		case eventEnd:
			if response.Status == 204 && len(data) == 0 && (path == relayWatchPath || relaySession(parsed)) {
				return 204, nil
			}
			if !jsontext.Value(data).IsValid() {
				return 0, nil
			}
			return response.Status, data
		default:
			return 0, nil
		}
	}
	return 0, nil
}
