package main

import (
	"bytes"
	"compress/gzip"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"io"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode/utf8"
)

// A map that keeps the order of its keys, as an object of main does.
type acctMap[V any] struct {
	keys []string
	m    map[string]V
}

func (o *acctMap[V]) set(key string, v V) {
	if o.m == nil {
		o.m = map[string]V{}
	}
	if _, found := o.m[key]; !found {
		o.keys = append(o.keys, key)
	}
	o.m[key] = v
}
func (o *acctMap[V]) has(key string) bool { _, found := o.m[key]; return found }
func (o *acctMap[V]) drop(key string) {
	if !o.has(key) {
		return
	}
	delete(o.m, key)
	for i, k := range o.keys {
		if k == key {
			o.keys = append(o.keys[:i:i], o.keys[i+1:]...)
			return
		}
	}
}
func (o acctMap[V]) MarshalJSON() ([]byte, error) {
	out := []byte{'{'}
	for i, key := range o.keys {
		if i > 0 {
			out = append(out, ',')
		}
		out = append(append(append(out, acctJSON(key)...), ':'), acctJSON(o.m[key])...)
	}
	return append(out, '}'), nil
}

type acctSet = acctMap[struct{}]

func acctSetOf(keys ...string) acctSet {
	var out acctSet
	for _, key := range keys {
		out.set(key, struct{}{})
	}
	return out
}

const (
	failSync = "sync"
	failKeys = "keys"
)

// KeyAccess of one unlocked account storage.
type acctAccess struct {
	e                  *acctEntry
	first              *acctUnlocked
	device, space, inc string
}

func (r *acctRuntime) accessOf(e *acctEntry) *acctAccess {
	if !e.holds() {
		return nil
	}
	return &acctAccess{e, e.unlocked, e.device, e.space, e.unlocked.inc}
}

func (k *acctAccess) ring() acctRing {
	if k.e.unlocked != nil {
		return k.e.unlocked.ring
	}
	return k.first.ring
}
func (k *acctAccess) generation() uint32 { return k.ring().generation() }

func (k *acctAccess) refresh() {
	if f := acctTry(k.e.refresh); f != nil {
		panic(&acctFail{kind: failKeys, code: "keys-behind", msg: "Account keys could not be refreshed: " + f.msg})
	}
	if k.e.keys != "ready" || k.e.unlocked == nil || k.e.unlocked.inc != k.inc {
		panic(&acctFail{kind: failKeys, code: "keys-behind", msg: "Account keys could not be refreshed: Account keys are " + k.e.keys})
	}
}

// One storage object: account-core envelope.ts and object-id.ts.
type acctCodec struct {
	space, inc string
	id         []byte
	generation func() uint32
	key        func(uint32) []byte
}

func (k *acctAccess) codec() *acctCodec {
	return &acctCodec{k.space, k.inc, k.ring().id, k.generation, func(generation uint32) []byte {
		if generation > k.generation() {
			k.refresh()
		}
		if generation > k.generation() {
			panic(&acctFail{kind: failKeys, code: "keys-behind", msg: "Object written under key generation " + itoa(int(generation)) + ", which this device does not have yet"})
		}
		return k.ring().keys[generation-1]
	}}
}

func (c *acctCodec) oid(ns, key string) string {
	secret, err := hkdf.Key(sha256.New, c.id, acctSalt(c.space, c.inc), loginLabel+"id "+ns, 32)
	if err != nil {
		panic(err)
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(key))
	return page64(mac.Sum(nil)[:16])
}

func (c *acctCodec) aad(fixed []byte, ns, oid string) []byte {
	return pageAAD(loginLabel+"object", string(fixed[:6]), c.space, c.inc, ns, oid)
}

const acctFrameLimit = 8 << 20

func (c *acctCodec) seal(ns string, h syncHeader, body []byte, compress, pad bool) (oid string, envelope []byte, generation uint32) {
	generation = c.generation()
	oid = c.oid(ns, h.Key)
	header := acctJSON(h)
	if len(header) > 4096 || h.Delete && len(body) > 0 || len(h.Key) == 0 || acctLength(h.Key) > 1024 || h.Type == "" || acctLength(h.Type) > 128 {
		acctThrow(failCore, "invalid-input", "Invalid object header")
	}
	frame := append(append(binary.BigEndian.AppendUint32(nil, uint32(len(header))), header...), body...)
	if len(frame) > acctFrameLimit {
		acctThrow(failCore, "too-large", "Object too large")
	}
	flags := byte(0)
	if compress && !pad {
		var out bytes.Buffer
		w := gzip.NewWriter(&out)
		w.Write(frame)
		w.Close()
		if out.Len()*10 <= len(frame)*9 {
			frame, flags = out.Bytes(), 1
		}
	}
	if pad {
		padded := make([]byte, (4+len(frame)+255)/256*256)
		binary.BigEndian.PutUint32(padded, uint32(len(frame)))
		copy(padded[4:], frame)
		frame, flags = padded, flags|2
	}
	fixed := binary.BigEndian.AppendUint32([]byte{1, flags}, generation)
	return oid, append(fixed, pageEncrypt(pageGCM(c.key(generation), acctSalt(c.space, c.inc), loginLabel+"data "+ns), frame, c.aad(fixed, ns, oid))...), generation
}

type acctOpened struct {
	syncHeader
	item            *syncItem
	generation      uint32
	digest, derived string
}

func acctFormat(msg string) { acctThrow(failCore, "unsupported-format", msg) }

func (c *acctCodec) open(ns, oid string, envelope []byte) acctOpened {
	if len(envelope) < 34 || envelope[0] != 1 || envelope[1]&^3 != 0 {
		acctFormat("Unknown envelope format")
	}
	generation := binary.BigEndian.Uint32(envelope[2:])
	if generation < 1 {
		acctFormat("Generation 0")
	}
	box := pageGCM(c.key(generation), acctSalt(c.space, c.inc), loginLabel+"data "+ns)
	frame, err := box.Open(nil, envelope[6:18], envelope[18:], c.aad(envelope, ns, oid))
	if err != nil {
		acctThrow(failCore, "bad-ciphertext", "Decryption failed")
	}
	if envelope[1]&2 != 0 {
		if len(frame) < 4 {
			acctFormat("Padded length does not fit")
		}
		end := 4 + int(binary.BigEndian.Uint32(frame))
		if end > len(frame) || (end+255)/256*256 != len(frame) || len(bytes.Trim(frame[end:], "\x00")) != 0 {
			acctFormat("Wrong padded size")
		}
		frame = frame[4:end]
	}
	if envelope[1]&1 != 0 {
		r, err := gzip.NewReader(bytes.NewReader(frame))
		if err == nil {
			frame, err = io.ReadAll(io.LimitReader(r, acctFrameLimit+1))
		}
		if err != nil {
			acctFormat("Compressed frame does not inflate")
		}
	}
	if len(frame) < 4 || len(frame) > acctFrameLimit {
		acctThrow(failCore, "too-large", "Frame too large")
	}
	end := 4 + int(binary.BigEndian.Uint32(frame))
	if end > len(frame) || end > 4100 {
		acctFormat("Bad object header length")
	}
	out := acctOpened{generation: generation, digest: page64(pageHash(envelope))}
	h, raw := &out.syncHeader, frame[4:end]
	var meta map[string]any
	if !utf8.Valid(raw) || json.Unmarshal(raw, h) != nil || json.Unmarshal(h.Meta, &meta) != nil || meta == nil || !bytes.Equal(raw, acctJSON(h)) ||
		h.Key == "" || acctLength(h.Key) > 1024 || h.Schema == 0 || h.Sequence < 1 || h.Sequence > syncInteger || h.Time < 0 || h.Time > syncInteger ||
		!syncDevice.MatchString(h.Device) || h.Type == "" || acctLength(h.Type) > 128 || h.Delete && end != len(frame) {
		acctFormat("Document is not in canonical form")
	}
	if !h.Delete {
		out.item = &syncItem{Body: frame[end:], ContentType: h.Type, Meta: meta}
	}
	out.derived = c.oid(ns, h.Key)
	return out
}

// item-codec.ts.
func acctPrefixed(part []byte) []byte {
	return append(binary.BigEndian.AppendUint32(nil, uint32(len(part))), part...)
}

func acctItemHash(key string, item *syncItem) string {
	mac := hmac.New(sha256.New, pageBytes(key))
	mac.Write(acctPrefixed([]byte(item.ContentType)))
	meta := item.Meta
	if meta == nil {
		meta = map[string]any{}
	}
	mac.Write(acctPrefixed(acctJSON(meta)))
	mac.Write(item.Body)
	return page64(mac.Sum(nil))
}

type acctStoredMeta struct {
	Type string         `json:"ct"`
	Meta map[string]any `json:"m"`
}

func acctStore(item *syncItem) []byte {
	return append(acctPrefixed(acctJSON(acctStoredMeta{item.ContentType, item.Meta})), item.Body...)
}
func acctStored(raw []byte) *syncItem {
	if len(raw) < 4 || uint64(len(raw)) < 4+uint64(binary.BigEndian.Uint32(raw)) {
		acctThrow(failOther, "", "A stored sync copy is not readable")
	}
	end := 4 + int(binary.BigEndian.Uint32(raw))
	var meta acctStoredMeta
	if json.Unmarshal(raw[4:end], &meta) != nil || meta.Meta == nil {
		acctThrow(failOther, "", "A stored sync copy is not readable")
	}
	return &syncItem{Body: raw[end:], ContentType: meta.Type, Meta: meta.Meta}
}

// transport.ts.
type acctTransport struct {
	r            *acctRuntime
	token, space string
}
type acctWire struct {
	OID, Body, Blob, Writer string
	inline, Deleted         bool
	Version                 uint64
	Generation              uint32
}
type acctSpace struct {
	name           string
	version, items uint64
}
type acctPage struct {
	version, through uint64
	items            []acctWire
	after            string
}
type acctCommitItem struct {
	OID     string  `json:"oid"`
	Deleted bool    `json:"deleted"`
	Size    int     `json:"size"`
	Digest  string  `json:"digest"`
	Blob    string  `json:"blobId,omitempty"`
	Body    *string `json:"body,omitempty"`
}
type acctCommit struct {
	Base       uint64           `json:"baseVersion"`
	Inc        string           `json:"incarnation"`
	Generation uint32           `json:"generation"`
	ID         string           `json:"commitId"`
	Items      []acctCommitItem `json:"items"`
}

var acctSyncCodes = map[string]bool{}

func init() {
	for _, code := range strings.Fields(`version_conflict generation_stale rotation_required quota_exceeded item_too_large duplicate_oid
		blob_not_staged cursor_expired not_enrolled rate_limited bad_envelope unknown_namespace incarnation_changed head_changed already_set_up
		keys_not_set_up already_enrolled enrolment_exists enrolment_not_pending no_recovery bad_admission invalid_head bad_signature fork_detected
		keyspace_forbidden keyspace_deleted storage_not_enabled invalid_request not_found`) {
		acctSyncCodes[code] = true
	}
}

func acctSyncFail(code, msg string) { acctThrow(failSync, code, msg) }

func (t *acctTransport) call(method, route string, body any, query ...string) []byte {
	q := url.Values{}
	for i := 0; i+1 < len(query); i += 2 {
		q.Set(query[i], query[i+1])
	}
	status, raw, cut := t.r.send(method, route+"?"+q.Encode(), t.token, body, 5*time.Minute)
	good := status >= 200 && status < 300
	if status == 0 || cut && good {
		acctSyncFail("offline", "fetch failed")
	}
	if good {
		return raw
	}
	code := "bad_response"
	switch {
	case status == 401:
		code = "unauthorized"
	case status == 403:
		code = "not_enrolled"
	case status == 429:
		code = "rate_limited"
	case status >= 500:
		code = "server_error"
	}
	if v, ok := acctParse(raw); ok {
		s := &acctShape{}
		m := s.object(v)
		named := s.text(m, "error")
		for _, key := range []string{"currentVersion", "used", "limit", "retryAfter"} {
			if _, found := m[key]; found {
				s.whole(m, key, 0, acctSafe)
			}
		}
		if _, found := m["generation"]; found {
			s.whole(m, "generation", 1, 1<<32-1)
		}
		if !s.bad && acctSyncCodes[named] {
			code = named
		}
	}
	acctSyncFail(code, "Sync request failed with "+itoa(status))
	return nil
}

func (t *acctTransport) read(raw []byte, read func(*acctShape, map[string]any)) {
	v, _ := acctParse(raw)
	s := &acctShape{}
	m := s.object(v)
	if !s.bad {
		read(s, m)
	}
	if s.bad {
		acctSyncFail("bad_response", "Unexpected response from the sync service")
	}
}

func (t *acctTransport) route(ns string) string { return "/v1/sync/" + url.PathEscape(ns) }

func (t *acctTransport) overview() (out []acctSpace) {
	t.read(t.call("GET", "/v1/sync", nil, "keyspace", t.space), func(s *acctShape, m map[string]any) {
		s.whole(m, "syncEpoch", 0, acctSafe)
		s.whole(m, "generation", 1, 1<<32-1)
		quota := s.object(m["quota"])
		s.whole(quota, "used", 0, acctSafe)
		s.whole(quota, "limit", 0, acctSafe)
		for _, v := range s.list(m["namespaces"]) {
			n := s.object(v)
			s.whole(n, "bytes", 0, acctSafe)
			space := acctSpace{s.text(n, "namespace"), uint64(s.whole(n, "version", 0, acctSafe)), uint64(s.whole(n, "items", 0, acctSafe))}
			if !syncNamespace.MatchString(space.name) {
				s.fail()
			}
			out = append(out, space)
		}
	})
	return out
}

func (t *acctTransport) version(ns string) uint64 {
	for _, space := range t.overview() {
		if space.name == ns {
			return space.version
		}
	}
	return 0
}

func (s *acctShape) wires(v any) (out []acctWire) {
	for _, v := range s.list(v) {
		m := s.object(v)
		w := acctWire{OID: s.text(m, "oid"), Writer: s.device(m, "writer"), Deleted: s.yes(m, "deleted"),
			Version: uint64(s.whole(m, "version", 0, acctSafe)), Generation: uint32(s.whole(m, "generation", 1, 1<<32-1))}
		s.whole(m, "size", 0, acctSafe)
		s.whole(m, "updatedAt", 0, acctSafe)
		body, blob := s.optional(m, "body"), s.optional(m, "blobId")
		if (body == nil) == (blob == nil) || len(w.OID) != 22 || !syncDevice.MatchString(w.OID) {
			s.fail()
		} else if body != nil {
			w.Body, w.inline = *body, true
			if strings.Trim(w.Body, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_") != "" {
				s.fail()
			}
		} else if w.Blob = *blob; !syncDevice.MatchString(w.Blob) {
			s.fail()
		}
		out = append(out, w)
	}
	return out
}

func (t *acctTransport) pull(ns string, since uint64) (p acctPage) {
	t.read(t.call("GET", t.route(ns), nil, "since", itoa(int(since)), "keyspace", t.space), func(s *acctShape, m map[string]any) {
		s.whole(m, "floor", 0, acctSafe)
		p = acctPage{uint64(s.whole(m, "version", 0, acctSafe)), uint64(s.whole(m, "through", 0, acctSafe)), s.wires(m["items"]), ""}
	})
	return p
}

// Every page of one version.
func (t *acctTransport) snapshot(ns string, at uint64) (out []acctWire) {
	for after := ""; ; {
		query := []string{"snapshot", "1", "at", itoa(int(at)), "keyspace", t.space}
		if after != "" {
			query = append(query, "after", after)
		}
		t.read(t.call("GET", t.route(ns), nil, query...), func(s *acctShape, m map[string]any) {
			s.whole(m, "at", 0, acctSafe)
			out = append(out, s.wires(m["items"])...)
			after = ""
			if next := s.nullable(m, "nextAfter"); next != nil {
				if after = *next; len(after) != 22 {
					s.fail()
				}
			}
		})
		if after == "" {
			return out
		}
	}
}

func (t *acctTransport) commit(ns string, c acctCommit) (version uint64) {
	t.read(t.call("PUT", t.route(ns), c, "keyspace", t.space), func(s *acctShape, m map[string]any) { version = uint64(s.whole(m, "version", 0, acctSafe)) })
	return version
}

func (t *acctTransport) envelope(w acctWire) []byte {
	if w.inline {
		return acctBytes(w.Body)
	}
	return t.call("GET", "/v1/sync/blobs/"+w.Blob, nil, "keyspace", t.space)
}

const acctInline = 16 * 1024

func (t *acctTransport) item(ns, oid string, deleted bool, envelope []byte) acctCommitItem {
	out := acctCommitItem{OID: oid, Deleted: deleted, Size: len(envelope), Digest: page64(pageHash(envelope))}
	if len(envelope) <= acctInline {
		body := page64(envelope)
		out.Body = &body
		return out
	}
	t.read(t.call("POST", "/v1/sync/blobs", envelope, "namespace", ns, "size", itoa(len(envelope)), "sha256", out.Digest, "keyspace", t.space),
		func(s *acctShape, m map[string]any) {
			if out.Blob = s.text(m, "blobId"); !syncDevice.MatchString(out.Blob) {
				s.fail()
			}
		})
	return out
}

// cutover.ts.
type acctCutover struct {
	Generation uint32         `json:"generation"`
	Objects    map[string]any `json:"objects"`
}

func (c *acctCutover) lists(oid string, q uint64, digest string) bool {
	pair, _ := c.Objects[oid].([]any)
	return len(pair) == 2 && pair[0] == float64(q) && pair[1] == digest
}

func acctParseCutover(raw []byte) *acctCutover {
	var m struct {
		V int `json:"v"`
		acctCutover
	}
	if json.Unmarshal(raw, &m) != nil || m.V != 1 || m.Generation < 1 || m.Objects == nil {
		acctFormat("Unexpected document: invalid")
	}
	for oid, v := range m.Objects {
		pair, _ := v.([]any)
		if len(pair) != 2 || len(oid) != 22 {
			acctFormat("Unexpected document: invalid")
		}
		q, number := pair[0].(float64)
		digest, text := pair[1].(string)
		if !number || q < 1 || !text || len(pageBytes(digest)) != 32 {
			acctFormat("Unexpected document: invalid")
		}
	}
	return &m.acctCutover
}

// acceptObject. seen tells that this device has the object already.
func acctAccept(oid string, o acctOpened, current uint32, known *acctRemote, cutover *acctCutover) (reason string, seen bool) {
	if o.derived != oid {
		return "oid-mismatch", false
	}
	if o.generation < current && (cutover == nil || cutover.Generation != current || !cutover.lists(oid, o.Sequence, o.digest)) {
		return "not-in-cutover", false
	}
	if known != nil {
		if o.Sequence < known.Q {
			return "stale-object", false
		}
		if o.Sequence == known.Q {
			if o.digest == known.Digest {
				return "", true
			}
			return "equivocation", false
		}
	}
	return "", false
}

// rotation.ts: what every space keeps after the key changes.
func (e *acctEntry) cutovers(inc string, ring acctRing) any {
	generation := ring.generation()
	t := &acctTransport{e.r, e.token, e.space}
	codec := &acctCodec{e.space, inc, ring.id, ring.generation, func(wanted uint32) []byte {
		if wanted >= generation {
			acctThrow(failCore, "bad-ciphertext", "No key for generation "+itoa(int(wanted)))
		}
		return ring.keys[wanted-1]
	}}
	out := []map[string]any{}
	for _, space := range t.overview() {
		if space.version == 0 && space.items == 0 {
			continue
		}
		oid := codec.oid(space.name, "$cutover")
		type row struct {
			oid string
			acctOpened
		}
		rows, q := []row{}, uint64(0)
		var previous *acctCutover
		for _, w := range t.snapshot(space.name, space.version) {
			envelope := t.envelope(w)
			var o acctOpened
			if f := acctTry(func() { o = codec.open(space.name, w.OID, envelope) }); f != nil {
				if f.kind != failCore {
					panic(f)
				}
				continue
			}
			if o.derived != w.OID {
				continue
			}
			if w.OID == oid {
				q = o.Sequence
				previous = nil
				if o.generation == generation-1 && o.item != nil {
					if m := acctParseCutover(o.item.Body); m.Generation == generation-1 {
						previous = m
					}
				}
				continue
			}
			rows = append(rows, row{w.OID, o})
		}
		objects := map[string]any{}
		for _, o := range rows {
			if o.generation < generation-1 {
				if previous == nil {
					acctThrow(failCore, "not-in-cutover", space.name+" has objects older than its last rotation and no cutover manifest")
				}
				if !previous.lists(o.oid, o.Sequence, o.digest) {
					continue
				}
			}
			objects[o.oid] = []any{o.Sequence, o.digest}
		}
		sealing := *codec
		sealing.key = func(wanted uint32) []byte { return ring.keys[wanted-1] }
		_, envelope, _ := sealing.seal(space.name, syncHeader{Key: "$cutover", Schema: 1, Sequence: q + 1, Time: int64(acctNow()), Device: e.device,
			Type: "application/vnd.openchamber.cutover+json", Meta: json.RawMessage("{}")},
			acctJSON(struct {
				V int `json:"v"`
				acctCutover
			}{1, acctCutover{generation, objects}}), true, false)
		out = append(out, map[string]any{"namespace": space.name, "baseVersion": space.version, "cutover": t.item(space.name, oid, false, envelope)})
	}
	return out
}

func acctSorted[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for key := range m {
		out = append(out, key)
	}
	sort.Strings(out)
	return out
}
