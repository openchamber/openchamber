package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestMainSyncImport(t *testing.T) {
	for _, scenario := range []string{"conflict", "foreign device", "other incarnation", "wrong oid", "rollback", "corrupt base", "duplicate", "disabled", "symlink", "hash only"} {
		t.Run(scenario, func(t *testing.T) {
			p, s := migrationAccount(t)
			const key = "global/note.md"
			mark := s.add(t, p, key, syncFileType, []byte("theirs"))
			oid := s.rows[0].Oid
			dir := filepath.Join(s.root, "account-sync", "P0nbv-BRyyDMA4kjQk_t-N")
			write := func(file string, data []byte) {
				t.Helper()
				if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(file, data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			device, inc := s.b.Device, s.b.Incarnation
			switch scenario {
			case "foreign device":
				device = "device-0000000002"
			case "other incarnation":
				inc = "old"
			case "wrong oid":
				oid = "wrong"
			case "rollback":
				mark.Q++
			case "disabled":
				write(filepath.Join(s.root, "account-sync/kinds.json"), []byte(`{"snippets":false}`))
			}
			write(filepath.Join(dir, "engine.json"), syncJSON(syncMap{"deviceId": device, "incarnation": inc, "paused": false, "hashKey": "BQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQU", "firstSync": syncMap{"*": syncMap{"choice": "account", "at": 7}}}))
			const hash = "lBz3SGPBmFaqZtg7F8sytxDxlQ_hjy_4yU9_p_cm1Bk"
			meta := []byte(`{"ct":"application/octet-stream","m":{}}`)
			base := append(binary.BigEndian.AppendUint32(nil, uint32(len(meta))), meta...)
			base = append(base, "common"...)
			if scenario == "corrupt base" {
				base[len(base)-1]++
			}
			if scenario != "hash only" {
				write(filepath.Join(dir, "snippets/base", oid+"."+hash), base)
			}
			row := syncMap{"oid": oid, "scope": "global", "baseHash": hash, "status": "conflict", "remote": nil, "pendingRemote": syncMap{"version": 1, "q": mark.Q, "digest": mark.Digest, "deleted": false, "t": 1, "device": s.b.Device}}
			items := [][]any{{key, row}}
			if scenario == "duplicate" {
				items = append(items, items[0])
			}
			state := syncJSON(syncMap{"schemaVersion": 1, "cursor": 1, "retired": false, "confirmedDeletes": nil, "pausedDeletes": []string{key}, "cutover": nil, "items": items, "rejected": []string{}})
			file := filepath.Join(dir, "snippets/state.json")
			write(file, state)
			if scenario == "symlink" {
				if err := os.Rename(file, file+".real"); err != nil {
					t.Fatal(err)
				}
				if err := os.Symlink(file+".real", file); err != nil {
					t.Fatal(err)
				}
			}
			write(filepath.Join(p.path, "note.md"), []byte("mine"))
			raw, err := p.snapshot()
			var doc struct {
				Engine struct {
					FirstSync map[string]struct{ Choice string }
				}
				Base, Local, Remote map[string]syncListing
				PausedDeletes       map[string][]string
			}
			switch scenario {
			case "conflict":
				if err != nil || json.Unmarshal(raw, &doc) != nil || doc.Engine.FirstSync["*"].Choice != "account" || len(doc.PausedDeletes["snippets"]) != 1 || bytes.Contains(raw, []byte("BQUFBQ")) {
					t.Fatal("missing or unsafe engine", err)
				}
				for want, listing := range map[string]map[string]syncListing{"common": doc.Base, "mine": doc.Local, "theirs": doc.Remote} {
					if item := listing["snippets"][key]; item == nil || string(item.Body) != want {
						t.Fatal("lost conflict side", want)
					}
				}
				if err = p.commit(raw); err != nil {
					t.Fatal(err)
				}
				write(file, []byte("broken"))
				p.t.selection = syncStatusSelection
				if _, err = p.snapshot(); err != nil || p.state.Spaces["snippets"].Seen[key] != mark {
					t.Fatal("did not preserve native checkpoint", err)
				}
				return
			case "foreign device", "other incarnation":
				if err != nil || json.Unmarshal(raw, &doc) != nil || len(doc.Base) != 0 || len(doc.Engine.FirstSync) != 0 {
					t.Fatal("crossed owner", err)
				}
			case "disabled":
				if err != nil || s.requests != 0 || p.state.Spaces["snippets"] != nil {
					t.Fatal("consumed disabled space", err)
				}
			case "hash only":
				if err != nil || !bytes.Contains(raw, []byte("web:"+hash)) {
					t.Fatal("lost unmatched baseline", err)
				}
			default:
				if err == nil {
					t.Fatal("accepted ambiguous migration")
				}
			}
			if data, e := os.ReadFile(file); e != nil || !bytes.Equal(data, state) {
				t.Fatal("modified original state", e)
			}
		})
	}
}
