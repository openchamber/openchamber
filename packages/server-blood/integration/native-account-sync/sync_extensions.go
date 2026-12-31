package main

// #include <stdint.h>
import "C"

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"sort"
	"sync"
	"sync/atomic"
	"unsafe"
)

func init() {
	syncRegister("extensions", syncAdapter{List: extensionList, Apply: extensionApply})
}

// Only the running GuestOwner can register release pins. Never deserialize
// these from an account item, profile or the replay journal.
type extensionPin struct {
	ID, Digest, Manifest, Panel, Entry string
	Archive                            []byte
}

type extensionState struct {
	ID       string `json:"id"`
	Digest   string `json:"digest"`
	Disabled bool   `json:"disabled"`
	Approved bool   `json:"approved"`
	Pending  bool   `json:"pending"`
}

type extensionView struct {
	Generation string           `json:"generation"`
	Rows       []extensionState `json:"rows"`
}

type extensionCall struct {
	request extensionView
	current func() bool
	done    chan []byte
}

type extensionOwner struct {
	dev, ino uint64
	root     string
	pins     map[string]extensionPin
	// One transaction owns the slot through its reply. At most one byte
	// can be in the pipe, so publishing under mu never waits for space.
	slot           chan struct{}
	mu             sync.Mutex
	pending        *extensionCall
	reader, writer *os.File
	stop           chan struct{}
	// Only touched by the single Blood consumer.
	active *extensionCall
}

var guestSync atomic.Pointer[extensionOwner]

func extensionHash(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}

func newExtensionOwner(dev, ino uint64, root string, pins []extensionPin) *extensionOwner {
	if dev == 0 || ino == 0 || root == "" || len(pins) == 0 {
		return nil
	}
	o := &extensionOwner{dev: dev, ino: ino, root: root, pins: map[string]extensionPin{}, slot: make(chan struct{}, 1), stop: make(chan struct{})}
	ids := map[string]bool{}
	for _, pin := range pins {
		key := "zip_" + pin.Digest
		if ids[pin.ID] || pin.ID == "" || o.pins[key].ID != "" || extensionHash(pin.Archive) != pin.Digest {
			return nil
		}
		o.pins[key] = pin
		ids[pin.ID] = true
	}
	var err error
	o.reader, o.writer, err = os.Pipe()
	if err != nil {
		return nil
	}
	return o
}

//export oc_sync_guest_open
func oc_sync_guest_open(dev, ino C.uint64_t, root unsafe.Pointer, n C.uint64_t, data unsafe.Pointer, size C.uint64_t) C.int32_t {
	var pins []extensionPin
	if n > 4096 || size > 12<<20 || json.Unmarshal(unsafe.Slice((*byte)(data), int(size)), &pins) != nil {
		return 0
	}
	o := newExtensionOwner(uint64(dev), uint64(ino), C.GoStringN((*C.char)(root), C.int(n)), pins)
	if o == nil {
		return 0
	}
	if !guestSync.CompareAndSwap(nil, o) {
		o.reader.Close()
		o.writer.Close()
		return 0
	}
	return 1
}

func (o *extensionOwner) shutdown() {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.writer == nil {
		return
	}
	close(o.stop)
	o.writer.Close() // EOF also wakes a consumer that has not started yet.
	o.writer = nil
	if o.pending != nil {
		o.pending.done <- nil
		o.pending = nil
	}
	// Only the consumer may complete an active transaction.
}

//export oc_sync_guest_close
func oc_sync_guest_close() {
	if o := guestSync.Load(); o != nil {
		o.shutdown()
	}
}

//export oc_sync_guest_reader
func oc_sync_guest_reader() C.int32_t {
	return C.int32_t(guestSync.Load().reader.Fd())
}

//export oc_sync_guest_finish
func oc_sync_guest_finish(raw C.int32_t) {
	o := guestSync.Load()
	o.shutdown()
	o.reader.Close()
	guestSync.CompareAndSwap(o, nil)
}

func (o *extensionOwner) publish(c *extensionCall) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.writer == nil {
		return false
	}
	o.pending = c
	if _, err := o.writer.Write([]byte{1}); err != nil {
		o.pending = nil
		return false
	}
	return true
}

//export oc_sync_guest_next
func oc_sync_guest_next(out unsafe.Pointer, n C.uint64_t) C.uint64_t {
	o := guestSync.Load()
	o.mu.Lock()
	c := o.pending
	o.pending = nil
	o.mu.Unlock()
	if c == nil {
		return 0
	}
	raw, err := json.Marshal(c.request)
	if err != nil || len(raw) > int(n) || !c.current() {
		c.done <- nil
		return 0
	}
	o.active = c
	copy(unsafe.Slice((*byte)(out), int(n)), raw)
	return C.uint64_t(len(raw))
}

//export oc_sync_guest_current
func oc_sync_guest_current() C.int32_t {
	o := guestSync.Load()
	if o != nil && o.active != nil && o.active.current() {
		return 1
	}
	return 0
}

//export oc_sync_guest_reply
func oc_sync_guest_reply(data unsafe.Pointer, n C.uint64_t) {
	o := guestSync.Load()
	var raw []byte
	if n <= 1<<20 {
		raw = C.GoBytes(data, C.int(n))
	}
	c := o.active
	o.active = nil
	c.done <- raw
}

func extensionBinding(p *syncAccount) *extensionOwner {
	o := guestSync.Load()
	if o == nil || p.binding.Dev != o.dev || p.binding.Inode != o.ino || p.root != o.root {
		return nil
	}
	return o
}

func (o *extensionOwner) call(ctx context.Context, p *syncAccount, request extensionView) (extensionView, error) {
	var view extensionView
	current := func() bool {
		select {
		case <-o.stop:
			return false
		default:
		}
		return ctx.Err() == nil && extensionBinding(p) == o && p.t.current()
	}
	c := &extensionCall{request, current, make(chan []byte, 1)}
	select {
	case <-ctx.Done():
		return view, accountUnavailable
	case <-o.stop:
		return view, accountUnavailable
	case o.slot <- struct{}{}:
	}
	defer func() { <-o.slot }()
	if !o.publish(c) {
		return view, accountUnavailable
	}
	// Never release the transaction while GuestOwner could still commit.
	if json.Unmarshal(<-c.done, &view) != nil || view.Generation == "" || view.Rows == nil || !current() {
		return view, accountUnavailable
	}
	return view, nil
}

// The approved ZIP has exactly these three files. The release launcher
// and installer metadata are not part of the portable package digest.
func (pin extensionPin) item(disabled, approved bool) *syncItem {
	var approval syncMap
	if approved {
		var tree []byte
		for _, pair := range [][2]string{{"index.html", pin.Panel}, {"package.json", pin.Manifest}, {"service.mjs", pin.Entry}} {
			tree = append(tree, syncJSON(pair)...)
		}
		approval = syncMap{"digest": extensionHash(tree), "granted": []string{"service"}, "scope": syncMap{"service": syncMap{"exec": []string{}, "sockets": []string{}}}}
	}
	source := syncMap{"type": "zip", "digest": pin.Digest, "archive": pin.Archive}
	return &syncItem{syncJSON(syncMap{"id": pin.ID, "source": source, "disabled": disabled, "approval": approval}), "application/json", syncMap{}}
}

func (o *extensionOwner) decode(key string, item *syncItem) (extensionState, bool) {
	pin, ok := o.pins[key]
	row := extensionState{ID: pin.ID, Digest: pin.Digest, Pending: item == nil, Disabled: item == nil}
	if !ok || item == nil {
		return row, ok
	}
	var flags struct {
		Disabled bool
		Approval *json.RawMessage
	}
	if len(item.Body) > 5000000 || item.ContentType != "application/json" || item.Meta == nil || len(item.Meta) != 0 || json.Unmarshal(item.Body, &flags) != nil {
		return row, false
	}
	row.Disabled, row.Approved = flags.Disabled, flags.Approval != nil
	return row, bytes.Equal(item.Body, pin.item(row.Disabled, row.Approved).Body)
}

func extensionValid(p *syncAccount, key string, item *syncItem) bool {
	o := extensionBinding(p)
	if o == nil {
		return false
	}
	_, ok := o.decode(key, item)
	return ok
}

func (o *extensionOwner) listing(v extensionView) (syncListing, error) {
	rows := syncListing{}
	seen := map[string]bool{}
	for _, r := range v.Rows {
		k := "zip_" + r.Digest
		pin, ok := o.pins[k]
		if !ok || pin.ID != r.ID || seen[k] || (r.Pending && !r.Disabled) {
			return nil, accountUnavailable
		}
		seen[k] = true
		if !r.Pending {
			rows[k] = pin.item(r.Disabled, r.Approved)
		}
	}
	return rows, nil
}

func extensionList(ctx context.Context, p *syncAccount) (syncListing, []string, error) {
	o := extensionBinding(p)
	if o == nil {
		return nil, nil, accountUnavailable
	}
	v, err := o.call(ctx, p, extensionView{Rows: []extensionState{}})
	if err != nil {
		return nil, nil, err
	}
	rows, err := o.listing(v)
	return rows, nil, err
}

func extensionSame(a, b *syncItem) bool {
	if a == nil || b == nil {
		return a == b
	}
	return bytes.Equal(a.Body, b.Body)
}

func extensionApply(ctx context.Context, p *syncAccount, before, after syncListing) error {
	o := extensionBinding(p)
	if o == nil || before == nil || after == nil {
		return accountUnavailable
	}
	v, err := o.call(ctx, p, extensionView{Rows: []extensionState{}})
	if err != nil {
		return err
	}
	rows, err := o.listing(v)
	if err != nil {
		return err
	}
	var keys []string
	for _, set := range []syncListing{before, after, rows} {
		for k, item := range set {
			if _, ok := o.decode(k, item); !ok {
				return accountUnavailable
			}
		}
	}
	for k := range o.pins {
		if extensionSame(rows[k], after[k]) {
			continue
		}
		if !extensionSame(rows[k], before[k]) {
			return syncChanged
		}
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		r, _ := o.decode(k, after[k])
		v, err = o.call(ctx, p, extensionView{v.Generation, []extensionState{r}})
		if err != nil {
			return err
		}
		rows, err = o.listing(v)
		if err != nil || !extensionSame(rows[k], after[k]) {
			return accountUnavailable
		}
	}
	return nil
}
