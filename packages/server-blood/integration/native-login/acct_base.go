package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf16"
)

// The accounts of a server without a supervisor: main's openchamber-account,
// account-keys and account-sync. Files named acct_* follow those modules
// function by function, so a question about the behaviour is answered there.
//
// main runs on one event loop: state changes only between two awaits. Here
// every function runs with acctRuntime.mu held, and await releases it around
// the network and slow keys. Nothing may hold state across an await that main
// would not.
type acctRuntime struct {
	tasks acctTaskDevices
	mu    sync.Mutex
	dir   string
	// Where package-manager.ts keeps the install id.
	configDir string
	// The OpenCode configuration and the home of this person.
	code, home string
	api, relay string
	device     acctDeviceInfo
	blocked    bool
	stopped    bool

	flow      *acctFlow
	startSeq  int
	reachable bool
	checking  chan struct{}
	holder    string
	leaseEnd  *time.Timer
	every     []*time.Ticker

	beats struct {
		timer   *time.Timer
		running chan struct{}
		again   bool
		claimed struct {
			token string
			at    float64
		}
	}
	host     acctHostFacts
	hosted   bool
	openCode atomic.Pointer[acctOpenCode]

	entries  []*acctEntry
	roots    map[string]acctRoot
	syncing  string
	heads    map[string]string
	refused  map[string]bool
	channels map[string]*acctChannel

	sync       *acctSync
	asked      int
	asks       map[int]chan any
	memoryGate chan struct{}
	turns      map[int]chan struct{}
	turn       int
	// What other machines said about their chats, drafts somebody has open and
	// how many chat changes this server saw.
	folders   acctReports
	opening   map[string]int
	chatEdits atomic.Int64
	// The same for what OpenCode says about its provider keys.
	loginEdits atomic.Int64
	shown      *acctProjected

	events []string
	woken  chan struct{}
}

type acctFail struct {
	kind, code, msg string
	status          int
	enrolment       string
}

func (f *acctFail) Error() string { return f.msg }

const (
	failCore       = "core"
	failCeremony   = "ceremony"
	failAPI        = "api"
	failAction     = "action"
	failUnreadable = "unreadable"
	failOther      = "other"
)

// main throws. The only recover is acctTry, where main has a catch.
func acctThrow(kind, code, msg string) { panic(&acctFail{kind: kind, code: code, msg: msg}) }
func acctRefuse(code string, status int, msg string) {
	panic(&acctFail{kind: failAction, code: code, status: status, msg: msg})
}

func acctTry(run func()) (failed *acctFail) {
	defer func() {
		switch v := recover().(type) {
		case nil:
		case *acctFail:
			failed = v
		default:
			failed = &acctFail{kind: failOther, msg: fmt.Sprint(v)}
		}
	}()
	run()
	return nil
}

func (r *acctRuntime) await(run func()) {
	r.mu.Unlock()
	defer r.mu.Lock()
	run()
}

func (r *acctRuntime) wait(done <-chan struct{}) {
	if done != nil {
		r.await(func() { <-done })
	}
}

func (r *acctRuntime) spawn(name string, run func()) {
	go func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if f := acctTry(run); f != nil {
			acctWarn(name, f.msg)
		}
	}()
}

func (r *acctRuntime) after(d time.Duration, name string, run func()) *time.Timer {
	return time.AfterFunc(d, func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if f := acctTry(run); f != nil {
			acctWarn(name, f.msg)
		}
	})
}

func acctWarn(name, message string) { fmt.Fprintf(os.Stderr, "[%s] %s\n", name, message) }

func acctNow() float64 { return float64(parityNow().UnixMilli()) }

// Pages that listen get each event in the order main would have sent it.
func (r *acctRuntime) emit(kind string, properties any) {
	r.events = append(r.events, string(acctJSON(struct {
		Type  string `json:"type"`
		Props any    `json:"properties"`
	}{kind, properties})))
	select {
	case r.woken <- struct{}{}:
	default:
	}
}

// JSON.stringify leaves these two characters alone, encoding/json does not.
func acctJSON(v any) []byte {
	raw := pageJSON(v)
	if !bytes.Contains(raw, []byte(`\u202`)) {
		return raw
	}
	out := make([]byte, 0, len(raw))
	for i := 0; i < len(raw); i++ {
		if raw[i] == '\\' && i+5 < len(raw) {
			if text := string(raw[i : i+6]); text == `\u2028` || text == `\u2029` {
				out = append(out, 0xe2, 0x80, 0xa8+raw[i+5]-'8')
				i += 5
				continue
			}
			out = append(out, raw[i], raw[i+1])
			i++
			continue
		}
		out = append(out, raw[i])
	}
	return out
}

func acctPretty(v any) []byte {
	var out bytes.Buffer
	if json.Indent(&out, acctJSON(v), "", "  ") != nil {
		return nil
	}
	out.WriteByte('\n')
	return out.Bytes()
}

// writeFileAtomic of main with privateFile: a link stays a link.
func acctWrite(path string, raw []byte) {
	target := path
	if real, err := filepath.EvalSymlinks(path); err == nil {
		target = real
	}
	file, err := os.CreateTemp(filepath.Dir(target), filepath.Base(target)+".tmp-*")
	if err != nil {
		panic(err)
	}
	temp := file.Name()
	defer os.Remove(temp)
	_, err = file.Write(raw)
	_ = file.Chmod(0600) // A disk without modes refuses this.
	if err == nil {
		err = file.Sync()
	}
	if closed := file.Close(); err == nil {
		err = closed
	}
	if err == nil {
		err = os.Rename(temp, target)
	}
	if err != nil {
		panic(err)
	}
	if dir, err := os.Open(filepath.Dir(target)); err == nil {
		dir.Sync()
		dir.Close()
	}
}

func acctLength(text string) int { return len(utf16.Encode([]rune(text))) }

func acctCut(text string, size int) string {
	units := utf16.Encode([]rune(text))
	if len(units) <= size {
		return text
	}
	return string(utf16.Decode(units[:size]))
}

// What a service or a file sent, read field by field as main's schemas do.
// An unknown field is ignored and a wrong one makes the whole document bad.
type acctShape struct{ bad bool }

func acctParse(raw []byte) (value any, ok bool) {
	return value, json.Unmarshal(raw, &value) == nil
}

func (s *acctShape) fail() { s.bad = true }

func (s *acctShape) object(v any) map[string]any {
	m, ok := v.(map[string]any)
	if !ok {
		s.fail()
	}
	return m
}
func (s *acctShape) list(v any) []any {
	l, ok := v.([]any)
	if !ok {
		s.fail()
	}
	return l
}
func (s *acctShape) text(m map[string]any, key string) string {
	v, ok := m[key].(string)
	if !ok {
		s.fail()
	}
	return v
}
func (s *acctShape) filled(m map[string]any, key string) string {
	v := s.text(m, key)
	if v == "" {
		s.fail()
	}
	return v
}

// A field that may be null but never absent.
func (s *acctShape) nullable(m map[string]any, key string) *string {
	v, found := m[key]
	if !found {
		s.fail()
	}
	if v == nil {
		return nil
	}
	text := s.text(m, key)
	return &text
}

// A field that may be absent but never null.
func (s *acctShape) optional(m map[string]any, key string) *string {
	if _, found := m[key]; !found {
		return nil
	}
	text := s.text(m, key)
	return &text
}
func (s *acctShape) yes(m map[string]any, key string) bool {
	v, ok := m[key].(bool)
	if !ok {
		s.fail()
	}
	return v
}
func (s *acctShape) number(m map[string]any, key string) float64 {
	v, ok := m[key].(float64)
	if !ok {
		s.fail()
	}
	return v
}
func (s *acctShape) whole(m map[string]any, key string, low, high float64) float64 {
	v := s.number(m, key)
	if v != math.Trunc(v) || v < low || v > high {
		s.fail()
	}
	return v
}
func (s *acctShape) texts(m map[string]any, key string) []string {
	out := []string{}
	for _, v := range s.list(m[key]) {
		text, ok := v.(string)
		if !ok {
			s.fail()
		}
		out = append(out, text)
	}
	return out
}

// main's .catch(null).
func acctMaybe(m map[string]any, key string) *string {
	if v, ok := m[key].(string); ok {
		return &v
	}
	return nil
}

const acctSafe = float64(9007199254740991)

// One request to the account service. Status 0 is a service that did not
// answer. cut tells that a good answer broke off.
func (r *acctRuntime) send(method, path, token string, body any, limit time.Duration) (status int, raw []byte, cut bool) {
	var data []byte
	kind := ""
	switch v := body.(type) {
	case nil:
	case []byte:
		data, kind = v, "application/octet-stream"
	default:
		data, kind = acctJSON(v), "application/json"
	}
	api := r.api
	r.await(func() { status, raw, cut = acctFetch(api, method, path, token, data, kind, limit) })
	return status, raw, cut
}

func acctFetch(api, method, path, token string, body []byte, kind string, limit time.Duration) (int, []byte, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()
	target := path
	if !strings.Contains(path, "://") {
		target = api + path
	}
	var reader io.Reader
	if kind != "" {
		reader = bytes.NewReader(body)
	}
	req, err := http.NewRequestWithContext(ctx, method, target, reader)
	if err != nil {
		return 0, nil, false
	}
	if strings.HasPrefix(target, api+"/") {
		req.Header.Set("Accept", "application/json")
		if strings.HasPrefix(path, "/v1/sync") {
			// transport.ts leaves these two to fetch of Node.
			req.Header.Set("Accept", "*/*")
			req.Header.Set("User-Agent", "node")
		} else if agent := loginAgent.Load(); agent != nil {
			req.Header.Set("User-Agent", *agent)
		}
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
	}
	if kind != "" {
		req.Header.Set("Content-Type", kind)
	}
	client, ok := loginClientFor()
	if !ok {
		return 0, nil, false
	}
	patient := *client
	patient.Timeout = 0
	resp, err := patient.Do(req)
	if err != nil {
		return 0, nil, false
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case 301, 302, 303, 307, 308:
		return 0, nil, false
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 64<<20+1))
	if err != nil || len(raw) > 64<<20 {
		return resp.StatusCode, nil, true
	}
	return resp.StatusCode, raw, false
}

func acctOrigin(text string) string {
	u, err := url.Parse(text)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return ""
	}
	host := strings.ToLower(u.Host)
	if u.Scheme == "https" {
		host = strings.TrimSuffix(host, ":443")
	} else if u.Scheme == "http" {
		host = strings.TrimSuffix(host, ":80")
	}
	return strings.ToLower(u.Scheme) + "://" + host
}

func acctUnmarshal(raw []byte, out any) bool { return json.Unmarshal(raw, out) == nil }

// The order JavaScript sorts strings in: by UTF-16 units.
func acctBefore(a, b string) bool {
	return slices.Compare(utf16.Encode([]rune(a)), utf16.Encode([]rune(b))) < 0
}

// Where OpenCode answers now, for the kinds that keep their data in it.
type acctOpenCode struct{ url, auth string }
