package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

func (p *syncAccount) send(method, path string, data []byte, out any) error {
	if !p.current() || p.t.selection == "tasks" && p.task.active && !p.taskCurrent() {
		return accountUnavailable
	}
	parent, request := p.lease.ctx, p.lease.Request
	if p.rotation != nil {
		parent, request = p.rotation.ctx, p.rotation.Request
	}
	ctx, cancel := context.WithTimeout(parent, 10*time.Second)
	defer cancel()
	sep := "?"
	if strings.Contains(path, "?") {
		sep = "&"
	}
	status, body, err := request(ctx, method, "/v1/sync"+path+sep+"keyspace="+url.QueryEscape(p.binding.Keyspace), data)
	if err != nil || !p.current() || len(body) > 16<<20 || p.t.selection == "tasks" && p.task.active && !p.taskCurrent() {
		return accountUnavailable
	}
	if status == 409 {
		var reply struct{ Error string }
		if json.Unmarshal(body, &reply) == nil && reply.Error == "version_conflict" {
			return syncChanged
		}
	}
	if status < 200 || status >= 300 {
		return accountUnavailable
	}
	if raw, ok := out.(*[]byte); ok {
		*raw = body
		return nil
	}
	if json.Unmarshal(body, out) != nil {
		return accountUnavailable
	}
	return nil
}

type syncRow struct {
	Oid, Writer, Body, BlobId string
	Size                      int
	Version                   uint64
	Generation                uint32
	Deleted                   *bool
}

type syncCommitRequest struct {
	BaseVersion uint64
	Generation  uint32
	Incarnation string
	Items       []struct{ Oid, Digest string }
}

func (p *syncBatch) confirms(request syncCommitRequest) (bool, error) {
	if len(request.Items) == 0 || p.cursor.Version <= request.BaseVersion {
		return false, nil
	}
	matches := map[string]string{}
	for key, mark := range p.cursor.Seen {
		oid, err := p.objectID(p.name, key)
		if err != nil {
			return false, err
		}
		matches[oid] = mark.Digest
	}
	for _, item := range request.Items {
		if item.Digest == "" || matches[item.Oid] != item.Digest {
			return false, nil
		}
	}
	return true, nil
}

// Account Core cutover.ts: a current, authenticated manifest lists the
// sequence and envelope digest of each surviving older object by OID.
func syncCutover(item *syncItem, generation uint32) (map[string]syncMark, error) {
	var manifest struct {
		V          int              `json:"v"`
		Generation uint32           `json:"generation"`
		Objects    map[string][]any `json:"objects"`
	}
	if item == nil || item.ContentType != "application/vnd.openchamber.cutover+json" ||
		json.Unmarshal(item.Body, &manifest) != nil || manifest.V != 1 || manifest.Generation != generation ||
		manifest.Objects == nil || len(manifest.Objects) > 10000 || !bytes.Equal(syncJSON(manifest), item.Body) {
		return nil, syncRefused
	}
	listed := make(map[string]syncMark, len(manifest.Objects))
	for oid, pair := range manifest.Objects {
		if len(pair) != 2 || len(oid) != 22 || !syncDevice.MatchString(oid) {
			return nil, syncRefused
		}
		q, ok := pair[0].(float64)
		digest, text := pair[1].(string)
		raw, err := syncEncoding.DecodeString(digest)
		if !ok || q < 1 || q > syncInteger || q != float64(uint64(q)) || !text || err != nil || len(raw) != 32 || syncEncoding.EncodeToString(raw) != digest {
			return nil, syncRefused
		}
		listed[oid] = syncMark{uint64(q), digest}
	}
	return listed, nil
}

type syncOverview struct {
	Generation uint32
	Namespaces []struct {
		Namespace      string
		Version, Items uint64
	}
}

func (p *syncBatch) pull(doc syncMap) error {
	syncSpace := p.name
	var overview syncOverview
	if err := p.send("GET", "", nil, &overview); err != nil || overview.Generation != p.gen || overview.Namespaces == nil {
		return accountUnavailable
	}
	var version, count uint64
	found := false
	for _, s := range overview.Namespaces {
		if !syncNamespace.MatchString(s.Namespace) {
			return accountUnavailable
		}
		if s.Namespace != syncSpace {
			if doc != nil && (s.Namespace == "secrets" || s.Namespace == "ssh-keys") && (p.t.selection == "*public" || !p.binding.Secrets) {
				if s.Items != 0 && (p.t.selection == "*public" || p.t.selection == "*secrets") {
					doc["omitted"].(syncMap)[s.Namespace] = true
				}
				continue
			}
			if !p.adapters[s.Namespace] && (s.Items != 0 || s.Version != 0) {
				p.incomplete = true
			}
			continue
		}
		if found {
			return accountUnavailable
		}
		found = true
		version, count = s.Version, s.Items
	}
	return p.snapshotRows(doc, version, count, found)
}

func (p *syncBatch) snapshotRows(doc syncMap, version, count uint64, found bool) error {
	syncSpace := p.name
	if count > 10000 || version < p.cursor.Version || version > syncInteger {
		return syncRefused
	}
	seen := map[string]syncMark{}
	var cutover map[string]syncMark
	older := map[string]syncMark{}
	p.reencrypt = map[string]bool{}
	p.remote = syncListing{}
	digests := map[string]string{}
	skillClocks := syncMap{}
	tombs := map[string]bool{}
	after := ""
	total := 0
	for found {
		var page struct {
			At        uint64
			Items     []syncRow
			NextAfter json.RawMessage
		}
		path := fmt.Sprintf("/%s?snapshot=1&at=%d", syncSpace, version)
		if after != "" {
			path += "&after=" + after
		}
		if err := p.send("GET", path, nil, &page); err != nil || page.At != version || page.Items == nil {
			return accountUnavailable
		}
		for _, row := range page.Items {
			if row.Generation == 0 || row.Generation > p.gen {
				return accountUnavailable
			}
			if row.Deleted == nil || row.Version > version || row.Version == 0 ||
				row.Size < 34 || row.Size > 6<<20 || row.Oid <= after || len(row.Oid) != 22 || !syncDevice.MatchString(row.Oid) ||
				(row.BlobId == "") == (row.Body == "") {
				return syncRefused
			}
			after = row.Oid
			var body []byte
			var err error
			if row.BlobId != "" {
				if !syncDevice.MatchString(row.BlobId) {
					return syncRefused
				}
				if p.send("GET", "/blobs/"+row.BlobId, nil, &body) != nil {
					return accountUnavailable
				}
			} else {
				body, err = syncEncoding.DecodeString(row.Body)
			}
			if err != nil || len(body) != row.Size {
				return syncRefused
			}
			h, item, err := p.openAt(syncSpace, row.Oid, body, row.Generation)
			if err != nil || h.Device != row.Writer || h.Delete != *row.Deleted {
				return syncRefused
			}
			mark := syncMark{h.Sequence, syncHash(body)}
			old := p.cursor.Seen[h.Key]
			if mark.Q < old.Q || mark.Q == old.Q && mark.Digest != old.Digest || seen[h.Key].Q != 0 {
				return syncRefused
			}
			seen[h.Key] = mark
			if h.Key == "$cutover" {
				if row.Generation != p.gen || h.Schema != 1 {
					return syncRefused
				}
				cutover, err = syncCutover(item, p.gen)
				if err != nil {
					return err
				}
				continue
			}
			if row.Generation != p.gen {
				older[row.Oid] = mark
				if item != nil && !strings.HasPrefix(h.Key, "$") && h.Schema == 1 && (syncSpace != "sign-ins" || h.Device == p.binding.Device) {
					p.reencrypt[h.Key] = true
				}
			}
			if doc == nil {
				// A lost ACK is confirmed by digests. What other devices wrote
				// since then need not be readable here.
				continue
			}
			if h.Schema != 1 {
				return syncNewer
			}
			if h.Key == "$state" {
				var state struct{ Retired *bool }
				if item == nil || item.ContentType != "application/json" || json.Unmarshal(item.Body, &state) != nil || state.Retired == nil {
					return syncRefused
				}
				p.retired = *state.Retired
				continue
			}
			if (syncSpace == "sign-ins" && !strings.HasSuffix(h.Key, "/"+h.Device)) || !p.validItem(h.Key, item) {
				return syncRefused
			}
			if item != nil {
				total += len(item.Body)
				if total > 8<<20 {
					return syncRefused
				}
			} else if string(h.Meta) == `{"retired":true}` {
				tombs[h.Key] = true
			}
			p.remote[h.Key] = item
			digests[h.Key] = mark.Digest
			if syncSpace == "skills" && item != nil {
				skillClocks[h.Key] = syncMap{"t": h.Time, "device": h.Device}
			}
		}
		if string(page.NextAfter) == "null" {
			break
		}
		var next string
		if len(page.Items) == 0 || json.Unmarshal(page.NextAfter, &next) != nil || next != after || uint64(len(seen)) >= count {
			return syncRefused
		}
	}
	if uint64(len(seen)) != count {
		return syncRefused
	}
	// The manifest can sort after the last old object on another page.
	// Check the complete snapshot before publishing any rows or cursors.
	for oid, mark := range older {
		if cutover[oid] != mark {
			return syncRefused
		}
	}
	for k := range p.cursor.Seen {
		if seen[k].Q == 0 {
			return syncRefused
		}
	}
	p.cursor.Version = version
	p.cursor.Seen = seen
	if doc != nil {
		if syncSpace == "skills" {
			doc["skillClocks"] = skillClocks
		}
		doc["remote"].(syncMap)[syncSpace] = p.remote
		doc["digests"].(syncMap)[syncSpace] = digests
		doc["retired"].(syncMap)[syncSpace] = p.retired
		doc["tombstones"].(syncMap)[syncSpace] = tombs
	}
	return nil
}

func (p *syncBatch) validItem(key string, item *syncItem) bool {
	if syncPath(p.name, key) == "" || len(key) > 1024 || key == "" {
		return false
	}
	if item != nil && (len(item.Body) > 5000000 || item.Meta == nil || (item.ContentType != syncFileType && (item.ContentType != "application/json" || !json.Valid(item.Body)))) {
		return false
	}
	if p.name == "snippets" {
		return syncSnippet.MatchString(key) && (item == nil || (item.ContentType == syncFileType && len(item.Body) > 0 && utf8.Valid(item.Body) && len(item.Meta) == 0))
	}
	if p.name == "tasks" {
		return p.permitted("tasks") && taskValid(p.task.base.pin, key, item)
	}
	if p.name == "extensions" && !extensionValid(p.syncAccount, key, item) {
		return false
	}
	if !configSyncValid(p.name, key, item) || !knowledgeSyncValid(p.syncAccount, p.name, key, item) || !libraryValid(p.name, key, item) {
		return false
	}
	if credentialSpace(p.name) {
		return p.credentialLive(p.name) && p.credentials[p.name].valid(key, item)
	}
	return p.storage != nil && p.permitted(p.name)
}

func (p *syncBatch) push(next syncListing, retired bool) ([]byte, error) {
	syncSpace := p.name
	if retired != p.retired {
		next["$state"] = &syncItem{syncJSON(syncMap{"retired": retired}), "application/json", syncMap{}}
	}
	for key := range p.remote {
		if _, ok := next[key]; !ok {
			next[key] = nil
		}
	}
	var items []syncMap
	inline := 0
	for key, item := range next {
		if !p.reencrypt[key] && bytes.Equal(syncJSON(item), syncJSON(p.remote[key])) {
			continue
		}
		if key != "$state" && ((syncSpace == "sign-ins" && !strings.HasSuffix(key, "/"+p.binding.Device)) || !p.validItem(key, item)) {
			return nil, accountUnavailable
		}
		oid, err := p.objectID(syncSpace, key)
		if err != nil {
			return nil, err
		}
		h := syncHeader{key, 1, p.cursor.Seen[key].Q + 1, parityNow().UnixMilli(), p.binding.Device, item == nil, syncFileType, json.RawMessage(`{}`)}
		var plain []byte
		if item != nil {
			h.Type = item.ContentType
			h.Meta = syncJSON(item.Meta)
			plain = item.Body
		} else if retired {
			h.Meta = json.RawMessage(`{"retired":true}`)
		}
		body, err := p.seal(syncSpace, oid, h, plain)
		if err != nil {
			return nil, err
		}
		digest := syncHash(body)
		entry := syncMap{"oid": oid, "deleted": h.Delete, "size": len(body), "digest": digest}
		if len(body) > 16384 {
			var reply struct{ BlobId string }
			path := fmt.Sprintf("/blobs?namespace=%s&size=%d&sha256=%s", syncSpace, len(body), digest)
			if !p.credentialLive(syncSpace) || p.send("POST", path, body, &reply) != nil || !p.credentialLive(syncSpace) || !syncDevice.MatchString(reply.BlobId) {
				return nil, accountUnavailable
			}
			entry["blobId"] = reply.BlobId
		} else {
			text := syncEncoding.EncodeToString(body)
			inline += len(text)
			entry["body"] = text
		}
		items = append(items, entry)
		p.cursor.Seen[key] = syncMark{h.Sequence, digest}
	}
	if len(items) == 0 {
		return nil, nil
	}
	if len(items) > 500 || inline > 4<<20 {
		return nil, accountUnavailable
	}
	nonce := make([]byte, 18)
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	p.cursor.Version++
	return syncJSON(syncMap{"baseVersion": p.cursor.Version - 1, "incarnation": p.binding.Incarnation, "generation": p.gen, "commitId": syncEncoding.EncodeToString(nonce), "items": items}), nil
}
