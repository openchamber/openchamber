package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// state-store.ts: the files of the old server, read and written as they are.
type acctRemote struct {
	Version    uint64 `json:"version"`
	Q          uint64 `json:"q"`
	Digest     string `json:"digest"`
	Deleted    bool   `json:"deleted"`
	T          int64  `json:"t"`
	Device     string `json:"device"`
	Generation uint32 `json:"generation,omitempty"`
}
type acctItem struct {
	OID           string      `json:"oid"`
	Scope         string      `json:"scope"`
	Remote        *acctRemote `json:"remote"`
	Pending       *acctRemote `json:"pendingRemote"`
	Base          *string     `json:"baseHash"`
	Local         *string     `json:"localHash"`
	Fingerprint   *string     `json:"fingerprint"`
	Revision      *string     `json:"revision"`
	Status        string      `json:"status"`
	Reason        *string     `json:"reason"`
	ConflictLocal *string     `json:"conflictLocalHash"`
	LocalT        int64       `json:"localT"`
}
type acctRejection struct {
	OID    string  `json:"oid"`
	Reason string  `json:"reason"`
	At     float64 `json:"at"`
}
type acctState struct {
	Schema    int             `json:"schemaVersion"`
	Cursor    uint64          `json:"cursor"`
	Cutover   *acctCutover    `json:"cutover"`
	Retired   bool            `json:"retired"`
	Confirmed *string         `json:"confirmedDeletes"`
	Paused    *[]string       `json:"pausedDeletes,omitempty"`
	Rows      [][2]any        `json:"items"`
	Rejected  []acctRejection `json:"rejected"`
	items     acctMap[*acctItem]
}
type acctChoice struct {
	Choice string  `json:"choice"`
	At     float64 `json:"at"`
}
type acctEngineState struct {
	Device  string                `json:"deviceId"`
	Inc     string                `json:"incarnation"`
	HashKey string                `json:"hashKey"`
	First   map[string]acctChoice `json:"firstSync"`
	Paused  bool                  `json:"paused"`
}
type acctJournal struct {
	Round   string      `json:"round"`
	Phase   string      `json:"phase"`
	Keys    []string    `json:"keys"`
	Started float64     `json:"startedAt"`
	Imports [][2]string `json:"imports,omitempty"`
}

func acctNewState() *acctState {
	return &acctState{Schema: 1, Paused: &[]string{}, Rejected: []acctRejection{}}
}

type acctStates struct{ data, root string }

func acctStatesOf(data, space string) acctStates {
	return acctStates{data, filepath.Join(data, "account-sync", page64(pageHash([]byte(space)))[:22])}
}

func acctDurable(path string, raw []byte) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		panic(err)
	}
	acctWrite(path, raw)
}

func acctOptional(path string) []byte {
	raw, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		panic(err)
	}
	if raw == nil {
		raw = []byte{}
	}
	return raw
}

func acctBadState(path, why string) {
	acctThrow(failOther, "", "Sync state file "+filepath.Base(path)+" is not readable: "+why)
}

func acctReadState(path string, out any) bool {
	raw := acctOptional(path)
	if raw == nil {
		return false
	}
	if err := json.Unmarshal(raw, out); err != nil {
		acctBadState(path, err.Error())
	}
	return true
}

func (s acctStates) engine() *acctEngineState {
	out, path := &acctEngineState{}, filepath.Join(s.root, "engine.json")
	if !acctReadState(path, out) {
		return nil
	}
	if out.Device == "" || out.Inc == "" || out.HashKey == "" || out.First == nil {
		acctBadState(path, "invalid")
	}
	return out
}
func (s acctStates) saveEngine(e *acctEngineState) {
	acctDurable(filepath.Join(s.root, "engine.json"), acctJSON(e))
}

func (s acctStates) space(ns string) *acctState {
	out, path := &acctState{}, filepath.Join(s.root, ns, "state.json")
	raw := acctOptional(path)
	if raw == nil {
		return nil
	}
	var rows struct{ Items [][2]json.RawMessage }
	if json.Unmarshal(raw, out) != nil || json.Unmarshal(raw, &rows) != nil || out.Schema != 1 || rows.Items == nil {
		acctBadState(path, "invalid")
	}
	out.Rows = nil
	for _, row := range rows.Items {
		key, item := "", &acctItem{}
		if json.Unmarshal(row[0], &key) != nil || json.Unmarshal(row[1], item) != nil || item.OID == "" {
			acctBadState(path, "invalid")
		}
		out.items.set(key, item)
	}
	if out.Rejected == nil {
		out.Rejected = []acctRejection{}
	}
	return out
}
func (s acctStates) saveSpace(ns string, state *acctState) {
	out := *state
	out.Rows = [][2]any{}
	for _, key := range state.items.keys {
		out.Rows = append(out.Rows, [2]any{key, state.items.m[key]})
	}
	acctDurable(filepath.Join(s.root, ns, "state.json"), acctJSON(out))
}

func (s acctStates) basePath(ns, oid, hash string) string {
	return filepath.Join(s.root, ns, "base", oid+"."+hash)
}
func (s acctStates) base(ns string, item *acctItem, hashKey string) *syncItem {
	if item == nil || item.Base == nil {
		return nil
	}
	raw := acctOptional(s.basePath(ns, item.OID, *item.Base))
	if raw == nil {
		return nil
	}
	if out := acctStored(raw); acctItemHash(hashKey, out) == *item.Base {
		return out
	}
	return nil
}
func (s acctStates) pruneBases(ns string, touched map[string]bool, keep map[string]*string) {
	dir := filepath.Join(s.root, ns, "base")
	entries, _ := os.ReadDir(dir)
	for _, entry := range entries {
		oid, hash, found := strings.Cut(entry.Name(), ".")
		if oid == "" || !found || strings.Contains(entry.Name(), ".tmp-") || !touched[oid] {
			continue
		}
		if kept := keep[oid]; kept == nil || *kept != hash {
			os.Remove(filepath.Join(dir, entry.Name()))
		}
	}
}
func (s acctStates) pendingPath(ns, oid string) string {
	return filepath.Join(s.root, ns, "pending", oid)
}
func (s acctStates) journal(ns string) *acctJournal {
	out := &acctJournal{}
	if !acctReadState(filepath.Join(s.root, ns, "journal.json"), out) {
		return nil
	}
	return out
}
func (s acctStates) saveJournal(ns string, j acctJournal) {
	acctDurable(filepath.Join(s.root, ns, "journal.json"), acctJSON(j))
}
func (s acctStates) clearJournal(ns string) { os.Remove(filepath.Join(s.root, ns, "journal.json")) }

// status.ts.
type acctTitle struct {
	Key    string `json:"key"`
	Title  string `json:"title"`
	Reason string `json:"reason,omitempty"`
}
type acctDeferred struct {
	Key    string `json:"key"`
	Title  string `json:"title"`
	Reason string `json:"reason"`
}
type acctDropped struct {
	OID    string `json:"oid"`
	Reason string `json:"reason"`
}
type acctDeletes struct {
	Token string   `json:"token"`
	Keys  []string `json:"keys"`
}
type acctTrouble struct {
	Code string  `json:"code"`
	Msg  string  `json:"message"`
	At   float64 `json:"at"`
}
type acctSpaceStatus struct {
	State     string         `json:"state"`
	Synced    *float64       `json:"lastSyncedAt"`
	Pending   int            `json:"pending"`
	Conflicts []acctTitle    `json:"conflicts"`
	Deferred  []acctDeferred `json:"deferred"`
	Skipped   []acctTitle    `json:"skipped"`
	Rejected  []acctDropped  `json:"rejected"`
	Deletes   *acctDeletes   `json:"pendingDeletes"`
	Error     *acctTrouble   `json:"error"`
}
type acctSnapshot struct {
	State  string                   `json:"state"`
	Synced *float64                 `json:"lastSyncedAt"`
	Spaces acctMap[acctSpaceStatus] `json:"namespaces"`
}
type acctBoard struct {
	r         *acctRuntime
	rows      acctMap[acctSpaceStatus]
	last      float64
	scheduled bool
}

func acctBlank() acctSpaceStatus {
	return acctSpaceStatus{State: "idle", Conflicts: []acctTitle{}, Deferred: []acctDeferred{}, Skipped: []acctTitle{}, Rejected: []acctDropped{}}
}

func (b *acctBoard) snapshot() acctSnapshot {
	out := acctSnapshot{State: "idle"}
	for _, ns := range b.rows.keys {
		row := b.rows.m[ns]
		out.Spaces.set(ns, row)
		if row.State == "syncing" {
			out.State = "syncing"
		} else if row.State == "error" && out.State == "idle" {
			out.State = "error"
		}
		if row.Synced != nil && (out.Synced == nil || *row.Synced > *out.Synced) {
			out.Synced = row.Synced
		}
	}
	return out
}

func (b *acctBoard) set(ns, state string, change func(*acctSpaceStatus)) {
	row, found := b.rows.m[ns]
	if !found {
		row = acctBlank()
	}
	if state != "syncing" {
		row.Error = nil
	}
	if state != "needs-confirmation" {
		row.Deletes = nil
	}
	row.State = state
	if change != nil {
		change(&row)
	}
	b.rows.set(ns, row)
	b.emit()
}

func (b *acctBoard) emit() {
	send := func() {
		b.last = acctNow()
		b.r.emit("openchamber:account-sync-changed", map[string]any{"status": b.snapshot()})
	}
	wait := b.last + 1000 - acctNow()
	if wait <= 0 {
		send()
		return
	}
	if !b.scheduled {
		b.scheduled = true
		b.r.after(time.Duration(wait)*time.Millisecond, "account-sync", func() {
			b.scheduled = false
			send()
		})
	}
}

// A document a person may see: object keys sorted, as canonicalJsonText.
func acctJSONItem(v any) *syncItem {
	return &syncItem{Body: acctCanonical(v), ContentType: "application/json", Meta: map[string]any{}}
}
func acctCanonical(v any) []byte {
	raw := acctJSON(v)
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	var plain any
	if d.Decode(&plain) != nil {
		panic(fmt.Errorf("not a JSON value"))
	}
	return acctJSON(acctNumbers(plain))
}

// JavaScript writes 1.0 as 1 and 1e3 as 1000.
func acctNumbers(v any) any {
	switch v := v.(type) {
	case json.Number:
		f, err := v.Float64()
		if err != nil {
			return nil
		}
		return f
	case []any:
		for i := range v {
			v[i] = acctNumbers(v[i])
		}
	case map[string]any:
		for k := range v {
			v[k] = acctNumbers(v[k])
		}
	}
	return v
}
func acctItemValue(item *syncItem) any {
	var v any
	if json.Unmarshal(item.Body, &v) != nil {
		acctThrow(failOther, "", "A synced item is not readable")
	}
	return v
}
func acctItemObject(item *syncItem) map[string]any {
	m, ok := acctItemValue(item).(map[string]any)
	if !ok {
		acctThrow(failOther, "", "A synced item is not readable")
	}
	return m
}
func acctRevision(raw []byte) string { return page64(pageHash(raw)) }
