package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strconv"
	"time"

	"ocplace/plat"
)

// Rotation runs after retiring the old lease and before activating another.
// Only the remote snapshot and manifest upload are needed; this source never
// exposes a local adapter, a credential grant or a globally published lease.
type rotationSource struct {
	*loginSession
	next []byte
}

func (r *rotationSource) Current() bool {
	_, err := os.Lstat(plat.Policy)
	return os.IsNotExist(err) && r.loginSession.Current()
}

func (r *rotationSource) SyncDirectory() string { return "" }

func (r *rotationSource) SyncMaterial() ([]byte, []byte, uint32, bool) {
	id, key, generation, ok := r.loginSession.SyncMaterial()
	if r.next != nil {
		clear(key)
		return id, bytes.Clone(r.next), generation + 1, ok
	}
	return id, key, generation, ok
}

func (s *loginSession) cutovers(next []byte) ([]syncMap, error) {
	r := &rotationSource{loginSession: s}
	p := &syncAccount{rotation: r, source: r, gen: s.space.Generation, binding: s.b, t: &syncTxn{}}
	var overview syncOverview
	if p.send("GET", "", nil, &overview) != nil || overview.Generation != p.gen || overview.Namespaces == nil {
		return nil, accountUnavailable
	}
	commits := []syncMap{}
	seen := map[string]bool{}
	for _, ns := range overview.Namespaces {
		name := ns.Namespace
		if !syncNamespace.MatchString(name) || seen[name] {
			return nil, syncRefused
		}
		seen[name] = true
		if ns.Version == 0 && ns.Items == 0 {
			continue
		}
		batch := syncBatch{syncAccount: p, name: name, cursor: &syncCursor{}}
		// Read every page and check older rows against the previous signed
		// generation's manifest before carrying their digests forward.
		if err := batch.snapshotRows(nil, ns.Version, ns.Items, true); err != nil {
			return nil, err
		}
		objects := syncMap{}
		for key, mark := range batch.cursor.Seen {
			if key == "$cutover" {
				continue
			}
			oid, err := p.objectID(name, key)
			if err != nil {
				return nil, err
			}
			objects[oid] = []any{mark.Q, mark.Digest}
		}
		oid, err := p.objectID(name, "$cutover")
		if err != nil {
			return nil, err
		}
		h := syncHeader{"$cutover", 1, batch.cursor.Seen["$cutover"].Q + 1, time.Now().UnixMilli(), s.b.Device, false,
			"application/vnd.openchamber.cutover+json", json.RawMessage(`{}`)}
		manifest := syncJSON(struct {
			V          int     `json:"v"`
			Generation uint32  `json:"generation"`
			Objects    syncMap `json:"objects"`
		}{1, p.gen + 1, objects})
		w := &rotationSource{loginSession: s, next: next}
		writer := syncAccount{rotation: w, source: w, gen: p.gen + 1, binding: s.b}
		body, err := writer.seal(name, oid, h, manifest)
		if err != nil {
			return nil, err
		}
		digest := syncHash(body)
		item := syncMap{"oid": oid, "deleted": false, "size": len(body), "digest": digest}
		if len(body) > 16384 {
			var reply struct{ BlobId string }
			path := fmt.Sprintf("/blobs?namespace=%s&size=%d&sha256=%s", name, len(body), digest)
			if p.send("POST", path, body, &reply) != nil || !syncDevice.MatchString(reply.BlobId) {
				return nil, accountUnavailable
			}
			item["blobId"] = reply.BlobId
		} else {
			item["body"] = page64(body)
		}
		commits = append(commits, syncMap{"namespace": name, "baseVersion": ns.Version, "cutover": item})
	}
	return commits, nil
}

func (o *loginOwner) rotate(s *loginSession, keys loginKeys, revoked []string, draft *loginDraft) int {
	if !o.rotationAllowed || s.b.Account != o.row.Account || keys.Device != s.b.Device ||
		slices.Contains(revoked, keys.Device) || !s.Current() || s.head.Generation == ^uint32(0) {
		return 409
	}
	h := s.head
	h.Devices = slices.Clone(h.Devices)
	h.Prev = &s.b.Digest
	h.Seq++
	h.Generation++
	h.At = uint64(time.Now().UnixMilli())
	h.Signer.Type, h.Signer.ID = "device", keys.Device
	for i, member := range h.Devices {
		if member.Revoked == nil && slices.Contains(revoked, member.ID) {
			h.Devices[i].Revoked = &h.Seq
		}
	}
	body := syncMap{"prevHead": s.b.Digest}
	if draft != nil {
		if !draft.replacement || draft.keys.Device != keys.Device || time.Now().After(draft.until) {
			return 410
		}
		secret := loginParseKit(draft.kit)
		defer clear(secret)
		if len(secret) != 18 {
			return 409
		}
		h.Recovery.Enc, h.Recovery.Sign, h.Recovery.Since = draft.keys.Enc.Public, draft.keys.Sign.Public, h.Seq
		box, hash := loginSealBox(secret, loginBox{1, h.Keyspace, h.Incarnation, draft.keys.Enc.Private, draft.keys.Sign.Private, s.b.Root, int(h.Seq)})
		if box == "" {
			return 0
		}
		body["newRecovery"] = syncMap{"recoveryBox": box, "recoveryAdmissionHash": hash}
	}
	adk := pageRandom(32)
	defer clear(adk)
	id, current, generation, ok := s.SyncMaterial()
	defer clear(id)
	defer clear(current)
	if !ok || generation+1 != h.Generation {
		return 409
	}
	ringKeys := map[string]string{strconv.Itoa(int(generation)): page64(current), strconv.Itoa(int(h.Generation)): page64(adk)}
	for g := uint32(1); g < generation; g++ {
		key := s.previousSyncKey(g)
		if len(key) != 32 {
			return 409
		}
		ringKeys[strconv.Itoa(int(g))] = page64(key)
		clear(key)
	}
	plain := loginRingBytes(loginRing{1, h.Keyspace, h.Incarnation, h.Generation, page64(id), ringKeys})
	defer clear(plain)
	if plain == nil {
		return 409
	}
	salt := []byte(h.Keyspace + "\x00" + h.Incarnation)
	prefix := binary.BigEndian.AppendUint32([]byte{1}, h.Generation)
	ring := append(prefix, pageEncrypt(pageGCM(adk, salt, loginLabel+"keyring"), plain, pageAAD(loginLabel+"keyring", string(prefix), h.Keyspace, h.Incarnation))...)
	h.Commit, h.Ring = loginCommit(adk, salt, h.Generation), page64(pageHash(ring))
	raw := pageJSON(h)
	digest := page64(pageHash(raw))
	sig, ok := s.Sign(pageAAD(loginLabel+"head", string(raw)))
	if !ok || !h.valid(s.b.Account, s.b.Incarnation) || !h.follows(&s.head, s.b.Digest) || !h.signedBy(&s.head, raw, sig) {
		return 409
	}
	body["head"] = syncMap{"bytes": page64(raw), "signature": page64(sig)}
	body["keyring"] = page64(ring)
	grant := loginGrant{1, h.Keyspace, h.Incarnation, h.Generation, page64(adk), digest}
	var wraps []syncMap
	for _, member := range h.Devices {
		if member.Revoked != nil {
			continue
		}
		wrap := grant.seal("device-key", pageBytes(member.Enc))
		if wrap == "" {
			return 0
		}
		wraps = append(wraps, syncMap{"deviceId": member.ID, "wrap": wrap})
	}
	self := grant.seal("device-key", pageBytes(keys.Enc.Public))
	recovery := grant.seal("recovery-key", pageBytes(h.Recovery.Enc))
	if self == "" || recovery == "" {
		return 0
	}
	body["wraps"], body["recoveryWrap"] = wraps, recovery
	commits, err := s.cutovers(adk)
	if err != nil || !s.Current() || o.next <= time.Now().UnixMilli() {
		return 503
	}
	body["namespaces"] = commits
	// Store the proposed self wrap alongside the last verified pin before
	// sending. A lost response is settled against the signed chain on unlock.
	keys.Pending = pageJSON(syncMap{"type": "rotate", "keyspace": h.Keyspace, "incarnation": h.Incarnation,
		"generation": h.Generation, "head": loginPin{h.Seq, digest}, "selfWrap": self})
	old := o.keys.Accounts[o.row.Account]
	o.keys.Accounts[o.row.Account] = pageJSON(keys)
	if !o.files.save(loginKeyFile, o.keys) {
		o.keys.Accounts[o.row.Account] = old
		return 0
	}
	var reply struct{ OK bool }
	status := o.call(o.row.Token, "POST", "/v1/keys/rotate", pageJSON(body), &reply)
	if status == 200 && !reply.OK {
		return 0
	}
	return status
}
