// One loopback listener per way to another machine: its address on the local
// network, HTTPS, SSH or the relay. Blood speaks plain HTTP to the listener,
// and a request leaves only after the machine named itself on that connection.
package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	bridgeHeader   = "X-Openchamber-Bridge"
	bridgeCheck    = "X-Openchamber-Bridge-Check"
	bridgeFailed   = 599
	bridgeMax      = 512
	bridgeIdle     = 4 * time.Second
	identityWait   = 15 * time.Second
	identityMax    = 64 << 10
	plainOnlyLocal = "Over plain http the hub talks only to an address on your own network"
)

// The codes and texts are the ones a person sees beside the machine.
type machineError struct {
	Code  string `json:"code"`
	Error string `json:"error"`
}

// Marks a caller that wants to hear why a request failed.
type bridgeTold struct{}

type bridgeChecked struct{}

type machineFailure struct{ machineError }

func (e *machineFailure) Error() string { return e.machineError.Error }

func machineFailed(code, text string) error { return &machineFailure{machineError{code, text}} }

type bridgeRoute struct {
	Kind          string
	URL           string
	Headers       map[string]string
	Args          []string
	Host          string
	RelayURL      string
	ServerID      string
	HostEncPubJwk map[string]string
}

type machineBridge struct {
	route     bridgeRoute
	server    string
	policy    string
	authority string
	secure    bool
	port      int
	sessions  tls.ClientSessionCache
	asked     time.Time
	serving   *http.Server

	mu     sync.Mutex
	tokens [][32]byte
}

var bridges = struct {
	sync.Mutex
	pass string
	open map[string]*machineBridge
}{open: make(map[string]*machineBridge)}

func machineBridgeCall(in relayFrame) ([]byte, error) {
	switch in.Op {
	case "machine-run":
		return machineRun(in)
	case "machine-key":
		return machineKey(in)
	case "machine-cut":
		var gone struct{ ID string }
		if json.Unmarshal(in.Body, &gone) != nil || gone.ID == "" {
			return nil, badPush
		}
		machineCut(gone.ID)
		return []byte(`{}`), nil
	case "machine-addresses":
		return json.Marshal(map[string]any{"url": machineLanURL(), "addresses": machineAddresses()})
	}
	var request struct{ Route bridgeRoute }
	if !controlAllowed(in.Content) || json.Unmarshal(in.Body, &request) != nil {
		return nil, badPush
	}
	route := request.Route
	switch in.Op {
	case "machine-choose":
		return machineChoose(in)
	case "machine-wake", "machine-retire":
		tunnelRetire(route, in.Op == "machine-wake")
		if in.Op == "machine-retire" {
			bridgeRetire(route)
		}
		return []byte(`{}`), nil
	}
	b, pass, err := bridgeFor(route, in.ServerID, in.Content, in.Message, in.Key)
	if err != nil {
		var known *machineFailure
		if errors.As(err, &known) {
			return json.Marshal(known.machineError)
		}
		return nil, err
	}
	return json.Marshal(map[string]any{"port": b.port, "pass": pass})
}

func bridgeFor(route bridgeRoute, server, policy, version, token string) (*machineBridge, string, error) {
	named, _ := json.Marshal([]any{route, server, policy})
	bridges.Lock()
	defer bridges.Unlock()
	if bridges.pass == "" {
		bridges.pass = rand.Text()
	}
	b := bridges.open[string(named)]
	if b == nil {
		if len(bridges.open) >= bridgeMax {
			bridgeDrop()
		}
		b = &machineBridge{route: route, server: server, policy: policy, sessions: tls.NewLRUClientSessionCache(1)}
		if err := b.listen(version); err != nil {
			return nil, "", err
		}
		bridges.open[string(named)] = b
	}
	b.asked = time.Now()
	if token != "" {
		b.accept(token)
	}
	return b, bridges.pass, nil
}

// A machine that was removed ends whatever it still sends.
func bridgeRetire(route bridgeRoute) {
	gone, _ := json.Marshal(route)
	bridges.Lock()
	defer bridges.Unlock()
	for name, b := range bridges.open {
		if own, _ := json.Marshal(b.route); bytes.Equal(own, gone) {
			b.serving.Close()
			delete(bridges.open, name)
		}
	}
}

// Every address a machine ever had keeps a listener, so the one nobody asked
// for the longest makes room.
func bridgeDrop() {
	oldest := ""
	for name, b := range bridges.open {
		if oldest == "" || b.asked.Before(bridges.open[oldest].asked) {
			oldest = name
		}
	}
	bridges.open[oldest].serving.Close()
	delete(bridges.open, oldest)
}

func (b *machineBridge) listen(version string) error {
	var carrier http.RoundTripper
	b.authority = b.route.Host
	switch b.route.Kind {
	case "direct":
		u, err := url.Parse(b.route.URL)
		if err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Hostname() == "" {
			return machineFailed("invalid_url", "Use an address such as http://192.168.1.20:3000")
		}
		b.secure = u.Scheme == "https"
		if addr, err := netip.ParseAddr(u.Hostname()); err == nil && !b.secure && !machineNear(addr) {
			return machineFailed("https_required", plainOnlyLocal)
		}
		b.authority = u.Host
	case "ssh":
		if len(b.route.Args) == 0 || b.authority == "" {
			return badPush
		}
	case "relay":
		tunnel, err := newMachineTunnel(b.route, b.policy, version)
		if err != nil {
			return err
		}
		b.authority, carrier = tunnel.address.Host, tunnel
	default:
		return badPush
	}
	if carrier == nil {
		carrier = &http.Transport{DialContext: b.dial, DisableCompression: true, IdleConnTimeout: bridgeIdle,
			MaxIdleConnsPerHost: 8, MaxResponseHeaderBytes: 65536}
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	b.port = listener.Addr().(*net.TCPAddr).Port
	quiet := log.New(io.Discard, "", 0)
	proxy := &httputil.ReverseProxy{Transport: carrier, FlushInterval: -1, ErrorLog: quiet, Rewrite: b.rewrite,
		ModifyResponse: func(res *http.Response) error {
			res.Header.Del(bridgeHeader)
			if res.StatusCode == 401 && res.Request.Context().Value(bridgeChecked{}) != nil {
				return b.refused(carrier, res)
			}
			return nil
		}, ErrorHandler: b.failed}
	server := &http.Server{ErrorLog: quiet, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: time.Minute,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !b.known(r) {
				http.Error(w, "Unauthorized", 401)
				return
			}
			checked := r.Header.Get(bridgeCheck) != ""
			if r.Header.Get(bridgeHeader) != "" || checked {
				r = r.WithContext(context.WithValue(r.Context(), bridgeTold{}, true))
			}
			if checked {
				r = r.WithContext(context.WithValue(r.Context(), bridgeChecked{}, true))
			}
			// An answer that names no type keeps none.
			w.Header()["Content-Type"] = nil
			proxy.ServeHTTP(w, r)
		})}
	b.serving = server
	go server.Serve(listener)
	return nil
}

// Another program of this computer can find the port. It gets no further than
// the machine's public health answer without a key of that machine.
func (b *machineBridge) known(r *http.Request) bool {
	bridges.Lock()
	pass := bridges.pass
	bridges.Unlock()
	if given := r.Header.Get(bridgeHeader); given != "" {
		return subtle.ConstantTimeCompare([]byte(given), []byte(pass)) == 1
	}
	if r.Method == "GET" && r.URL.Path == "/health" && r.Header.Get("Origin") == "" {
		return true
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok {
		return false
	}
	sum := sha256.Sum256([]byte(token))
	b.mu.Lock()
	defer b.mu.Unlock()
	for _, known := range b.tokens {
		if subtle.ConstantTimeCompare(known[:], sum[:]) == 1 {
			return true
		}
	}
	return false
}

// A renewed key replaces the older ones shortly after.
func (b *machineBridge) accept(token string) {
	sum := sha256.Sum256([]byte(token))
	b.mu.Lock()
	defer b.mu.Unlock()
	for i, known := range b.tokens {
		if known == sum {
			b.tokens = append(append(b.tokens[:i:i], b.tokens[i+1:]...), sum)
			return
		}
	}
	b.tokens = append(b.tokens, sum)
	if len(b.tokens) > 2 {
		b.tokens = b.tokens[1:]
	}
}

func (b *machineBridge) rewrite(p *httputil.ProxyRequest) {
	p.Out.URL.Scheme, p.Out.URL.Host, p.Out.Host = "http", b.authority, b.authority
	if b.secure || b.route.Kind != "direct" {
		// The transport dials by itself, so the name only keys its pool.
		p.Out.URL.Host = "machine"
	}
	p.Out.URL.RawQuery = p.In.URL.RawQuery
	h := p.Out.Header
	h.Del(bridgeHeader)
	h.Del(bridgeCheck)
	// A window's own request goes on as it came.
	if p.In.Context().Value(bridgeChecked{}) == nil {
		if h.Get("Accept") == "*/*" {
			h.Del("Accept")
		}
		h["User-Agent"] = nil
	} else if agent := h.Get("User-Agent"); agent == "" || agent == "blood" {
		// The second is this server itself, not the window.
		h["User-Agent"] = nil
	}
	if h.Get("Origin") != "" {
		// A terminal says it comes from the machine itself, whose address only the bridge knows.
		h.Set("Origin", map[bool]string{true: "https://", false: "http://"}[b.secure]+b.authority)
	}
	h.Set("Accept-Encoding", "identity")
	for name, value := range b.route.Headers {
		if h.Get(name) == "" {
			h.Set(name, value)
		}
	}
}

// A window's request can be turned away by the machine for its own reasons, or
// because the machine no longer knows this computer. Only the second is about
// the key, and passed on as it is, it would sign the person out here.
func (b *machineBridge) refused(carrier http.RoundTripper, res *http.Response) error {
	from := res.Request
	ctx, cancel := context.WithTimeout(from.Context(), 15*time.Second)
	defer cancel()
	ask, err := http.NewRequestWithContext(ctx, "GET", "http://machine/api/openchamber/node/status", nil)
	if err != nil {
		return nil
	}
	ask.URL.Host, ask.Host = from.URL.Host, b.authority
	for name := range b.route.Headers {
		ask.Header.Set(name, from.Header.Get(name))
	}
	ask.Header.Set("Authorization", from.Header.Get("Authorization"))
	ask.Header.Set("Accept-Encoding", "identity")
	ask.Header["User-Agent"] = nil
	answer, err := carrier.RoundTrip(ask)
	if err != nil {
		return err
	}
	defer answer.Body.Close()
	io.Copy(io.Discard, io.LimitReader(answer.Body, 1<<20))
	if answer.StatusCode == 200 {
		return nil
	}
	if answer.StatusCode != 401 && answer.StatusCode != 403 {
		return machineFailed("node_unreachable", "The machine answered its status with "+strconv.Itoa(answer.StatusCode))
	}
	return machineFailed("node_refused", "The machine no longer accepts the hub's token; add it again")
}

// A failure is no answer: the connection just ends. Only the probe and the
// enrolment, which show the reason, get it as a marked answer.
func (b *machineBridge) failed(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Value(bridgeTold{}) == nil {
		panic(http.ErrAbortHandler)
	}
	body, _ := json.Marshal(machineKnown(err))
	w.Header().Set(bridgeHeader, "failed")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(bridgeFailed)
	w.Write(body)
}

func machineKnown(err error) machineError {
	var known *machineFailure
	if errors.As(err, &known) {
		return known.machineError
	}
	return machineError{"node_unreachable", "The machine could not be reached: " + machineReason(err)}
}

var machineErrnos = map[syscall.Errno]string{
	syscall.ECONNREFUSED: "ECONNREFUSED", syscall.ECONNRESET: "ECONNRESET", syscall.EHOSTUNREACH: "EHOSTUNREACH",
	syscall.ENETUNREACH: "ENETUNREACH", syscall.ETIMEDOUT: "ETIMEDOUT", syscall.EPIPE: "EPIPE", syscall.EADDRNOTAVAIL: "EADDRNOTAVAIL",
	// Windows reports its own numbers.
	10054: "ECONNRESET", 10060: "ETIMEDOUT", 10061: "ECONNREFUSED", 10051: "ENETUNREACH", 10065: "EHOSTUNREACH",
}

// The words the old server used, which came from Node.
func machineReason(err error) string {
	var dns *net.DNSError
	var errno syscall.Errno
	var op *net.OpError
	var name x509.HostnameError
	var unknown x509.UnknownAuthorityError
	var invalid x509.CertificateInvalidError
	switch {
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		return "The operation was aborted"
	case errors.As(err, &dns):
		if dns.IsNotFound {
			return "getaddrinfo ENOTFOUND " + dns.Name
		}
		return "getaddrinfo EAI_AGAIN " + dns.Name
	case errors.As(err, &errno) && errors.As(err, &op) && machineErrnos[errno] != "":
		text := op.Op + " " + machineErrnos[errno]
		if op.Op == "dial" {
			text = "connect " + machineErrnos[errno]
			if op.Addr != nil {
				text += " " + op.Addr.String()
			}
		}
		return text
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF), strings.Contains(err.Error(), "server closed idle connection"):
		return "The machine closed the connection"
	case errors.As(err, &name):
		return "Hostname/IP does not match certificate's altnames"
	case errors.As(err, &unknown):
		if c := unknown.Cert; c != nil && string(c.RawIssuer) == string(c.RawSubject) {
			return "self-signed certificate"
		}
		return "unable to verify the first certificate"
	case errors.As(err, &invalid) && invalid.Reason == x509.Expired:
		return "certificate has expired"
	}
	return err.Error()
}

// The address of the person's own network, where plain http is accepted.
func machineNear(addr netip.Addr) bool {
	mapped := addr.Is4In6()
	addr = addr.Unmap()
	if addr.Is4() {
		b := addr.As4()
		if mapped {
			return b[0] == 127
		}
		return b[0] == 127 || b[0] == 10 || b[0] == 172 && b[1]&0xf0 == 16 || b[0] == 192 && b[1] == 168 ||
			b[0] == 100 && b[1]&0xc0 == 64 || b[0] == 169 && b[1] == 254
	}
	b := addr.As16()
	return addr == netip.IPv6Loopback() || b[0]&0xfe == 0xfc || b[0] == 0xfe && b[1] == 0x80
}

func (b *machineBridge) dial(ctx context.Context, _, _ string) (net.Conn, error) {
	if !controlAllowed(b.policy) {
		return nil, machineFailed("enterprise_mode", "The administrator turned off other machines")
	}
	conn, err := b.open(ctx)
	if err != nil || b.server == "" {
		return conn, err
	}
	reader, again, err := b.identify(ctx, conn)
	if err != nil {
		conn.Close()
		return nil, err
	}
	if again {
		conn.Close()
		return b.open(ctx)
	}
	return &namedConn{conn, reader}, nil
}

// Nothing secret is sent to a connection whose other end did not name itself.
func (b *machineBridge) identify(ctx context.Context, conn net.Conn) (*bufio.Reader, bool, error) {
	ctx, cancel := context.WithTimeout(ctx, identityWait)
	defer cancel()
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	defer stop()
	ask, _ := http.NewRequest("GET", "http://machine/health", nil)
	ask.Host = b.authority
	ask.Header = http.Header{"User-Agent": nil, "Accept-Encoding": {"identity"}}
	for name, value := range b.route.Headers {
		ask.Header.Set(name, value)
	}
	wrong := func(err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return err
	}
	if err := ask.Write(conn); err != nil {
		return nil, false, wrong(err)
	}
	reader := bufio.NewReader(conn)
	res, err := http.ReadResponse(reader, ask)
	if err != nil {
		return nil, false, wrong(err)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, identityMax+1))
	res.Body.Close()
	if err != nil {
		return nil, false, wrong(err)
	}
	if len(body) > identityMax {
		return nil, false, machineFailed("node_answer_too_large", "The machine sent more than the hub reads")
	}
	var health struct{ ServerID string }
	if res.StatusCode != 200 || json.Unmarshal(body, &health) != nil || health.ServerID == "" {
		return nil, false, machineFailed("node_unreachable", "No OpenChamber answered on this route")
	}
	if health.ServerID != b.server {
		return nil, false, machineFailed("server_mismatch", "A different OpenChamber answers on this route now")
	}
	if !stop() {
		return nil, false, ctx.Err()
	}
	return reader, res.Close, nil
}

type namedConn struct {
	net.Conn
	reader *bufio.Reader
}

func (c *namedConn) Read(p []byte) (int, error) { return c.reader.Read(p) }

func (b *machineBridge) open(ctx context.Context) (net.Conn, error) {
	if b.route.Kind == "ssh" {
		return openCommandConn(b.route.Args)
	}
	u, _ := url.Parse(b.route.URL)
	host, port := u.Hostname(), u.Port()
	if port == "" {
		port = "80"
		if b.secure {
			port = "443"
		}
	}
	dialer := &net.Dialer{KeepAlive: time.Second}
	if b.secure {
		raw, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(host, port))
		if err != nil {
			return nil, err
		}
		conn := tls.Client(raw, &tls.Config{ServerName: host, NextProtos: []string{"http/1.1"}, ClientSessionCache: b.sessions})
		if err := conn.HandshakeContext(ctx); err != nil {
			raw.Close()
			return nil, err
		}
		return conn, nil
	}
	// One public address among the answers is enough to refuse the name.
	addrs, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	for _, addr := range addrs {
		if !machineNear(addr) {
			return nil, machineFailed("https_required", plainOnlyLocal)
		}
	}
	err = &net.DNSError{Name: host, IsNotFound: true}
	for _, addr := range addrs {
		var conn net.Conn
		if conn, err = dialer.DialContext(ctx, "tcp", net.JoinHostPort(addr.Unmap().WithZone(addr.Zone()).String(), port)); err == nil {
			return conn, nil
		}
	}
	return nil, err
}

// ssh -W speaks the forwarded connection on its own input and output.
type commandConn struct {
	cmd    *exec.Cmd
	in     io.WriteCloser
	out    io.ReadCloser
	said   *shortText
	once   sync.Once
	ended  chan struct{}
	reason error
}

type shortText struct {
	sync.Mutex
	text []byte
}

func (s *shortText) Write(p []byte) (int, error) {
	s.Lock()
	defer s.Unlock()
	if room := 4096 - len(s.text); room > 0 {
		s.text = append(s.text, p[:min(room, len(p))]...)
	}
	return len(p), nil
}

func openCommandConn(args []string) (net.Conn, error) {
	cmd := exec.Command("ssh", args...)
	hideMachineCommand(cmd)
	cmd.Env = machineEnvironment(os.Environ())
	c := &commandConn{cmd: cmd, said: &shortText{}, ended: make(chan struct{})}
	cmd.Stderr = c.said
	var err error
	if c.in, err = cmd.StdinPipe(); err != nil {
		return nil, err
	}
	// Wait closes the pipe of StdoutPipe under a reader, so use one that
	// outlives the program.
	reader, writer := io.Pipe()
	cmd.Stdout, c.out = writer, reader
	if err = cmd.Start(); err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			return nil, errors.New("Could not start ssh: spawn ssh ENOENT")
		}
		return nil, errors.New("Could not start ssh: " + err.Error())
	}
	go func() {
		err := cmd.Wait()
		c.said.Lock()
		said := strings.TrimSpace(string(c.said.text))
		c.said.Unlock()
		why := "exited with code " + strconv.Itoa(cmd.ProcessState.ExitCode())
		if said != "" {
			why += ": " + said
		}
		if err == nil {
			writer.Close()
		} else {
			writer.CloseWithError(errors.New("ssh -o " + why))
		}
		close(c.ended)
	}()
	return c, nil
}

func (c *commandConn) Read(p []byte) (int, error) { return c.out.Read(p) }

func (c *commandConn) Write(p []byte) (int, error) {
	n, err := c.in.Write(p)
	if err != nil {
		// What ssh said on its way out explains more than a broken pipe.
		select {
		case <-c.ended:
		case <-time.After(time.Second):
		}
		if _, reason := c.out.Read(nil); reason != nil && reason != io.EOF {
			err = reason
		}
	}
	return n, err
}

func (c *commandConn) Close() error {
	c.once.Do(func() {
		c.in.Close()
		c.out.Close()
		c.cmd.Process.Kill()
	})
	return nil
}

func (c *commandConn) LocalAddr() net.Addr              { return &net.TCPAddr{} }
func (c *commandConn) RemoteAddr() net.Addr             { return &net.TCPAddr{} }
func (c *commandConn) SetDeadline(time.Time) error      { return nil }
func (c *commandConn) SetReadDeadline(time.Time) error  { return nil }
func (c *commandConn) SetWriteDeadline(time.Time) error { return nil }

// The IPv4 addresses of this machine that another device could use.
func machineAddresses() []string {
	found := []string{}
	cards, err := net.Interfaces()
	if err != nil {
		return found
	}
	for _, card := range cards {
		// The loopback card may hold other addresses than 127.*, as it does in WSL. Nobody else reaches them.
		if card.Flags&net.FlagUp == 0 || card.Flags&net.FlagLoopback != 0 {
			continue
		}
		rows, err := card.Addrs()
		if err != nil {
			continue
		}
		for _, row := range rows {
			if network, ok := row.(*net.IPNet); ok {
				if ip := network.IP.To4(); ip != nil && !ip.IsLoopback() {
					found = append(found, ip.String())
				}
			}
		}
	}
	return found
}

// An address the owner set, such as the host's one for a container.
func machineLanURL() string {
	raw := strings.TrimSpace(os.Getenv("OPENCHAMBER_LAN_URL"))
	u, err := url.Parse(raw)
	if raw == "" || err != nil || u.Scheme != "http" && u.Scheme != "https" || u.Host == "" || u.Path != "" && u.Path != "/" || u.RawQuery != "" || u.Fragment != "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}
