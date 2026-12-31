package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync/atomic"
	"testing"
)

type migrationSource struct {
	testAccount
	root           string
	gen            uint32
	rows           []syncRow
	version        uint64
	requests, puts int
	offline        bool
}

func (s *migrationSource) SyncDirectory() string { return s.root }
func (s *migrationSource) SyncMaterial() ([]byte, []byte, uint32, bool) {
	return bytes.Repeat([]byte{9}, 32), bytes.Repeat([]byte{byte(s.gen)}, 32), s.gen, true
}
func (s *migrationSource) previousSyncKey(g uint32) []byte {
	if g == 0 || g >= s.gen {
		return nil
	}
	return bytes.Repeat([]byte{byte(g)}, 32)
}
func (s *migrationSource) Request(_ context.Context, method, path string, _ []byte) (int, []byte, error) {
	s.requests++
	if method != "GET" {
		s.puts++
		return 409, []byte(`{"error":"version_conflict"}`), nil
	}
	if s.offline {
		return 503, nil, nil
	}
	if path == "/v1/sync?keyspace=space" {
		return 200, syncJSON(syncMap{"generation": s.gen, "namespaces": []syncMap{{"namespace": "snippets", "version": s.version, "items": len(s.rows)}}}), nil
	}
	if strings.HasPrefix(path, "/v1/sync/snippets?snapshot=1&at=") {
		return 200, syncJSON(syncMap{"at": s.version, "items": s.rows, "nextAfter": nil}), nil
	}
	return 404, nil, nil
}

func migrationAccount(t *testing.T) (*syncAccount, *migrationSource) {
	t.Helper()
	root := t.TempDir()
	s := &migrationSource{root: root, gen: 1, version: 1, rows: []syncRow{}}
	s.done = make(chan struct{})
	s.b = accountBinding{API: "https://api.invalid", Account: "owner", Machine: "machine", Device: "device-0000000001", Credential: "grant", Generation: "head", Keyspace: "space", Incarnation: "inc", Root: root, Digest: "digest", Inode: 1, Allowed: true}
	var active atomic.Pointer[accountGeneration]
	revoke, ok := activateLease(&active, s)
	if !ok {
		t.Fatal("activate")
	}
	t.Cleanup(revoke)
	lease, ok := active.Load().acquire()
	if !ok {
		t.Fatal("lease")
	}
	open := func(name string) *os.File {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
		f, err := os.Open(path)
		if err != nil {
			t.Fatal(err)
		}
		return f
	}
	tx := &syncTxn{profile: open(""), dir: open("account-sync"), selection: "snippets"}
	p := &syncAccount{t: tx, source: s, lease: lease, binding: s.b, path: filepath.Join(root, "snippet"), files: open("snippet"), gen: 1, slot: "checkpoint-test", adapters: map[string]bool{"snippets": true}, credentials: map[string]*credentialAdapter{}}
	tx.provider = p
	p.storage = nativeStorage{p}
	t.Cleanup(tx.close)
	return p, s
}

func (s *migrationSource) add(t *testing.T, p *syncAccount, key, ct string, data []byte) syncMark {
	t.Helper()
	oid, err := p.objectID("snippets", key)
	if err != nil {
		t.Fatal(err)
	}
	h := syncHeader{key, 1, 1, 1, s.b.Device, false, ct, json.RawMessage(`{}`)}
	body, err := p.seal("snippets", oid, h, data)
	if err != nil {
		t.Fatal(err)
	}
	s.rows = append(s.rows, syncRow{Oid: oid, Writer: s.b.Device, Body: syncEncoding.EncodeToString(body), Size: len(body), Version: s.version, Generation: s.gen, Deleted: &h.Delete})
	sort.Slice(s.rows, func(i, j int) bool { return s.rows[i].Oid < s.rows[j].Oid })
	return syncMark{1, syncHash(body)}
}

func TestPreviousPending(t *testing.T) {
	for _, scenario := range []string{"lost reply", "conflict", "offline", "rights", "disabled", "different directory", "local edit", "missing manifest", "stale manifest", "second rotation"} {
		t.Run(scenario, func(t *testing.T) {
			p, s := migrationAccount(t)
			const key = "global/note.md"
			mark := s.add(t, p, key, syncFileType, []byte("mine"))
			oid := s.rows[0].Oid
			next := syncCheckpoint{Seen: map[string]syncMark{}, Document: syncMap{"account": "owner"}, Spaces: map[string]*syncCursor{"snippets": {1, map[string]syncMark{key: mark}}}}
			sealed, err := p.protect(p.slot, syncJSON(next), true)
			if err != nil {
				t.Fatal(err)
			}
			request := syncJSON(syncMap{"generation": 1, "incarnation": "inc", "baseVersion": 0, "items": []syncMap{{"oid": oid, "digest": mark.Digest}}})
			writes := []syncWriteOp{{Name: "commit:snippets", After: request}, {Name: key, After: []byte("mine")}, {Name: p.slot, After: sealed}}
			if scenario == "rights" {
				writes = append(writes[:2], syncWriteOp{Name: "apply:secrets"}, writes[2])
			}
			journal, err := p.protect("pending", syncJSON(writes), true)
			if err != nil || syncWrite(p.t.dir, p.slot+".pending", nil, journal) != nil {
				t.Fatal("pending")
			}
			p.gen, s.gen, s.version = 2, 2, 2
			if scenario == "second rotation" {
				p.gen, s.gen, s.version = 3, 3, 3
			}
			if scenario == "conflict" {
				s.rows = nil
				s.add(t, p, key, syncFileType, []byte("theirs"))
			} else if scenario != "missing manifest" {
				manifest := []byte(`{"v":1,"generation":` + string(syncJSON(p.gen)) + `,"objects":{"` + oid + `":[1,"` + mark.Digest + `"]}}`)
				s.add(t, p, "$cutover", "application/vnd.openchamber.cutover+json", manifest)
			}
			switch scenario {
			case "disabled":
				if err := syncWrite(p.t.dir, "kinds.json", nil, []byte(`{"snippets":false}`)); err != nil {
					t.Fatal(err)
				}
			case "offline":
				s.offline = true
			case "different directory":
				p.files.Close()
				if err := os.Rename(p.path, p.path+".old"); err != nil {
					t.Fatal(err)
				}
				if err := os.Mkdir(p.path, 0700); err != nil {
					t.Fatal(err)
				}
				p.files, err = os.Open(p.path)
				if err != nil {
					t.Fatal(err)
				}
			case "local edit":
				if err := syncWrite(p.files, "note.md", nil, []byte("newer")); err != nil {
					t.Fatal(err)
				}
			case "stale manifest":
				p.gen, s.gen = 3, 3
			}
			err = p.resume()
			pending, e := syncRead(p.t.dir, p.slot+".pending")
			if e != nil || s.puts != 0 {
				t.Fatal("unexpected old generation write", e)
			}
			body, e := syncRead(p.files, "note.md")
			if e != nil {
				t.Fatal(e)
			}
			saved, e := syncRead(p.t.dir, p.slot)
			if e != nil {
				t.Fatal(e)
			}
			switch scenario {
			case "lost reply", "second rotation":
				raw, e := p.protect(p.slot, saved, false)
				if err != nil || e != nil || !bytes.Equal(raw, syncJSON(next)) || string(body) != "mine" || pending != nil {
					t.Fatal("did not finish under current key", err, e)
				}
			case "disabled":
				if err != nil || saved != nil || pending != nil || body != nil || s.requests != 0 {
					t.Fatal("resumed disabled space", err)
				}
			case "local edit", "conflict":
				if err != nil || saved != nil || pending != nil || scenario == "local edit" && string(body) != "newer" || scenario == "conflict" && (body != nil || s.requests == 0) {
					t.Fatal("stale transaction applied", err)
				}
			default:
				if err == nil || saved != nil || body != nil || !bytes.Equal(pending, journal) || scenario == "rights" && s.requests != 0 {
					t.Fatal("journal must remain untouched", err)
				}
			}
		})
	}
}
