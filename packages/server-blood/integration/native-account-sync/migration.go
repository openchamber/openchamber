package main

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"maps"
	"os"
	"strings"
	"syscall"
)

// Never PUT a previous generation, even with its original commit ID. Only
// finish the local half when every affected snapshot still matches the
// journal, including items whose ACK may have been lost. The new cutover
// manifest itself is checked by pull and need not match the previous one.
func (p *syncAccount) recoverPrevious(writes []syncWriteOp, generation uint32) error {
	last := &writes[len(writes)-1]
	if last.Name != p.slot {
		return accountUnavailable
	}
	raw, err := p.protectAt(p.slot, last.After, false, generation)
	defer clear(raw)
	var next syncCheckpoint
	if err != nil || json.Unmarshal(raw, &next) != nil || next.Document == nil || next.Seen == nil {
		return accountUnavailable
	}
	current, err := syncRead(p.t.dir, p.slot)
	if err != nil {
		return err
	}
	if bytes.Equal(current, last.After) {
		return syncChanged
	}
	if !bytes.Equal(current, last.Before) {
		// A crash after re-sealing the checkpoint but before unlinking
		// the journal must not cause another apply.
		saved, e := p.protect(p.slot, current, false)
		defer clear(saved)
		if e == nil && bytes.Equal(saved, raw) {
			return syncChanged
		}
		return accountUnavailable
	}
	spaces := map[string]bool{}
	commits := map[string]syncCommitRequest{}
	flags, err := syncRead(p.t.dir, "kinds.json")
	if err != nil {
		return err
	}
	enabled := map[string]bool{}
	if flags != nil && (json.Unmarshal(flags, &enabled) != nil || enabled == nil) {
		return accountUnavailable
	}
	for _, op := range writes[:len(writes)-1] {
		if op.Name == "commit" || strings.HasPrefix(op.Name, "commit:") {
			ns := strings.TrimPrefix(op.Name, "commit:")
			if op.Name == "commit" {
				ns = "snippets"
			}
			var request syncCommitRequest
			if json.Unmarshal(op.After, &request) != nil || request.Generation != generation || request.Incarnation != p.binding.Incarnation || len(request.Items) == 0 {
				return accountUnavailable
			}
			commits[ns] = request
		}
		switch {
		case op.Name == "kinds.json":
			if !bytes.Equal(flags, op.Before) && !bytes.Equal(flags, op.After) {
				return syncChanged
			}
		case syncSnippet.MatchString(op.Name):
			body, e := syncRead(p.files, strings.TrimPrefix(op.Name, "global/"))
			if e != nil {
				return e
			}
			if !bytes.Equal(body, op.Before) && !bytes.Equal(body, op.After) {
				return syncChanged
			}
			spaces["snippets"] = true
		case op.Name == "commit":
			spaces["snippets"] = true
		case strings.HasPrefix(op.Name, "commit:") || strings.HasPrefix(op.Name, "apply:"):
			_, ns, _ := strings.Cut(op.Name, ":")
			spaces[ns] = true
		default:
			return accountUnavailable
		}
	}
	for ns := range spaces {
		if on, explicit := enabled[ns]; explicit && !on || !explicit && ns == "ssh-keys" {
			// A choice made while signed out supersedes the pending round.
			return syncChanged
		}
	}
	for ns := range spaces {
		expected := next.Spaces[ns]
		if next.Spaces == nil && ns == "snippets" {
			expected = &syncCursor{next.Version, next.Seen}
		}
		if expected == nil || !p.adapters[ns] || !p.permitted(ns) || !p.credentialLive(ns) {
			return accountUnavailable
		}
		probe := syncBatch{syncAccount: p, name: ns, cursor: &syncCursor{}}
		if err = probe.pull(nil); err != nil {
			return err
		}
		if !p.credentialLive(ns) || !p.t.current() {
			return accountUnavailable
		}
		if request, ok := commits[ns]; ok {
			match, e := probe.confirms(request)
			if e != nil {
				return e
			}
			if !match {
				return syncChanged
			}
		}
		delete(expected.Seen, "$cutover")
		delete(probe.cursor.Seen, "$cutover")
		if probe.cursor.Version < expected.Version || !maps.Equal(expected.Seen, probe.cursor.Seen) {
			return syncChanged
		}
	}
	last.After, err = p.protect(p.slot, raw, true)
	return err
}

// Main stores one engine per keyspace and one state per namespace. Import
// each namespace only on its first permitted full read. The engine digest
// pins delayed imports to the same profile without copying its hash key.
type webEngine struct {
	DeviceID, Incarnation, HashKey string
	Paused                         *bool
	FirstSync                      map[string]struct {
		Choice string   `json:"choice"`
		At     *float64 `json:"at"`
	}
}

func webDir(parent *os.File, name string) (*os.File, error) {
	dir, err := syncOpenAt(parent, name, syscall.O_DIRECTORY)
	if err != nil {
		return nil, err
	}
	if !syncPrivate(dir, os.ModeDir|0700) {
		dir.Close()
		return nil, accountUnavailable
	}
	return dir, nil
}

func (p *syncAccount) webRoot() (*os.File, error) {
	return webDir(p.t.dir, syncHash([]byte(p.binding.Keyspace))[:22])
}

func webDigest(text string) bool {
	raw, err := syncEncoding.DecodeString(text)
	return err == nil && len(raw) == 32 && len(text) == 43
}

func (p *syncAccount) importEngine() error {
	root, err := p.webRoot()
	if errors.Is(err, syscall.ENOENT) {
		return nil
	}
	if err != nil {
		return err
	}
	defer root.Close()
	data, err := syncRead(root, "engine.json")
	if err != nil || data == nil {
		return err
	}
	var engine webEngine
	if json.Unmarshal(data, &engine) != nil || engine.DeviceID == "" || engine.Incarnation == "" ||
		engine.FirstSync == nil || engine.Paused == nil || !webDigest(engine.HashKey) {
		return accountUnavailable
	}
	if engine.DeviceID != p.binding.Device || engine.Incarnation != p.binding.Incarnation {
		return nil
	}
	for name, choice := range engine.FirstSync {
		if name != "*" && !syncNamespace.MatchString(name) || choice.At == nil || choice.Choice != "account" && choice.Choice != "local" {
			return accountUnavailable
		}
	}
	p.state.WebEngine = syncHash(data)
	p.state.Document["engine"] = syncMap{"deviceId": engine.DeviceID, "incarnation": engine.Incarnation, "firstSync": engine.FirstSync, "paused": *engine.Paused}
	return nil
}

type webRemote struct {
	Version, Q uint64
	Digest     string
}
type webNamespace struct {
	SchemaVersion    int
	Cursor           *uint64
	Retired          *bool
	Items            [][]json.RawMessage
	ConfirmedDeletes *string
	PausedDeletes    []string
	hashKey          []byte
	hashes           map[string]string
	bodies           syncListing
}

// Match main's item-codec.ts. Content hashes are keyed and distinct from
// the digest of the sealed object used for rollback and lost-ACK checks.
func webHash(key []byte, item *syncItem) string {
	if item == nil {
		return ""
	}
	mac := hmac.New(sha256.New, key)
	for _, part := range [][]byte{[]byte(item.ContentType), syncJSON(item.Meta)} {
		mac.Write(binary.BigEndian.AppendUint32(nil, uint32(len(part))))
		mac.Write(part)
	}
	mac.Write(item.Body)
	return syncEncoding.EncodeToString(mac.Sum(nil))
}

func (b *syncBatch) importNamespace() (*webNamespace, error) {
	root, err := b.webRoot()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	data, err := syncRead(root, "engine.json")
	var engine webEngine
	if err != nil || syncHash(data) != b.state.WebEngine || json.Unmarshal(data, &engine) != nil {
		return nil, accountUnavailable
	}
	dir, err := webDir(root, b.name)
	if errors.Is(err, syscall.ENOENT) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	data, err = syncRead(dir, "state.json")
	if err != nil || data == nil {
		return nil, err
	}
	var state webNamespace
	if json.Unmarshal(data, &state) != nil || state.SchemaVersion != 1 || state.Cursor == nil || *state.Cursor > syncInteger ||
		state.Retired == nil || state.Items == nil || len(state.Items) > 10000 {
		return nil, accountUnavailable
	}
	state.hashKey, err = syncEncoding.DecodeString(engine.HashKey)
	if err != nil || len(state.hashKey) != 32 {
		return nil, accountUnavailable
	}
	state.hashes = map[string]string{}
	state.bodies = syncListing{}
	cursor := syncCursor{Version: *state.Cursor, Seen: map[string]syncMark{}}
	total := 0
	for _, pair := range state.Items {
		var key string
		var row struct {
			Oid                   string
			BaseHash              json.RawMessage
			Remote, PendingRemote *webRemote
		}
		if len(pair) != 2 || json.Unmarshal(pair[0], &key) != nil || key == "" || len(key) > 1024 ||
			json.Unmarshal(pair[1], &row) != nil || row.BaseHash == nil {
			return nil, accountUnavailable
		}
		oid, err := b.objectID(b.name, key)
		if _, duplicate := state.hashes[key]; duplicate || err != nil || oid != row.Oid {
			return nil, accountUnavailable
		}
		// A pending envelope is only a lower bound. Read it again from
		// the authenticated snapshot instead of trusting a cached payload.
		for _, record := range []*webRemote{row.Remote, row.PendingRemote} {
			if record == nil {
				continue
			}
			old := cursor.Seen[key]
			if record.Version > *state.Cursor || record.Q == 0 || record.Q > syncInteger || !webDigest(record.Digest) ||
				record.Q == old.Q && record.Digest != old.Digest {
				return nil, accountUnavailable
			}
			if record.Q > old.Q {
				cursor.Seen[key] = syncMark{record.Q, record.Digest}
			}
		}
		state.hashes[key] = ""
		if string(row.BaseHash) == "null" || strings.HasPrefix(key, "$") {
			continue
		}
		var hash string
		if cursor.Seen[key].Q == 0 || json.Unmarshal(row.BaseHash, &hash) != nil || !webDigest(hash) {
			return nil, accountUnavailable
		}
		state.hashes[key] = hash
		if credentialSpace(b.name) || b.name == "drafts" {
			continue
		}
		base, err := webDir(dir, "base")
		if errors.Is(err, syscall.ENOENT) {
			continue
		}
		if err != nil {
			return nil, err
		}
		raw, err := syncRead(base, oid+"."+hash)
		base.Close()
		if err != nil {
			return nil, err
		}
		if raw == nil {
			continue
		}
		total += len(raw)
		if len(raw) < 4 || total > 16<<20 {
			return nil, accountUnavailable
		}
		n := int(binary.BigEndian.Uint32(raw))
		var meta struct {
			CT string
			M  syncMap
		}
		if n > len(raw)-4 || json.Unmarshal(raw[4:4+n], &meta) != nil || meta.M == nil {
			return nil, accountUnavailable
		}
		item := &syncItem{raw[4+n:], meta.CT, meta.M}
		if webHash(state.hashKey, item) != hash {
			return nil, accountUnavailable
		}
		state.bodies[key] = item
	}
	*b.cursor = cursor
	return &state, nil
}

func (s *webNamespace) restoreBase(b *syncBatch, doc syncMap) {
	defer clear(s.hashKey)
	put := func(field string, value any) {
		spaces, _ := doc[field].(syncMap)
		if spaces == nil {
			spaces = syncMap{}
			doc[field] = spaces
		}
		spaces[b.name] = value
	}
	if *s.Retired {
		return
	}
	base := syncMap{}
	for key, hash := range s.hashes {
		if hash == "" {
			continue
		}
		item := s.bodies[key]
		if item == nil {
			for _, candidate := range []*syncItem{b.local[key], b.remote[key]} {
				if webHash(s.hashKey, candidate) == hash {
					item = candidate
					break
				}
			}
		}
		switch {
		case item == nil:
			// Neither side matches a hash-only base. Keep both edits
			// distinct without fabricating a body for a three-way merge.
			base[key] = "web:" + hash
		case b.name == "secrets" || b.name == "ssh-keys":
			base[key] = syncHash(syncJSON(item))
		default:
			base[key] = item
		}
	}
	put("base", base)
	if s.ConfirmedDeletes != nil && webDigest(*s.ConfirmedDeletes) {
		put("confirmed", *s.ConfirmedDeletes)
	}
	if len(s.PausedDeletes) > 0 {
		put("pausedDeletes", s.PausedDeletes)
	}
}
