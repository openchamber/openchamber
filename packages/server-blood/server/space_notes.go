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
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unsafe"
)

// Ids of spaces whose setup moved on. The Blood loop collects them and tells
// the windows. No command, output or exit code passes here.
var spaceNotes struct {
	sync.Mutex
	setup []string
}

func setupNote(id string) {
	spaceNotes.Lock()
	defer spaceNotes.Unlock()
	// Windows only read the list again, so one more note adds nothing.
	if len(spaceNotes.setup) < 128 {
		spaceNotes.setup = append(spaceNotes.setup, id)
	}
}

//export ocspaceio_setup_notes
func ocspaceio_setup_notes(out *C.char, size C.uint64_t) C.uint64_t {
	spaceNotes.Lock()
	defer spaceNotes.Unlock()
	if len(spaceNotes.setup) == 0 {
		return 0
	}
	data, err := json.Marshal(spaceNotes.setup)
	if err != nil || len(data) > int(size) {
		return 0
	}
	copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), len(data)), data)
	spaceNotes.setup = nil
	return C.uint64_t(len(data))
}

// A follower holds one connection to the control stream of the server inside a
// space. Blood names the container each time and judges every frame. When the
// connection ends, only Blood decides whether to open another.
type spaceNote struct {
	ID   string `json:"id"`
	Kind string `json:"kind"`
	Data string `json:"data"`
}

type spaceFollower struct {
	call    *spaceCall
	renamed bool
}

const (
	followEvent  = 16 << 20
	followQueued = 32 << 20
	followStall  = time.Minute
	followTitle  = 10 * time.Second
)

var spaceFollow = struct {
	sync.Mutex
	live  map[string]*spaceFollower
	notes []spaceNote
	size  int
}{live: make(map[string]*spaceFollower)}

// The caller holds the lock.
func followNote(id, kind, data string) {
	spaceFollow.notes = append(spaceFollow.notes, spaceNote{id, kind, data})
	spaceFollow.size += len(data)
}

//export ocspaceio_follow
func ocspaceio_follow(p *C.char, n C.uint64_t) C.int32_t {
	var c struct {
		ID   string
		Argv []string
	}
	if n > 65536 || json.Unmarshal(C.GoBytes(unsafe.Pointer(p), C.int(n)), &c) != nil || c.ID == "" ||
		len(c.Argv) < 2 || !filepath.IsAbs(c.Argv[0]) || !followStart(c.ID, c.Argv) {
		return 0
	}
	return 1
}

func followStart(id string, argv []string) bool {
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if spaceFollow.live[id] != nil {
		return false
	}
	ctx, cancel := context.WithCancel(context.Background())
	f := &spaceFollower{call: &spaceCall{ctx: ctx, cancel: cancel, argv: argv}}
	f.call.ID = id
	spaceFollow.live[id] = f
	spaceRegistry.running.Add(1)
	go func() {
		defer spaceRegistry.running.Done()
		f.run()
		cancel()
		spaceFollow.Lock()
		defer spaceFollow.Unlock()
		delete(spaceFollow.live, f.call.ID)
		followNote(f.call.ID, "gone", "")
	}()
	return true
}

//export ocspaceio_unfollow
func ocspaceio_unfollow() {
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	for _, f := range spaceFollow.live {
		f.call.cancel()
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

func (f *spaceFollower) get(ctx context.Context, s *spaceSession, path, accept string) *http.Response {
	cookie, code := f.call.login(s, "")
	for attempt := 0; code == "" && attempt < 2; attempt++ {
		req, _ := http.NewRequestWithContext(ctx, "GET", "http://"+spaceHost+path, nil)
		req.Header.Set("Accept", accept)
		req.Header.Set("Accept-Encoding", "identity")
		req.Header.Set("Cookie", cookie)
		res, err := f.call.roundTrip(req)
		if err != nil {
			return nil
		}
		if res.StatusCode == 200 {
			return res
		}
		res.Body.Close()
		if res.StatusCode != 401 {
			return nil
		}
		cookie, code = f.call.login(s, cookie)
	}
	return nil
}

func (f *spaceFollower) run() {
	s := &spaceSession{lock: make(chan struct{}, 1)}
	res := f.get(f.call.ctx, s, "/api/openchamber/events", "text/event-stream")
	if res == nil {
		return
	}
	defer res.Body.Close()
	if !strings.HasPrefix(strings.ToLower(res.Header.Get("Content-Type")), "text/event-stream") {
		return
	}
	spaceFollow.Lock()
	followNote(f.call.ID, "connected", "")
	spaceFollow.Unlock()
	spaceRegistry.running.Add(1)
	go func() {
		defer spaceRegistry.running.Done()
		f.title(s)
	}()
	stall := time.AfterFunc(followStall, f.call.cancel)
	defer stall.Stop()
	f.read(bufio.NewReaderSize(res.Body, 65536), func() { stall.Reset(followStall) })
}

// The agent may have named the task before this connection. A newer name from
// the stream wins over this read.
func (f *spaceFollower) title(s *spaceSession) {
	ctx, cancel := context.WithTimeout(f.call.ctx, followTitle)
	defer cancel()
	res := f.get(ctx, s, "/api/openchamber/space-task-title", "application/json")
	if res == nil {
		return
	}
	defer res.Body.Close()
	var body struct{ Title string }
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1025))
	if err != nil || len(raw) > 1024 || json.Unmarshal(raw, &body) != nil || body.Title == "" {
		return
	}
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if !f.renamed && f.call.ctx.Err() == nil {
		followNote(f.call.ID, "title", body.Title)
	}
}

func (f *spaceFollower) read(src *bufio.Reader, heard func()) {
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

// False ends the connection. Windows read everything again after the next one,
// so a backlog Blood does not collect loses nothing.
func (f *spaceFollower) event(raw string) bool {
	var head struct{ Type string }
	if raw == "" || json.Unmarshal([]byte(raw), &head) != nil {
		return true
	}
	renamed := head.Type == "openchamber:space-task-title.updated"
	if !renamed && head.Type != "openchamber:message-queue.updated" {
		return true
	}
	spaceFollow.Lock()
	defer spaceFollow.Unlock()
	if f.call.ctx.Err() != nil || spaceFollow.size+len(raw) > followQueued {
		return false
	}
	f.renamed = f.renamed || renamed
	followNote(f.call.ID, "event", raw)
	return true
}
