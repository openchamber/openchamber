package main

// #include <stdint.h>
import "C"

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"
)

// Two streams of the server inside each space: what its OpenCode says and what
// its own server tells windows. Blood names the command that reaches the space
// and judges every frame. Once a stream ends, only Blood decides whether to
// open another.
type spaceNote struct {
	ID   string `json:"id"`
	Path string `json:"path"`
	Kind string `json:"kind"`
	Data string `json:"data"`
	// When a reading started, in milliseconds.
	At int64 `json:"at"`
}

type spaceFollower struct {
	id, path string
	argv     []string
	ctx      context.Context
	cancel   context.CancelFunc
	silent   atomic.Bool
}

const (
	followEvents = "/api/event"
	followEvent  = 16 << 20
	followQueued = 32 << 20
	// A line with no byte for this long is taken for dead and opened again.
	followStall   = 20 * time.Second
	controlStall  = time.Minute
	followReading = 10 * time.Second
	followStatus  = 4 << 20
	followTitle   = 1024
)

var spaceFollow = struct {
	sync.Mutex
	live  map[string]*spaceFollower
	notes []spaceNote
	size  int
}{live: make(map[string]*spaceFollower)}

// The caller holds the lock.
func (f *spaceFollower) note(kind, data string, at int64) {
	spaceFollow.notes = append(spaceFollow.notes, spaceNote{f.id, f.path, kind, data, at})
	spaceFollow.size += len(data)
}

//export ocspaceio_follow
func ocspaceio_follow(p *C.char, n C.uint64_t) C.int32_t {
	var c struct {
		ID, Path string
		Argv     []string
	}
	if n > 65536 || json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &c) != nil || c.ID == "" ||
		len(c.Argv) < 2 || !followStart(c.ID, c.Path, c.Argv) {
		return 0
	}
	return 1
}

func followStart(id, path string, argv []string) bool {
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	key := id + path
	if spaceFollow.live[key] != nil {
		return false
	}
	f := &spaceFollower{id: id, path: path, argv: argv}
	f.ctx, f.cancel = context.WithCancel(context.Background())
	spaceFollow.live[key] = f
	spaceRegistry.Lock()
	spaceRegistry.running.Add(1)
	spaceRegistry.Unlock()
	go func() {
		defer spaceRegistry.running.Done()
		why := f.run()
		// Nobody stopped a line that went silent: it was lost.
		stopped := f.ctx.Err() != nil && !f.silent.Load()
		f.cancel()
		spaceFollow.Lock()
		defer spaceFollow.Unlock()
		delete(spaceFollow.live, key)
		if stopped && why == "" {
			why = "stopped"
		}
		f.note("gone", why, 0)
	}()
	return true
}

// Ends the streams of one space, or all of them.
//
//export ocspaceio_unfollow
func ocspaceio_unfollow(p *C.char, n C.uint64_t) {
	followStop(string(C.GoBytes(unsafe.Pointer(p), C.int(n))))
}

func followStop(id string) {
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	for _, f := range spaceFollow.live {
		if id == "" || f.id == id {
			f.cancel()
		}
	}
}

//export ocspaceio_follow_notes
func ocspaceio_follow_notes(out *C.char, size C.uint64_t) C.uint64_t {
	return C.uint64_t(followTake(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(size))))
}

// Answers the size of what waits and hands it over only when it fits.
func followTake(out []byte) int {
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if len(spaceFollow.notes) == 0 {
		return 0
	}
	data, err := json.Marshal(spaceFollow.notes)
	if err != nil {
		return 0
	}
	if len(data) <= len(out) {
		copy(out, data)
		spaceFollow.notes, spaceFollow.size = nil, 0
	}
	return len(data)
}

func (f *spaceFollower) get(ctx context.Context, path, accept string) (*http.Response, error) {
	spaceRegistry.Lock()
	s := spaceSessionFor(f.id, f.argv)
	spaceRegistry.Unlock()
	cookie, err := s.login(ctx, "")
	for attempt := 0; err == nil; attempt++ {
		req, _ := http.NewRequestWithContext(ctx, "GET", "http://"+spaceHost+path, nil)
		req.Header.Set("Accept", accept)
		res, err := s.send(req, cookie, true)
		if err != nil {
			return nil, err
		}
		if res.StatusCode != 401 {
			return res, nil
		}
		spaceDrain(res)
		if attempt > 0 {
			return nil, spaceRefusedAgain()
		}
		if cookie, err = s.login(ctx, cookie); err != nil {
			return nil, err
		}
	}
	return nil, err
}

func (f *spaceFollower) run() string {
	res, err := f.get(f.ctx, f.path, "text/event-stream")
	if err != nil {
		return spaceFaultOf(err).code
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || !strings.Contains(res.Header.Get("Content-Type"), "text/event-stream") {
		return "status " + res.Status
	}
	spaceFollow.Lock()
	f.note("connected", "", 0)
	spaceFollow.Unlock()
	spaceRegistry.Lock()
	spaceRegistry.running.Add(1)
	spaceRegistry.Unlock()
	go func() {
		defer spaceRegistry.running.Done()
		if f.path == followEvents {
			f.status()
		} else {
			f.read("title", "/api/openchamber/space-task-title", followTitle)
		}
	}()
	quiet := controlStall
	if f.path == followEvents {
		quiet = followStall
	}
	stall := time.AfterFunc(quiet, func() {
		f.silent.Store(true)
		f.cancel()
	})
	defer stall.Stop()
	f.frames(bufio.NewReaderSize(res.Body, 65536), func() { stall.Reset(quiet) })
	return ""
}

func (f *spaceFollower) status() {
	why := ""
	for _, wait := range []time.Duration{0, 250 * time.Millisecond, 500 * time.Millisecond} {
		select {
		case <-f.ctx.Done():
			return
		case <-time.After(wait):
		}
		if why = f.read("status", "/api/sessions/status", followStatus); why == "" {
			return
		}
	}
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if f.ctx.Err() == nil {
		f.note("unread", why, 0)
	}
}

func (f *spaceFollower) read(kind, path string, limit int64) string {
	ctx, cancel := context.WithTimeout(f.ctx, followReading)
	defer cancel()
	at := time.Now().UnixMilli()
	res, err := f.get(ctx, path, "application/json")
	if err != nil {
		return spaceFaultOf(err).code
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "status " + res.Status[:min(3, len(res.Status))]
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || int64(len(raw)) > limit {
		return "the answer is too large"
	}
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if f.ctx.Err() == nil {
		f.note(kind, string(raw), at)
	}
	return ""
}

func (f *spaceFollower) frames(src *bufio.Reader, heard func()) {
	var event []byte
	for {
		line, err := src.ReadSlice('\n')
		if err != nil && err != bufio.ErrBufferFull {
			return
		}
		heard()
		if len(event)+len(line) > followEvent {
			return
		}
		event = append(event, line...)
		if err != nil || !bytes.HasSuffix(event, []byte("\n\n")) && !bytes.HasSuffix(event, []byte("\r\n\r\n")) {
			continue
		}
		var data []string
		for _, row := range strings.Split(string(event), "\n") {
			if value, ok := strings.CutPrefix(strings.TrimSuffix(row, "\r"), "data:"); ok {
				data = append(data, strings.TrimPrefix(value, " "))
			}
		}
		event = event[:0]
		if !f.event(strings.Join(data, "\n")) {
			return
		}
	}
}

var followControl = map[string]bool{
	"openchamber:message-queue.updated":     true,
	"openchamber:auto-review.updated":       true,
	"openchamber:lead-overview-changed":     true,
	"openchamber:lead-brief-changed":        true,
	"openchamber:terminal-sessions-changed": true,
	"openchamber:space-task-title.updated":  true,
}

// False ends the stream. Windows read everything again after the next one, so a
// backlog Blood does not collect loses nothing.
func (f *spaceFollower) event(raw string) bool {
	var head struct{ Type string }
	if raw == "" || json.Unmarshal([]byte(raw), &head) != nil {
		return true
	}
	if f.path != followEvents && !followControl[head.Type] || head.Type == "server.heartbeat" || head.Type == "server.connected" {
		return true
	}
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if f.ctx.Err() != nil || spaceFollow.size+len(raw) > followQueued {
		return false
	}
	f.note("event", raw, 0)
	return true
}
