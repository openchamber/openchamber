package main

/*
#include <stdint.h>
#ifndef _WIN32
#include <fcntl.h>
#include <unistd.h>
#endif

// The pipe of ocfetch_outside_pipe. Windows cannot poll one.
static inline int32_t oc_news_open(int32_t *ends) {
#ifdef _WIN32
	(void)ends;
	return -1;
#else
	int fds[2];
	if (pipe(fds)) return -1;
	for (int i = 0; i < 2; i++) {
		fcntl(fds[i], F_SETFD, FD_CLOEXEC);
		fcntl(fds[i], F_SETFL, O_NONBLOCK);
		ends[i] = fds[i];
	}
	return 0;
#endif
}
static inline void oc_news_tell(int32_t fd) {
#ifndef _WIN32
	// A full pipe already tells.
	if (write(fd, "1", 1) < 0) return;
#endif
}
static inline void oc_news_hear(int32_t fd) {
#ifndef _WIN32
	char all[256];
	while (read(fd, all, sizeof all) > 0) {}
#endif
}
*/
import "C"

import (
	"bufio"
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"runtime/cgo"
	"sort"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

type fetchRPC struct {
	ssh     *exec.Cmd
	send    io.WriteCloser
	ctx     context.Context
	cancel  context.CancelFunc
	url     string
	input   bytes.Buffer
	reader  io.ReadCloser
	left    int64
	service string
	address string
	user    string
	secret  string
	system  bool
	saved   string
	via     *url.URL
	v2      bool
	status  int
	caps    string
	limits  packLimits
	refused bool
	clone   *cloneTarget
}

// Only the original, explicitly selected endpoint can use a private address
// or ask System Git for a credential. Redirects get neither permission.
type cloneTarget struct {
	endpoint string
	login    string
	approved string
}

func cloneRPC(raw, approved string) *fetchRPC {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || u.String() != raw || (u.Scheme != "https" && u.Scheme != "http") {
		return nil
	}
	login := ""
	if u.User != nil {
		if _, password := u.User.Password(); password || u.Scheme != "https" {
			return nil
		}
		login, u.User = u.User.Username(), nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	r := &fetchRPC{ctx: ctx, cancel: cancel, url: u.String(), service: "git-upload-pack", system: true,
		clone: &cloneTarget{endpoint: u.String(), login: login, approved: approved}}
	if !r.pin() {
		cancel()
		return nil
	}
	return r
}

//export oc_rpc_open_clone
func oc_rpc_open_clone(raw, approved, mode, user, secret *C.char) C.uintptr_t {
	endpoint := C.GoString(raw)
	var r *fetchRPC
	switch C.GoString(mode) {
	case "system":
		r = cloneRPC(endpoint, C.GoString(approved))
	case "anonymous", "https":
		if !strings.HasPrefix(endpoint, "https://") {
			return 0
		}
		if C.GoString(mode) == "anonymous" {
			return oc_rpc_open(raw)
		}
		if C.GoString(user) == "" || C.GoString(secret) == "" {
			return 0
		}
		return oc_rpc_open_bound(raw, user, secret)
	case "ssh":
		return openCloneSSH(endpoint, C.GoString(user), C.GoString(secret))
	}
	if r == nil {
		return 0
	}
	return C.uintptr_t(cgo.NewHandle(r))
}

func privateCloneHost(host string) bool {
	if ip, err := netip.ParseAddr(host); err == nil {
		return ip.IsPrivate() || ip.IsLinkLocalUnicast()
	}
	host = strings.TrimSuffix(strings.ToLower(host), ".")
	return strings.Trim(host, "0123456789.") != "" && (!strings.Contains(host, ".") ||
		strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".lan") || strings.HasSuffix(host, ".internal"))
}

func (r *fetchRPC) pinClone(u *url.URL) bool {
	host, port := strings.ToLower(u.Hostname()), u.Port()
	if port == "" {
		port = "443"
		if u.Scheme == "http" {
			port = "80"
		}
	}
	if host == "localhost" {
		host = "127.0.0.1"
	}
	if ip, err := netip.ParseAddr(host); err == nil && (ip.Is4() || ip == netip.IPv6Loopback()) && ip.IsLoopback() {
		r.address = net.JoinHostPort(ip.String(), port)
		return true
	}
	origin := "http://" + strings.ToLower(u.Host)
	if u.Scheme != "http" || strings.TrimSuffix(origin, ":80") != r.clone.approved || !privateCloneHost(host) {
		return false
	}
	ips, err := net.DefaultResolver.LookupNetIP(r.ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return false
	}
	for _, ip := range ips {
		if !ip.IsPrivate() && !ip.IsLinkLocalUnicast() {
			return false
		}
	}
	r.address = net.JoinHostPort(ips[0].String(), port)
	return true
}

type transportTools struct {
	git, ssh, dir, path, askpass string
}

// Only the Windows DLL supplies the system folder and the person's Git. Fail
// closed if a build omits its adapter, never search the checkout.
var windowsTransportRoots func(needGit bool) (system, git string)

func transportPrograms(needGit bool) (transportTools, bool) {
	if runtime.GOOS != "windows" {
		return transportTools{"/usr/bin/git", "/usr/bin/ssh", "/", "PATH=/usr/bin:/bin", "/usr/bin/false"}, true
	}
	if windowsTransportRoots == nil {
		return transportTools{}, false
	}
	system, git := windowsTransportRoots(needGit)
	return windowsPrograms(system, git, needGit)
}

func windowsPrograms(system, git string, needGit bool) (transportTools, bool) {
	valid := func(root string) bool {
		return len(root) > 3 && root[1:3] == `:\` &&
			((root[0] >= 'A' && root[0] <= 'Z') || (root[0] >= 'a' && root[0] <= 'z')) &&
			!strings.ContainsAny(root[3:], ";\x00:")
	}
	system = strings.TrimRight(system, `\`)
	if !valid(system) || (needGit && git == "") {
		return transportTools{}, false
	}
	tools := transportTools{
		ssh: system + `\System32\OpenSSH\ssh.exe`, dir: system[:3],
		path: `PATH=` + system + `\System32;` + system,
	}
	if needGit {
		// A helper such as "!gh auth git-credential" lives in the person's PATH.
		tools.git = git
		tools.path = "PATH=" + os.Getenv("PATH")
	}
	return tools, true
}

func (tools transportTools) credentialCommand(ctx context.Context) *exec.Cmd {
	cmd := exec.CommandContext(ctx, tools.git, "credential", "fill")
	cmd.Dir = tools.dir
	// Empty GIT_ASKPASS suppresses core.askPass on Windows. The terminal
	// and Credential Manager must also stay noninteractive.
	cmd.Env = []string{tools.path, "GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=" + tools.askpass, "GCM_INTERACTIVE=never"}
	names := []string{"HOME", "XDG_CONFIG_HOME", "GIT_CONFIG_NOSYSTEM", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"}
	if runtime.GOOS == "windows" {
		cmd.Env = append(cmd.Env, windowsVariables()...)
	}
	for _, name := range names {
		if v, ok := os.LookupEnv(name); ok {
			cmd.Env = append(cmd.Env, name+"="+v)
		}
	}
	return cmd
}

// Git applies the user's configured helpers and credential.useHttpPath.
// Never load a helper from a checkout or inherit a caller's Git overrides.
func (r *fetchRPC) cloneCredential() bool {
	if r.clone == nil || r.user != "" || r.url != r.clone.endpoint {
		return false
	}
	// Scope credential.useHttpPath to the repository, not /info/refs.
	u, err := url.Parse(r.clone.endpoint)
	if err != nil || u.Scheme != "https" {
		return false
	}
	input := "protocol=https\nhost=" + u.Host + "\npath=" + strings.TrimPrefix(u.Path, "/") + "\n"
	if r.clone.login != "" {
		input += "username=" + r.clone.login + "\n"
	}
	tools, ok := transportPrograms(true)
	if !ok {
		return false
	}
	cmd := tools.credentialCommand(r.ctx)
	cmd.Stdin = strings.NewReader(input + "\n")
	out, err := cmd.Output()
	if err != nil || len(out) > 65536 {
		return false
	}
	fields := map[string]string{}
	for _, line := range strings.Split(string(out), "\n") {
		if key, value, ok := strings.Cut(strings.TrimSuffix(line, "\r"), "="); ok {
			fields[key] = value
		}
	}
	if fields["protocol"] != "https" || fields["host"] != u.Host || fields["username"] == "" ||
		fields["password"] == "" || (r.clone.login != "" && fields["username"] != r.clone.login) {
		return false
	}
	r.user, r.secret = fields["username"], fields["password"]
	return true
}

//export oc_rpc_open
func oc_rpc_open(url *C.char) C.uintptr_t {
	return openRPC(url, "git-upload-pack")
}

// Bound downloads use the exact approved repository for both discovery
// and upload-pack. Never enable system redirects or proxy inheritance.
//
//export oc_rpc_open_bound
func oc_rpc_open_bound(url, user, secret *C.char) C.uintptr_t {
	id := oc_rpc_open(url)
	r := cgo.Handle(id).Value().(*fetchRPC)
	r.user, r.secret = C.GoString(user), C.GoString(secret)
	return id
}

//export oc_rpc_open_push
func oc_rpc_open_push(url, user, secret *C.char) C.uintptr_t {
	id := openRPC(url, "git-receive-pack")
	r := cgo.Handle(id).Value().(*fetchRPC)
	r.user, r.secret = C.GoString(user), C.GoString(secret)
	return id
}

func openRPC(url *C.char, service string) C.uintptr_t {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	return C.uintptr_t(cgo.NewHandle(&fetchRPC{ctx: ctx, cancel: cancel, url: C.GoString(url), service: service}))
}

// Read a skill repository. An account is sent on every request and only to
// this address. system marks a read without a chosen identity: it may move to
// a renamed repository and uses the saved or launch proxy, as git clone does.
// Every other read connects directly. Nothing falls back from an account.
// object is the largest file or delta result to unpack in memory.
//
//export oc_rpc_open_skill
func oc_rpc_open_skill(url, user, secret, proxy *C.char, system C.int, seconds, object C.uint64_t) C.uintptr_t {
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(seconds)*time.Second)
	return C.uintptr_t(cgo.NewHandle(&fetchRPC{ctx: ctx, cancel: cancel, url: C.GoString(url), service: "git-upload-pack",
		user: C.GoString(user), secret: C.GoString(secret), saved: C.GoString(proxy),
		system: system != 0, limits: packLimits{object: uint64(object), links: packLinks}}))
}

//export oc_rpc_denied
func oc_rpc_denied(id C.uintptr_t) C.int {
	if cgo.Handle(id).Value().(*fetchRPC).status == http.StatusUnauthorized {
		return 1
	}
	return 0
}

// The pack was turned down for its content, so asking again cannot help.
//
//export oc_rpc_refused
func oc_rpc_refused(id C.uintptr_t) C.int {
	if cgo.Handle(id).Value().(*fetchRPC).refused {
		return 1
	}
	return 0
}

// The pack inside an answer. Everything before the start line is skipped,
// band 1 is data, band 2 progress and band 3 a failure. A raw answer has no
// bands. Skipped bytes count against the limit of src too.
type packReader struct {
	src   io.Reader
	start string
	raw   bool
	open  bool
	left  int
}

func (p *packReader) Read(dst []byte) (int, error) {
	if p.open && p.raw {
		return p.src.Read(dst)
	}
	for p.left == 0 {
		head := make([]byte, 5)
		if _, err := io.ReadFull(p.src, head[:4]); err != nil {
			return 0, io.ErrUnexpectedEOF
		}
		size, err := strconv.ParseUint(string(head[:4]), 16, 16)
		if err != nil || size == 2 || size == 3 {
			return 0, io.ErrUnexpectedEOF
		}
		if size == 0 && p.open {
			return 0, io.EOF
		}
		if size <= 1 {
			continue
		}
		if !p.open {
			line := make([]byte, size-4)
			if _, err := io.ReadFull(p.src, line); err != nil || strings.HasPrefix(string(line), "ERR ") {
				return 0, io.ErrUnexpectedEOF
			}
			p.open = strings.TrimSuffix(string(line), "\n") == p.start
			if p.open && p.raw {
				return p.src.Read(dst)
			}
			continue
		}
		if size == 4 {
			continue
		}
		if _, err := io.ReadFull(p.src, head[4:]); err != nil {
			return 0, io.ErrUnexpectedEOF
		}
		switch head[4] {
		case 1:
			p.left = int(size) - 5
		case 2:
			if _, err := io.CopyN(io.Discard, p.src, int64(size)-5); err != nil {
				return 0, io.ErrUnexpectedEOF
			}
		default:
			return 0, io.ErrUnexpectedEOF
		}
	}
	n, err := p.src.Read(dst[:min(len(dst), p.left)])
	p.left -= n
	if err == io.EOF && n > 0 {
		err = nil
	} else if err == io.EOF {
		err = io.ErrUnexpectedEOF
	}
	return n, err
}

// What libgit2 would have to hold in memory for one session. It unpacks a
// delta, its base and its result whole, so none of them may exceed object.
// The chain below one object is unpacked without a pause and has its own limit.
// When the base of a chain is missing, libgit2 walks the whole chain again for
// every delta above it and reports nothing in between, so no deadline applies.
// links limits the steps of all those walks in one pack.
type packLimits struct {
	object uint64
	links  uint64
	total  uint64
	big    bool
	ref    bool
}

type packStart struct {
	at    int64
	cost  uint64
	depth uint64
}

// Under a second of walking. A pack of 500000 objects that are 16 deltas deep fits.
const packLinks = 8 << 20

var errPack = errors.New("pack refused")

// Passes a pack on after checking every object in it. Contents are inflated
// in small pieces and dropped. A plain file may be of any size: libgit2 only
// hashes it as a stream, and the caller checks the size before reading it.
type packScan struct {
	in     *bufio.Reader
	limits *packLimits
	out    bytes.Buffer
	pos    int64
	count  uint32
	starts []packStart
	z      io.ReadCloser
	busy   bool
	done   bool
	kind   byte
	at     int64
	size   uint64
	got    uint64
	cost   uint64
	depth  uint64
	links  uint64
	head   []byte
	buf    [32768]byte
}

func newPackScan(src io.Reader, limits *packLimits) *packScan {
	return &packScan{in: bufio.NewReader(src), limits: limits}
}

// The inflater reads through these two, so out holds exactly what it used.
type packBytes struct{ p *packScan }

func (b packBytes) Read(dst []byte) (int, error) {
	n, err := b.p.in.Read(dst)
	b.p.out.Write(dst[:n])
	b.p.pos += int64(n)
	return n, b.p.held(err)
}

func (b packBytes) ReadByte() (byte, error) {
	c, err := b.p.in.ReadByte()
	if err == nil {
		b.p.out.WriteByte(c)
		b.p.pos++
	}
	return c, b.p.held(err)
}

// Compressed data can go on without producing a byte.
func (p *packScan) held(err error) error {
	if err == nil && p.out.Len() > 1<<20 {
		return errPack
	}
	return err
}

func (p *packScan) Read(dst []byte) (int, error) {
	for from := p.got; !p.done && (p.out.Len() == 0 || p.out.Len() < 4096 && p.got-from < 1<<20); {
		if !p.busy {
			from = 0
		}
		if err := p.step(); err != nil {
			if err == io.EOF {
				err = io.ErrUnexpectedEOF
			}
			return 0, err
		}
	}
	return p.out.Read(dst)
}

func (p *packScan) step() error {
	in := packBytes{p}
	if p.busy {
		n, err := p.z.Read(p.buf[:])
		p.got += uint64(n)
		if p.got > p.size {
			return errPack
		}
		if room := 20 - len(p.head); p.kind >= 6 && room > 0 {
			p.head = append(p.head, p.buf[:min(n, room)]...)
		}
		if err == io.EOF {
			return p.finish()
		}
		return err
	}
	if p.pos == 0 {
		var head [12]byte
		if _, err := io.ReadFull(in, head[:]); err != nil {
			return err
		}
		p.count = binary.BigEndian.Uint32(head[8:])
		if string(head[:8]) != "PACK\x00\x00\x00\x02" || p.count > 1000000 {
			return errPack
		}
		return nil
	}
	if p.count == 0 {
		var sum [20]byte
		_, err := io.ReadFull(in, sum[:])
		p.done = err == nil
		return err
	}
	return p.begin(in)
}

// Read an object header, and the base a delta names.
func (p *packScan) begin(in packBytes) error {
	p.at, p.got, p.cost, p.depth, p.head = p.pos, 0, 0, 0, p.head[:0]
	c, err := in.ReadByte()
	if err != nil {
		return err
	}
	p.kind, p.size = c>>4&7, uint64(c&15)
	for shift := 4; c&128 != 0; shift += 7 {
		if c, err = in.ReadByte(); err != nil {
			return err
		}
		if shift > 53 {
			return errPack
		}
		p.size |= uint64(c&127) << shift
	}
	if p.kind == 0 || p.kind == 5 || p.kind != 3 && p.size > p.limits.object {
		return errPack
	}
	switch p.kind {
	case 6:
		back := int64(-1)
		for more := true; more; more = c&128 != 0 {
			if c, err = in.ReadByte(); err != nil {
				return err
			}
			if back >= 1<<48 {
				return errPack
			}
			back = (back+1)<<7 | int64(c&127)
		}
		// A base that is not the start of a checked object would let its
		// bytes be read as an object of any size.
		base := p.at - back
		i := sort.Search(len(p.starts), func(i int) bool { return p.starts[i].at >= base })
		if i == len(p.starts) || p.starts[i].at != base {
			return errPack
		}
		p.cost, p.depth = p.starts[i].cost, p.starts[i].depth+1
		p.links += p.depth
		if p.links > p.limits.links {
			return errPack
		}
	case 7:
		var oid [20]byte
		if _, err := io.ReadFull(in, oid[:]); err != nil {
			return err
		}
		p.limits.ref = true
	}
	if p.z == nil {
		p.z, err = zlib.NewReader(in)
	} else {
		err = p.z.(zlib.Resetter).Reset(in, nil)
	}
	p.busy = err == nil
	return err
}

func (p *packScan) finish() error {
	p.busy = false
	p.count--
	l := p.limits
	if p.got != p.size {
		return errPack
	}
	result := p.size
	if p.kind >= 6 {
		_, n := binary.Uvarint(p.head)
		if n <= 0 {
			return errPack
		}
		size, m := binary.Uvarint(p.head[n:])
		if m <= 0 || size > l.object {
			return errPack
		}
		result = size
		l.total += size
	}
	if p.kind == 7 {
		p.cost = l.total
	}
	p.cost += result
	small := result <= l.object
	l.big = l.big || !small
	// A base named by its ID can be any object of the session.
	if l.ref && (l.big || l.total > 32*l.object) || small && p.cost > 32*l.object {
		return errPack
	}
	if small {
		p.starts = append(p.starts, packStart{p.at, p.cost, p.depth})
	}
	return nil
}

// Ask for objects. what 0 names files, 1 one commit and its folders without
// file contents, and 2 one commit with everything, for a server that knows
// only the old protocol. The answer is read through oc_rpc_read. -1 after 0 or
// 1 can mean that the server cannot send a part.
//
//export oc_rpc_want
func oc_rpc_want(id C.uintptr_t, oids *C.char, what C.int) C.int {
	oc_rpc_reset(id)
	r := cgo.Handle(id).Value().(*fetchRPC)
	pack := &packReader{start: "packfile"}
	if what == 2 {
		pack.start = "NAK"
		pack.raw = !r.wantAll(C.GoString(oids))
	} else {
		r.wantPart(strings.Fields(C.GoString(oids)), what == 1)
	}
	r.v2 = what != 2
	ok := r.input.Len() <= 4<<20 && r.response(false)
	r.v2 = false
	if !ok {
		return -1
	}
	pack.src = io.LimitReader(r.reader, r.left)
	r.reader = struct {
		io.Reader
		io.Closer
	}{newPackScan(pack, &r.limits), r.reader}
	return 0
}

func (r *fetchRPC) line(s string) { fmt.Fprintf(&r.input, "%04x%s\n", len(s)+5, s) }

// Without "shallow" the server sends its history. The answer says whether the
// pack comes in bands.
func (r *fetchRPC) wantAll(oid string) bool {
	has := map[string]bool{}
	for _, name := range strings.Fields(r.caps) {
		has[name] = true
	}
	want := "want " + oid
	for _, name := range []string{"side-band-64k", "ofs-delta", "no-progress"} {
		if has[name] {
			want += " " + name
		}
	}
	r.line(want)
	if has["shallow"] {
		r.line("deepen 1")
	}
	r.input.WriteString("0000")
	r.line("done")
	return has["side-band-64k"]
}

func (r *fetchRPC) wantPart(oids []string, trees bool) {
	line := r.line
	line("command=fetch")
	r.input.WriteString("0001")
	line("no-progress")
	line("ofs-delta")
	if trees {
		line("deepen 1")
		line("filter blob:none")
	}
	for _, oid := range oids {
		line("want " + oid)
	}
	line("done")
	r.input.WriteString("0000")
}

// A redirect may only lead to another public HTTPS address of the same
// service. The loopback exception below never applies to it.
func (r *fetchRPC) redirected(res *http.Response) bool {
	if !r.system || r.user != "" || res.StatusCode < 301 || res.StatusCode > 308 {
		return false
	}
	next, err := res.Location()
	suffix := "/info/refs?service=" + r.service
	if err != nil || next.Scheme != "https" || next.Hostname() == "127.0.0.1" || !strings.HasSuffix(next.String(), suffix) {
		return false
	}
	if r.clone != nil {
		r.clone = nil
	}
	r.url, r.address, r.via = strings.TrimSuffix(next.String(), suffix), "", nil
	return true
}

//export oc_rpc_cancel
func oc_rpc_cancel(id C.uintptr_t) {
	cgo.Handle(id).Value().(*fetchRPC).cancel()
}

//export oc_rpc_end
func oc_rpc_end(id C.uintptr_t) {
	h := cgo.Handle(id)
	r := h.Value().(*fetchRPC)
	r.cancel()
	if r.ssh != nil {
		r.send.Close()
		r.ssh.Wait()
	}
	if r.reader != nil {
		r.reader.Close()
	}
	h.Delete()
}

//export oc_rpc_reset
func oc_rpc_reset(id C.uintptr_t) {
	r := cgo.Handle(id).Value().(*fetchRPC)
	if r.reader != nil {
		r.reader.Close()
		r.reader = nil
	}
	r.input.Reset()
}

//export oc_rpc_write
func oc_rpc_write(id C.uintptr_t, data unsafe.Pointer, n C.size_t) C.int {
	r := cgo.Handle(id).Value().(*fetchRPC)
	if r.send != nil {
		if _, err := r.send.Write(unsafe.Slice((*byte)(data), int(n))); err != nil {
			return -1
		}
		return 0
	}
	if n > 4<<20 || r.input.Len()+int(n) > 4<<20 || r.reader != nil {
		return -1
	}
	r.input.Write(unsafe.Slice((*byte)(data), int(n)))
	return 0
}

// The proxy URL a resolved decision carries. An empty value means a direct
// connection. false means a proxy is set but cannot be used, which never
// connects directly. The decision itself is shared in outbound_proxy.blood.
func outboundProxyURL(raw string) (*url.URL, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, true
	}
	if !strings.Contains(raw, "://") {
		raw = "http://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" || strings.HasSuffix(u.Host, ":") {
		return nil, false
	}
	u.Scheme = strings.ToLower(u.Scheme)
	switch u.Scheme {
	case "http", "socks5", "socks5h":
		return u, true
	case "https":
		return u, true
	}
	return nil, false
}

// Git uses curl, where a proxy without a port means 1080, except over HTTPS.
func gitProxyURL(raw string) (*url.URL, bool) {
	u, ok := outboundProxyURL(raw)
	if ok && u != nil && u.Scheme != "https" && u.Port() == "" {
		u.Host = net.JoinHostPort(u.Hostname(), "1080")
	}
	return u, ok
}

func publicIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsGlobalUnicast() && !ip.IsPrivate() && !netip.MustParsePrefix("100.64.0.0/10").Contains(ip) &&
		!netip.MustParsePrefix("64:ff9b::/96").Contains(ip) && !netip.MustParsePrefix("2002::/16").Contains(ip)
}

// Where an extension archive may come from. The person names the address, so
// only link-local and unspecified ones are refused.
func installIP(ip netip.Addr) bool {
	if ip.Is4() {
		b := ip.As4()
		return b[0] != 0 && !(b[0] == 169 && b[1] == 254)
	}
	return !ip.IsUnspecified() && !ip.IsLinkLocalUnicast()
}

// Resolve once per transfer. A remote DNS name cannot opt into the
// explicit loopback exception, even on a later RPC. A proxy resolves names
// itself, so only an address written as a number can be checked there.
func (r *fetchRPC) pin() bool {
	if r.address != "" {
		return true
	}
	u, err := url.Parse(r.url)
	if err != nil || u.String() != r.url || u.User != nil || u.Hostname() == "" ||
		u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawPath != "" ||
		strings.ContainsAny(r.url, "\\%#") || !strings.HasPrefix(u.Path, "/") {
		return false
	}
	for _, part := range strings.Split(u.Path[1:], "/") {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	if r.clone != nil && (u.Scheme == "http" || strings.EqualFold(u.Hostname(), "localhost") || net.ParseIP(u.Hostname()).IsLoopback()) {
		return r.pinClone(u)
	}
	port := u.Port()
	if port == "" {
		port = "443"
	}
	if u.Hostname() == "127.0.0.1" && u.Port() != "" && (u.Scheme == "http" || u.Scheme == "https") {
		r.address = net.JoinHostPort("127.0.0.1", port)
		return true
	}
	if u.Scheme != "https" {
		return false
	}
	if r.system {
		via, ok := gitProxyURL(r.saved)
		if !ok {
			return false
		}
		if via != nil {
			name := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
			if ip, err := netip.ParseAddr(name); err == nil && !publicIP(ip) || name == "localhost" || strings.HasSuffix(name, ".localhost") {
				return false
			}
			r.via, r.address = via, net.JoinHostPort(u.Hostname(), port)
			return true
		}
	}
	ips, err := net.DefaultResolver.LookupNetIP(r.ctx, "ip", u.Hostname())
	if err != nil || len(ips) == 0 {
		return false
	}
	for _, ip := range ips {
		if !publicIP(ip) {
			return false
		}
	}
	r.address = net.JoinHostPort(ips[0].String(), port)
	return true
}

func (r *fetchRPC) response(ad bool) bool {
	return r.exchange(ad, 5)
}

func (r *fetchRPC) exchange(ad bool, hops int) bool {
	if !r.pin() {
		return false
	}
	// No automatic retries, cookies, or redirect even on the same origin, and
	// a proxy only when pin chose one. libgit2's REDIRECT_NONE only disallows off-site redirects.
	u, method, suffix := r.url+"/"+r.service, http.MethodPost, "result"
	var body io.Reader = bytes.NewReader(r.input.Bytes())
	if ad {
		u, method, suffix, body = r.url+"/info/refs?service="+r.service, http.MethodGet, "advertisement", nil
	}
	req, err := http.NewRequestWithContext(r.ctx, method, u, body)
	if err != nil || req.URL.String() != u || req.URL.User != nil {
		return false
	}
	if !ad {
		req.Header.Set("Content-Type", "application/x-"+r.service+"-request")
	}
	expected := "application/x-" + r.service + "-" + suffix
	req.Header.Set("Accept", expected)
	if r.v2 {
		req.Header.Set("Git-Protocol", "version=2")
	}
	if r.user != "" {
		req.SetBasicAuth(r.user, r.secret)
	}
	tr := &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 100 << 10,
		DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, network, r.address)
		}}
	if r.via != nil {
		tr.Proxy, tr.DialContext = http.ProxyURL(r.via), (&net.Dialer{}).DialContext
	}
	res, err := tr.RoundTrip(req)
	if err != nil {
		return false
	}
	r.status = res.StatusCode
	if ad && hops > 0 && res.StatusCode == http.StatusUnauthorized && r.clone != nil && r.user == "" {
		res.Body.Close()
		if r.cloneCredential() {
			return r.exchange(ad, hops-1)
		}
		return false
	}
	if ad && hops > 0 && r.redirected(res) {
		res.Body.Close()
		return r.exchange(ad, hops-1)
	}
	kind, _, err := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if res.StatusCode != 200 || len(res.Header.Values("Content-Type")) != 1 || err != nil ||
		kind != expected || len(res.Header.Values("Content-Encoding")) != 0 {
		res.Body.Close()
		return false
	}
	if ad {
		defer res.Body.Close()
		b, err := io.ReadAll(io.LimitReader(res.Body, (4<<20)+1))
		if err != nil || len(b) == 0 || len(b) > 4<<20 || r.ctx.Err() != nil {
			return false
		}
		if _, rest, ok := bytes.Cut(b, []byte{0}); ok {
			line, _, _ := bytes.Cut(rest, []byte{'\n'})
			r.caps = string(line)
		}
		r.reader = io.NopCloser(bytes.NewReader(b))
		r.left = 4 << 20
		return true
	}
	r.reader = res.Body
	r.left = 128 << 20
	return true
}

//export oc_rpc_read
func oc_rpc_read(id C.uintptr_t, ad C.int, dst unsafe.Pointer, size C.size_t) C.int {
	r := cgo.Handle(id).Value().(*fetchRPC)
	if r.ctx.Err() != nil || (r.reader == nil && !r.response(ad != 0)) {
		return -1
	}
	n, err := r.reader.Read(unsafe.Slice((*byte)(dst), int(size)))
	r.left -= int64(n)
	r.refused = r.refused || errors.Is(err, errPack)
	if (err != nil && err != io.EOF) || r.left < 0 {
		return -1
	}
	return C.int(n)
}

const modelsAddress = "https://models.dev/api.json"

// Ends the request in progress when the server stops.
var modelsLife, modelsStop = context.WithCancel(context.Background())

// A download in progress. body and code are ready once done is closed.
type modelsJob struct {
	done chan struct{}
	body []byte
	code int64
	// Only a request that its caller may give up has one.
	cancel context.CancelFunc
}

// Guest archives use the same bounded job protocol as model metadata, but
// never a proxy, cookies or credentials. Resolve and pin every redirect anew.
//
//export ocfetch_guest_zip
func ocfetch_guest_zip(address *C.char) C.uint64_t {
	job, endpoint := &modelsJob{done: make(chan struct{})}, C.GoString(address)
	go func() {
		defer close(job.done)
		job.body = guestZip(endpoint)
		if len(job.body) == 0 {
			job.code = -1
		}
	}()
	return C.uint64_t(cgo.NewHandle(job))
}

func guestZip(endpoint string) []byte {
	const limit = 20 << 20
	const silence = 60 * time.Second
	ctx, cancel := context.WithCancel(modelsLife)
	defer cancel()
	timer := time.AfterFunc(silence, cancel)
	defer timer.Stop()
	u, err := url.Parse(endpoint)
	for hop := 0; hop <= 5; hop++ {
		if err != nil || u.Scheme != "https" || u.User != nil || u.Hostname() == "" {
			return nil
		}
		ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", u.Hostname())
		if err != nil || len(ips) == 0 {
			return nil
		}
		for _, ip := range ips {
			if !installIP(ip.Unmap()) {
				return nil
			}
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
		if err != nil {
			return nil
		}
		req.Header.Set("User-Agent", "openchamber")
		port := u.Port()
		if port == "" {
			port = "443"
		}
		var res *http.Response
		for _, ip := range ips {
			tr := &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 100 << 10,
				DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
					return (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				}}
			res, err = tr.RoundTrip(req)
			if err == nil {
				break
			}
		}
		if err != nil {
			return nil
		}
		if res.StatusCode >= 300 && res.StatusCode < 400 {
			res.Body.Close()
			u, err = res.Location()
			if err != nil {
				return nil
			}
			continue
		}
		defer res.Body.Close()
		if res.StatusCode < 200 || res.StatusCode >= 300 || res.ContentLength > limit {
			return nil
		}
		var body bytes.Buffer
		for {
			timer.Reset(silence)
			n, err := io.CopyN(&body, res.Body, 64<<10)
			if body.Len() > limit || err != nil && err != io.EOF {
				return nil
			}
			if err == io.EOF || n == 0 {
				return body.Bytes()
			}
		}
	}
	return nil
}

type outsideRequest struct {
	URL       string      `json:"url"`
	Method    string      `json:"method"`
	Headers   [][2]string `json:"headers"`
	HasBody   bool        `json:"has_body"`
	TimeoutMS uint64      `json:"timeout_ms"`
	Limit     int64       `json:"limit"`
	Follow    bool        `json:"follow"`
	Proxy     string      `json:"proxy"`
}

type outsideReply struct {
	Status  int         `json:"status"`
	Headers [][2]string `json:"headers"`
	Error   string      `json:"error,omitempty"`
}

// A request an extension asked for, to the address it declared. It behaves as
// JavaScript's fetch: the same default headers, encodings and redirects.
//
//export ocfetch_outside
func ocfetch_outside(input unsafe.Pointer, n C.uint64_t) C.uint64_t {
	ctx, cancel := context.WithCancel(modelsLife)
	job, raw := &modelsJob{done: make(chan struct{}), cancel: cancel}, C.GoBytes(input, C.int(n))
	go func() {
		defer ocfetch_outside_stir()
		defer close(job.done)
		defer cancel()
		reply := outsideReply{Error: "failed"}
		var body []byte
		if size := len(raw); size >= 4 {
			if head := uint64(binary.BigEndian.Uint32(raw)); head <= uint64(size-4) {
				var q outsideRequest
				if json.Unmarshal(raw[4:4+head], &q) == nil {
					reply, body = outsideFetch(ctx, q, raw[4+head:])
				}
			}
		}
		head, _ := json.Marshal(reply)
		job.body = append(binary.BigEndian.AppendUint32(make([]byte, 0, 4+len(head)+len(body)), uint32(len(head))), head...)
		job.body = append(job.body, body...)
	}()
	return C.uint64_t(cgo.NewHandle(job))
}

// How many outside requests have ended, so that one thread can wait for all of them.
var outsideTurn = struct {
	sync.Mutex
	*sync.Cond
	ended uint64
	ends  [2]C.int32_t
	open  bool
}{}

func init() { outsideTurn.Cond = sync.NewCond(&outsideTurn.Mutex) }

//export ocfetch_outside_stir
func ocfetch_outside_stir() {
	outsideTurn.Lock()
	outsideTurn.ended++
	if outsideTurn.open {
		C.oc_news_tell(outsideTurn.ends[1])
	}
	outsideTurn.Unlock()
	outsideTurn.Broadcast()
}

// A descriptor that can be read once outside requests have ended, -1 where there is none. Waiting
// in poll costs one thread, and waiting in Go costs several.
//
//export ocfetch_outside_pipe
func ocfetch_outside_pipe() C.int32_t {
	outsideTurn.Lock()
	defer outsideTurn.Unlock()
	if !outsideTurn.open {
		if C.oc_news_open(&outsideTurn.ends[0]) != 0 {
			return -1
		}
		outsideTurn.open = true
		if outsideTurn.ended != 0 {
			C.oc_news_tell(outsideTurn.ends[1])
		}
	}
	return outsideTurn.ends[0]
}

//export ocfetch_outside_heard
func ocfetch_outside_heard() {
	outsideTurn.Lock()
	defer outsideTurn.Unlock()
	if outsideTurn.open {
		C.oc_news_hear(outsideTurn.ends[0])
	}
}

//export ocfetch_outside_wait
func ocfetch_outside_wait(seen C.uint64_t) C.uint64_t {
	outsideTurn.Lock()
	defer outsideTurn.Unlock()
	for outsideTurn.ended <= uint64(seen) {
		outsideTurn.Wait()
	}
	return C.uint64_t(outsideTurn.ended)
}

// Its caller still reads the end of the job, which is now near.
//
//export ocfetch_outside_cancel
func ocfetch_outside_cancel(id C.uint64_t) {
	if job := cgo.Handle(id).Value().(*modelsJob); job.cancel != nil {
		job.cancel()
	}
}

// fetch sends a PUT, PATCH or DELETE again after 301 and 302. Go would ask with GET.
func sameMethod(next *http.Request, seen []*http.Request, sent []byte) {
	last, code := seen[len(seen)-1], next.Response.StatusCode
	if last.Method == "GET" || last.Method == "HEAD" || code == 303 || last.Method == "POST" && code < 307 {
		return
	}
	next.Method = last.Method
	// Go forgets the body for good after the first hop that it turned into a GET.
	if last.Body == nil || next.Body != nil {
		return
	}
	next.GetBody = func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(sent)), nil }
	next.Body, _ = next.GetBody()
	next.ContentLength = int64(len(sent))
	if kind := seen[0].Header.Get("Content-Type"); kind != "" {
		next.Header.Set("Content-Type", kind)
	}
}

func outsideFetch(life context.Context, q outsideRequest, sent []byte) (outsideReply, []byte) {
	failed := outsideReply{Error: "failed"}
	via, ok := outboundProxyURL(q.Proxy)
	u, err := url.Parse(q.URL)
	if !ok || err != nil || u.Scheme != "https" && u.Scheme != "http" || u.Hostname() == "" || q.TimeoutMS == 0 {
		return failed, nil
	}
	ctx, cancel := context.WithTimeout(life, time.Duration(q.TimeoutMS)*time.Millisecond)
	defer cancel()
	var body io.Reader
	if q.HasBody {
		body = bytes.NewReader(sent)
	}
	req, err := http.NewRequestWithContext(ctx, q.Method, u.String(), body)
	if err != nil {
		return failed, nil
	}
	for name, value := range map[string]string{"Accept": "*/*", "Accept-Language": "*", "Sec-Fetch-Mode": "cors", "User-Agent": "node", "Accept-Encoding": "gzip, deflate"} {
		req.Header.Set(name, value)
	}
	for _, header := range q.Headers {
		req.Header.Set(header[0], header[1])
	}
	tr := &http.Transport{DisableCompression: true, MaxResponseHeaderBytes: 100 << 10}
	if via != nil {
		tr.Proxy = http.ProxyURL(via)
	}
	defer tr.CloseIdleConnections()
	client := &http.Client{Transport: tr, CheckRedirect: func(next *http.Request, via []*http.Request) error {
		if !q.Follow {
			return http.ErrUseLastResponse
		}
		if len(via) > 20 {
			return errors.New("redirect count exceeded")
		}
		sameMethod(next, via, sent)
		next.Header.Del("Referer")
		// As fetch does: another scheme, host or port gets no credentials, nor does anything after it.
		away := !sameOrigin(next.URL, u)
		for _, hop := range via {
			away = away || !sameOrigin(hop.URL, u)
		}
		if away {
			for _, name := range []string{"Authorization", "Cookie", "Proxy-Authorization"} {
				next.Header.Del(name)
			}
		}
		return nil
	}}
	res, err := client.Do(req)
	late := func() (outsideReply, []byte) {
		if ctx.Err() == context.DeadlineExceeded {
			return outsideReply{Error: "timeout"}, nil
		}
		return failed, nil
	}
	if err != nil {
		return late()
	}
	defer res.Body.Close()
	if res.ContentLength > q.Limit {
		return outsideReply{Error: "too-large"}, nil
	}
	stream := io.Reader(res.Body)
	codings := strings.Split(strings.ToLower(res.Header.Get("Content-Encoding")), ",")
	for i := len(codings) - 1; i >= 0; i-- {
		switch strings.TrimSpace(codings[i]) {
		case "gzip", "x-gzip":
			stream, err = gzip.NewReader(stream)
		case "deflate":
			// Servers send it with and without the zlib header.
			start := bufio.NewReader(stream)
			if first, peek := start.Peek(1); peek == nil && first[0]&15 == 8 {
				stream, err = zlib.NewReader(start)
			} else {
				stream = flate.NewReader(start)
			}
		}
		if err == io.EOF {
			stream, err = strings.NewReader(""), nil
			break
		}
		if err != nil {
			return late()
		}
	}
	out, err := io.ReadAll(io.LimitReader(stream, q.Limit+1))
	if err != nil {
		return late()
	}
	if int64(len(out)) > q.Limit {
		return outsideReply{Error: "too-large"}, nil
	}
	reply := outsideReply{Status: res.StatusCode}
	for name, values := range res.Header {
		reply.Headers = append(reply.Headers, [2]string{strings.ToLower(name), strings.Join(values, ", ")})
	}
	return reply, out
}

// Starts a download and returns at once. Ask ocfetch_models_state for its end.
//
//export ocfetch_models
func ocfetch_models(saved *C.char, limit, timeout C.uint64_t) C.uint64_t {
	job, proxy := &modelsJob{done: make(chan struct{})}, C.GoString(saved)
	go func() {
		defer close(job.done)
		job.body, job.code = modelsFetch(proxy, int64(limit), time.Duration(timeout)*time.Millisecond)
	}()
	return C.uint64_t(cgo.NewHandle(job))
}

// 0 while the download runs, then its size. -2 is a timeout, -1 any other
// failure. A failure releases the handle.
//
//export ocfetch_models_state
func ocfetch_models_state(id C.uint64_t) C.int64_t {
	job := cgo.Handle(id).Value().(*modelsJob)
	select {
	case <-job.done:
	default:
		return 0
	}
	if job.code != 0 {
		cgo.Handle(id).Delete()
		return C.int64_t(job.code)
	}
	return C.int64_t(len(job.body))
}

// The request carries no cookie or credential.
func modelsFetch(saved string, limit int64, timeout time.Duration) ([]byte, int64) {
	ctx, cancel := context.WithTimeout(modelsLife, timeout)
	defer cancel()
	via, ok := outboundProxyURL(saved)
	if !ok {
		return nil, -1
	}
	tr := &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 100 << 10, Proxy: http.ProxyURL(via)}
	client := http.Client{Transport: tr, CheckRedirect: func(next *http.Request, seen []*http.Request) error {
		if next.URL.Scheme != "https" || next.URL.Hostname() != "models.dev" || len(seen) > 4 {
			return errors.New("redirect refused")
		}
		return nil
	}}
	failed := func() ([]byte, int64) {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, -2
		}
		return nil, -1
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, modelsAddress, nil)
	if err != nil {
		return nil, -1
	}
	req.Header.Set("Accept", "application/json")
	res, err := client.Do(req)
	if err != nil {
		return failed()
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, -1
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return failed()
	}
	if len(body) == 0 || int64(len(body)) > limit {
		return nil, -1
	}
	return body, 0
}

// One proxied quota request. The decision to use a proxy was made once in
// outbound_proxy.blood; the proxy is required here so this path never connects
// directly. No request data, header or token is returned or logged.
type quotaRequest struct {
	URL       string      `json:"url"`
	Method    string      `json:"method"`
	Headers   [][2]string `json:"headers"`
	Body      []byte      `json:"body,omitempty"`
	TimeoutMS uint64      `json:"timeout_ms"`
	Proxy     string      `json:"proxy"`
	// The largest body, 1 MiB when it is not given.
	Limit int64 `json:"limit,omitempty"`
}

type quotaReply struct {
	Status     int    `json:"status,omitempty"`
	Body       []byte `json:"body,omitempty"`
	RetryAfter string `json:"retry_after,omitempty"`
	GRPCStatus string `json:"grpc_status,omitempty"`
	Location   string `json:"location,omitempty"`
	Timeout    bool   `json:"timeout,omitempty"`
	Failed     bool   `json:"failed,omitempty"`
	Code       string `json:"code,omitempty"`
}

// Names a failure as Node.js would.
func quotaCode(err error) string {
	var dns *net.DNSError
	switch {
	case errors.Is(err, syscall.ECONNREFUSED):
		return "ECONNREFUSED"
	case errors.As(err, &dns):
		return "ENOTFOUND"
	}
	return "UND_ERR_SOCKET"
}

func quotaHeaderSafe(name, value string) bool {
	if name == "" || len(name) > 128 || len(value) > 16384 {
		return false
	}
	for i := 0; i < len(name); i++ {
		c := name[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	for i := 0; i < len(value); i++ {
		if value[i] < 32 && value[i] != '\t' || value[i] == 127 {
			return false
		}
	}
	return true
}

func quotaFetch(q quotaRequest) quotaReply {
	failed := quotaReply{Failed: true}
	if q.Limit <= 0 {
		q.Limit = 1 << 20
	}
	if q.Method != http.MethodGet && q.Method != http.MethodPost && q.Method != http.MethodHead || q.TimeoutMS == 0 || q.TimeoutMS > 60000 ||
		len(q.Headers) > 64 || strings.TrimSpace(q.Proxy) == "" {
		return failed
	}
	via, ok := outboundProxyURL(q.Proxy)
	if !ok || via == nil {
		return failed
	}
	u, err := url.Parse(q.URL)
	if err != nil || u.Scheme != "https" && u.Scheme != "http" || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.Opaque != "" {
		return failed
	}
	var body io.Reader
	if len(q.Body) > 0 {
		body = bytes.NewReader(q.Body)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(q.TimeoutMS)*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, q.Method, u.String(), body)
	if err != nil {
		return failed
	}
	for _, header := range q.Headers {
		if !quotaHeaderSafe(header[0], header[1]) {
			return failed
		}
		req.Header.Add(header[0], header[1])
	}
	tr := &http.Transport{Proxy: http.ProxyURL(via), DisableCompression: true, MaxResponseHeaderBytes: 100 << 10}
	defer tr.CloseIdleConnections()
	// The default TLS configuration verifies the host name and trusted roots.
	client := &http.Client{Transport: tr, CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
	res, err := client.Do(req)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) || os.IsTimeout(err) {
			return quotaReply{Timeout: true}
		}
		return quotaReply{Failed: true, Code: quotaCode(err)}
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, q.Limit+1))
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) || errors.Is(err, context.DeadlineExceeded) || os.IsTimeout(err) {
			return quotaReply{Timeout: true}
		}
		return failed
	}
	if int64(len(raw)) > q.Limit {
		return failed
	}
	return quotaReply{Status: res.StatusCode, Body: raw, RetryAfter: res.Header.Get("Retry-After"), GRPCStatus: res.Header.Get("Grpc-Status"), Location: res.Header.Get("Location")}
}

//export ocfetch_quota
func ocfetch_quota(input unsafe.Pointer, n C.uint64_t, output unsafe.Pointer, capacity C.uint64_t) C.uint64_t {
	if n > 8<<20 || capacity == 0 || capacity > 64<<20 || input == nil || output == nil {
		return 0
	}
	var q quotaRequest
	if json.Unmarshal(C.GoBytes(input, C.int(n)), &q) != nil {
		return 0
	}
	reply := quotaFetch(q)
	raw, err := json.Marshal(reply)
	if err != nil || len(raw) == 0 || len(raw) > int(capacity) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(output), len(raw)), raw))
}

// Copies the bytes of a finished download and releases them.
//
//export ocfetch_models_read
func ocfetch_models_read(id C.uint64_t, out unsafe.Pointer, size C.uint64_t) {
	copy(unsafe.Slice((*byte)(out), int(size)), cgo.Handle(id).Value().(*modelsJob).body)
	cgo.Handle(id).Delete()
}

//export ocfetch_models_stop
func ocfetch_models_stop() { modelsStop() }

// Requests to source control services. One call carries several requests, which
// run together, and the proxy of each was chosen by the caller.
type forgeRequest struct {
	URL      string      `json:"url"`
	Method   string      `json:"method"`
	Headers  [][2]string `json:"headers"`
	Body     *[]byte     `json:"body"`
	MS       uint64      `json:"ms"`
	Redirect string      `json:"redirect"`
	Max      int64       `json:"max"`
	Proxy    string      `json:"proxy"`
	// A good answer comes as a stream: the body holds its first bytes only.
	Stream bool `json:"stream"`
}

type forgeReply struct {
	Status  int         `json:"status"`
	Headers [][2]string `json:"headers"`
	Body    []byte      `json:"body"`
	Stream  uint64      `json:"stream"`
	URL     string      `json:"url"`
	// timeout, network, redirect, blocked or large.
	Error string `json:"error"`
	// What Node says about a network failure.
	Why string `json:"why"`
}

// A file on its way from a service to a browser. Whoever reads slowly slows the
// service down: no more than forgeStreamHeld waits here.
const (
	// What a service sent with its first bytes. At least 12 of them, enough to tell the kind of a picture.
	forgeStreamHead = 64 << 10
	forgeStreamHeld = 1 << 20
)

type forgeStream struct {
	mu     sync.Mutex
	room   *sync.Cond
	held   []byte
	ended  bool
	failed bool
	closed bool
	cancel context.CancelFunc
}

var (
	forgeStreamsMu sync.Mutex
	forgeStreams   = map[uint64]*forgeStream{}
	forgeStreamsN  uint64
)

// Takes the body over and returns its first bytes.
func forgeStreamOpen(body io.ReadCloser, cancel context.CancelFunc, done func()) (uint64, []byte, error) {
	head := make([]byte, forgeStreamHead)
	n, err := io.ReadAtLeast(body, head, 12)
	whole := err == io.EOF || err == io.ErrUnexpectedEOF
	if err != nil && !whole {
		return 0, nil, err
	}
	s := &forgeStream{held: append([]byte(nil), head[:n]...), ended: whole, cancel: cancel}
	s.room = sync.NewCond(&s.mu)
	forgeStreamsMu.Lock()
	forgeStreamsN++
	id := forgeStreamsN
	forgeStreams[id] = s
	forgeStreamsMu.Unlock()
	go func() {
		defer done()
		part := make([]byte, 64<<10)
		for !whole {
			n, err := body.Read(part)
			s.mu.Lock()
			for len(s.held) > forgeStreamHeld && !s.closed {
				s.room.Wait()
			}
			s.held = append(s.held, part[:n]...)
			s.ended = err != nil
			s.failed = err != nil && err != io.EOF
			stop := s.ended || s.closed
			s.mu.Unlock()
			if stop {
				return
			}
		}
	}()
	return id, head[:n], nil
}

// Bytes written to out, 0 when none are here yet, -1 after the last one, -2 when the file broke off.
//
//export ocfetch_stream_read
func ocfetch_stream_read(id C.uint64_t, out unsafe.Pointer, size C.uint64_t) C.int64_t {
	forgeStreamsMu.Lock()
	s := forgeStreams[uint64(id)]
	forgeStreamsMu.Unlock()
	if s == nil || out == nil || size == 0 {
		return -2
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.held) > 0 {
		n := copy(unsafe.Slice((*byte)(out), int(size)), s.held)
		s.held = s.held[n:]
		if len(s.held) == 0 {
			s.held = nil
		}
		s.room.Signal()
		return C.int64_t(n)
	}
	if s.failed {
		return -2
	}
	if s.ended {
		return -1
	}
	return 0
}

//export ocfetch_stream_close
func ocfetch_stream_close(id C.uint64_t) {
	forgeStreamsMu.Lock()
	s := forgeStreams[uint64(id)]
	delete(forgeStreams, uint64(id))
	forgeStreamsMu.Unlock()
	if s == nil {
		return
	}
	s.mu.Lock()
	s.closed = true
	s.held = nil
	s.room.Signal()
	s.mu.Unlock()
	s.cancel()
}

func forgeWhy(err error) string {
	var name *net.DNSError
	if errors.As(err, &name) {
		if name.IsNotFound {
			return "getaddrinfo ENOTFOUND " + name.Name
		}
		return "getaddrinfo EAI_AGAIN " + name.Name
	}
	var op *net.OpError
	if errors.As(err, &op) && op.Op == "dial" && op.Addr != nil {
		for _, known := range []struct {
			code syscall.Errno
			name string
		}{{syscall.ECONNREFUSED, "ECONNREFUSED"}, {syscall.EHOSTUNREACH, "EHOSTUNREACH"}, {syscall.ENETUNREACH, "ENETUNREACH"}} {
			if errors.Is(err, known.code) {
				return "connect " + known.name + " " + op.Addr.String()
			}
		}
	}
	if errors.Is(err, syscall.ECONNRESET) {
		return "read ECONNRESET"
	}
	return ""
}

// Trusts the extra certificates Node took from NODE_EXTRA_CA_CERTS: servers of
// a company often have their own.
var forgeRoots = sync.OnceValue(func() *tls.Config {
	extra, err := os.ReadFile(os.Getenv("NODE_EXTRA_CA_CERTS"))
	if err != nil {
		return nil
	}
	pool, err := x509.SystemCertPool()
	if err != nil {
		pool = x509.NewCertPool()
	}
	pool.AppendCertsFromPEM(extra)
	return &tls.Config{RootCAs: pool}
})

var errForgeRedirect = errors.New("redirect refused")

func sameOrigin(a, b *url.URL) bool {
	port := func(u *url.URL) string {
		if u.Port() != "" {
			return u.Port()
		}
		if u.Scheme == "https" {
			return "443"
		}
		return "80"
	}
	return a.Scheme == b.Scheme && strings.EqualFold(a.Hostname(), b.Hostname()) && port(a) == port(b)
}

// Ports fetch of Node never opens.
var forgePorts = func() map[string]bool {
	out := map[string]bool{}
	for _, port := range strings.Fields("1 7 9 11 13 15 17 19 20 21 22 23 25 37 42 43 53 69 77 79 87 95 101 102 103 104 109 110 111 113 115 117 119 123 135 137 139 143 161 179 389 427 465 512 513 514 515 526 530 531 532 540 548 554 556 563 587 601 636 989 990 993 995 1719 1720 1723 2049 3659 4045 4190 5060 5061 6000 6566 6665 6666 6667 6668 6669 6679 6697 10080") {
		out[port] = true
	}
	return out
}()

func forgeFetch(q forgeRequest, gone <-chan struct{}) (out forgeReply) {
	failed := forgeReply{Error: "network"}
	u, err := url.Parse(q.URL)
	if err != nil || u.Scheme != "https" && u.Scheme != "http" || u.Hostname() == "" {
		return failed
	}
	if forgePorts[u.Port()] {
		return forgeReply{Error: "blocked"}
	}
	via, ok := outboundProxyURL(q.Proxy)
	if !ok {
		return failed
	}
	ctx, cancel := context.WithCancel(modelsLife)
	if q.Stream {
		// The time is for the answer and its first bytes. The rest may take as long as it takes.
		late := false
		timer := time.NewTimer(time.Duration(q.MS) * time.Millisecond)
		if q.MS == 0 {
			timer.Stop()
		}
		began, watched := make(chan struct{}), make(chan struct{})
		end := cancel
		go func() {
			defer close(watched)
			defer timer.Stop()
			select {
			case <-timer.C:
				late = true
				end()
			case <-gone:
				end()
			case <-began:
			}
		}()
		defer func() {
			close(began)
			<-watched
			// It ran out just as the first bytes came.
			if late && out.Stream != 0 {
				ocfetch_stream_close(C.uint64_t(out.Stream))
				out = forgeReply{Error: "timeout"}
			}
		}()
	} else if q.MS > 0 {
		cancel()
		ctx, cancel = context.WithTimeout(modelsLife, time.Duration(q.MS)*time.Millisecond)
	}
	// A stream outlives this call and then cleans up after itself.
	streams := false
	defer func() {
		if !streams {
			cancel()
		}
	}()
	var body io.Reader
	if q.Body != nil {
		body = bytes.NewReader(*q.Body)
	}
	req, err := http.NewRequestWithContext(ctx, q.Method, u.String(), body)
	if err != nil {
		return failed
	}
	for _, header := range q.Headers {
		if !quotaHeaderSafe(header[0], header[1]) {
			return failed
		}
		req.Header.Add(header[0], header[1])
	}
	// What fetch of Node sends when the caller names nothing.
	for _, header := range [][2]string{{"Accept", "*/*"}, {"Accept-Language", "*"}, {"Sec-Fetch-Mode", "cors"}, {"User-Agent", "node"}} {
		if req.Header.Get(header[0]) == "" {
			req.Header.Set(header[0], header[1])
		}
	}
	tr := &http.Transport{MaxResponseHeaderBytes: 1 << 20, TLSClientConfig: forgeRoots().Clone()}
	if via != nil {
		tr.Proxy = http.ProxyURL(via)
	}
	defer func() {
		if !streams {
			tr.CloseIdleConnections()
		}
	}()
	client := &http.Client{Transport: tr, CheckRedirect: func(next *http.Request, seen []*http.Request) error {
		if q.Redirect == "manual" {
			return http.ErrUseLastResponse
		}
		if q.Redirect == "error" || len(seen) > 20 {
			return errForgeRedirect
		}
		if q.Body == nil {
			sameMethod(next, seen, nil)
		} else {
			sameMethod(next, seen, *q.Body)
		}
		// Go copies the first headers again on every hop, so one foreign hop is enough.
		foreign := !sameOrigin(next.URL, seen[len(seen)-1].URL)
		for i := 1; i < len(seen); i++ {
			foreign = foreign || !sameOrigin(seen[i].URL, seen[i-1].URL)
		}
		if foreign {
			for _, name := range []string{"Authorization", "Proxy-Authorization", "Cookie"} {
				next.Header.Del(name)
			}
		}
		next.Header.Del("Referer")
		return nil
	}}
	res, err := client.Do(req)
	if err != nil {
		if errors.Is(err, errForgeRedirect) {
			return forgeReply{Error: "redirect"}
		}
		if ctx.Err() != nil || os.IsTimeout(err) && q.MS > 0 {
			return forgeReply{Error: "timeout"}
		}
		failed.Why = forgeWhy(err)
		return failed
	}
	defer func() {
		if !streams {
			res.Body.Close()
		}
	}()
	out = forgeReply{Status: res.StatusCode, URL: res.Request.URL.String()}
	for name, values := range res.Header {
		out.Headers = append(out.Headers, [2]string{strings.ToLower(name), strings.Join(values, ", ")})
	}
	if q.Stream && res.StatusCode >= 200 && res.StatusCode < 300 {
		id, head, err := forgeStreamOpen(res.Body, cancel, func() {
			res.Body.Close()
			cancel()
			tr.CloseIdleConnections()
		})
		if err != nil {
			out.Error = "network"
			if ctx.Err() != nil {
				out.Error = "timeout"
			}
			return out
		}
		streams = true
		out.Stream, out.Body = id, head
		return out
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, q.Max+1))
	if err != nil {
		if ctx.Err() != nil {
			out.Error = "timeout"
		} else {
			out.Error = "network"
		}
		return out
	}
	if int64(len(raw)) > q.Max {
		out.Error = "large"
		return out
	}
	out.Body = raw
	return out
}

// Nobody waits for these requests any more. Their end is still asked for and read.
// Only files that pass through stop early.
//
//export ocfetch_forge_leave
func ocfetch_forge_leave(id C.uint64_t) {
	if job := cgo.Handle(id).Value().(*modelsJob); job.cancel != nil {
		job.cancel()
	}
}

// Starts the requests and returns at once. Ask ocfetch_models_state for the end
// and take the replies, a JSON list, with ocfetch_models_read.
//
//export ocfetch_forge
func ocfetch_forge(input unsafe.Pointer, n C.uint64_t) C.uint64_t {
	var asks []forgeRequest
	gone := make(chan struct{})
	job := &modelsJob{done: make(chan struct{}), cancel: sync.OnceFunc(func() { close(gone) })}
	if input == nil || json.Unmarshal(unsafe.Slice((*byte)(input), int(n)), &asks) != nil {
		job.code = -1
		close(job.done)
		return C.uint64_t(cgo.NewHandle(job))
	}
	go func() {
		defer close(job.done)
		replies := make([]forgeReply, len(asks))
		var wait sync.WaitGroup
		for i := range asks {
			wait.Add(1)
			go func(i int) {
				defer wait.Done()
				replies[i] = forgeFetch(asks[i], gone)
			}(i)
		}
		wait.Wait()
		raw, err := json.Marshal(replies)
		if err != nil {
			job.code = -1
			return
		}
		job.body = raw
	}()
	return C.uint64_t(cgo.NewHandle(job))
}
