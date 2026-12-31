package main

import (
	"bytes"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"encoding/json"
	"math/big"
	"regexp"
	"sort"
)

var pageAccountID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
var pageDeviceID = regexp.MustCompile(`^[a-zA-Z0-9_-]{16,64}$`)

type pageDirectory struct {
	Incarnation string `json:"incarnation"`
	Heads       []struct {
		Bytes     string `json:"bytes"`
		Signature string `json:"signature"`
	} `json:"heads"`
}

// Field order is part of the account-core canonical encoding. Re-encoding
// also rejects duplicate or unknown fields and omitted nullable fields.
type pageMember struct {
	ID      string  `json:"id"`
	Kind    string  `json:"kind"`
	Enc     string  `json:"encPub"`
	Sign    string  `json:"signPub"`
	Added   uint64  `json:"addedSeq"`
	Revoked *uint64 `json:"revokedSeq"`
}
type pageSignedHead struct {
	V           int          `json:"v"`
	Keyspace    string       `json:"keyspace"`
	Incarnation string       `json:"incarnation"`
	Seq         uint64       `json:"seq"`
	Prev        *string      `json:"prev"`
	Generation  uint32       `json:"generation"`
	Commit      string       `json:"keyCommit"`
	Ring        string       `json:"keyringDigest"`
	Devices     []pageMember `json:"devices"`
	Recovery    struct {
		Enc   string `json:"encPub"`
		Sign  string `json:"signPub"`
		Since uint64 `json:"sinceSeq"`
	} `json:"recovery"`
	Signer struct {
		Type string `json:"type"`
		ID   string `json:"id,omitempty"`
	} `json:"signer"`
	At uint64 `json:"at"`
}

func pagePoints(enc, sign string) bool {
	_, err := ecdh.P256().NewPublicKey(pageBytes(enc))
	_, err2 := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), pageBytes(sign))
	return err == nil && err2 == nil
}

func (h *pageSignedHead) valid(account, incarnation string) bool {
	if h.V != 1 || h.Keyspace != "acct:"+account || h.Incarnation != incarnation ||
		h.Seq == 0 || h.Seq > 9007199254740991 || h.At > 9007199254740991 ||
		h.Generation == 0 || len(pageBytes(h.Commit)) != 32 || len(pageBytes(h.Ring)) != 32 ||
		len(h.Devices) == 0 || len(h.Devices) > 1000 || h.Recovery.Since == 0 || h.Recovery.Since > h.Seq ||
		!pagePoints(h.Recovery.Enc, h.Recovery.Sign) {
		return false
	}
	seen := make(map[string]bool)
	for _, d := range h.Devices {
		if !pageDeviceID.MatchString(d.ID) || seen[d.ID] || d.Added == 0 || d.Added > h.Seq ||
			(d.Kind != "server" && d.Kind != "browser" && d.Kind != "mobile") ||
			d.Revoked != nil && (*d.Revoked <= d.Added || *d.Revoked > h.Seq) || !pagePoints(d.Enc, d.Sign) {
			return false
		}
		seen[d.ID] = true
	}
	return h.Signer.Type == "device" && seen[h.Signer.ID] || h.Signer.Type == "recovery" && h.Signer.ID == ""
}

func (h *pageSignedHead) follows(prev *pageSignedHead, digest string) bool {
	if prev == nil {
		return h.Seq == 1 && h.Prev == nil && h.Generation == 1 && len(h.Devices) == 1 &&
			h.Signer.Type == "device" && h.Signer.ID == h.Devices[0].ID
	}
	if h.Seq != prev.Seq+1 || h.Prev == nil || *h.Prev != digest || len(h.Devices) < len(prev.Devices) {
		return false
	}
	rekey := h.Recovery != prev.Recovery
	if rekey && (h.Recovery.Since != h.Seq || h.Recovery.Enc == prev.Recovery.Enc || h.Recovery.Sign == prev.Recovery.Sign) {
		return false
	}
	for i, d := range h.Devices {
		if i >= len(prev.Devices) {
			if d.Added != h.Seq || d.Revoked != nil {
				return false
			}
			continue
		}
		old := prev.Devices[i]
		if old.ID != d.ID || old.Kind != d.Kind || old.Sign != d.Sign || old.Enc != d.Enc || old.Added != d.Added {
			return false
		}
		if old.Revoked != nil {
			if d.Revoked == nil || *d.Revoked != *old.Revoked {
				return false
			}
		} else if d.Revoked != nil {
			if *d.Revoked != h.Seq {
				return false
			}
			rekey = true
		}
	}
	bumped := h.Generation == prev.Generation+1
	return (bumped || !rekey && h.Generation == prev.Generation) &&
		(h.Commit != prev.Commit) == bumped && (h.Ring != prev.Ring) == bumped
}

func (h *pageSignedHead) signedBy(prev *pageSignedHead, raw, sig []byte) bool {
	if prev == nil {
		prev = h
	}
	key := prev.Recovery.Sign
	if h.Signer.Type == "device" {
		key = ""
		for _, d := range prev.Devices {
			if d.ID == h.Signer.ID && d.Revoked == nil {
				key = d.Sign
				break
			}
		}
	}
	pub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), pageBytes(key))
	return err == nil && len(sig) == 64 && ecdsa.Verify(pub, pageHash(pageAAD("openchamber-account-v1 head", string(raw))),
		new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:]))
}

func (d pageDirectory) verify(account string) (pageHead, []string, bool) {
	if !pageAccountID.MatchString(account) || len(pageBytes(d.Incarnation)) != 16 || len(d.Heads) == 0 {
		return pageHead{}, nil, false
	}
	type entry struct {
		head     pageSignedHead
		raw, sig []byte
		digest   string
	}
	rows := make([]entry, len(d.Heads))
	for i, s := range d.Heads {
		r := &rows[i]
		r.raw, r.sig = pageBytes(s.Bytes), pageBytes(s.Signature)
		if len(r.raw) > 65535 || json.Unmarshal(r.raw, &r.head) != nil || !bytes.Equal(pageJSON(r.head), r.raw) ||
			!r.head.valid(account, d.Incarnation) {
			return pageHead{}, nil, false
		}
		r.digest = page64(pageHash(r.raw))
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].head.Seq < rows[j].head.Seq })
	var prev *pageSignedHead
	var digest string
	var chain []string
	for i := range rows {
		r := &rows[i]
		if prev != nil && r.head.Seq == prev.Seq && digest == r.digest {
			continue
		}
		if !r.head.follows(prev, digest) || !r.head.signedBy(prev, r.raw, r.sig) {
			return pageHead{}, nil, false
		}
		prev, digest = &r.head, r.digest
		chain = append(chain, digest)
	}
	head := pageHead{Account: account, Root: chain[0], Digest: digest, Incarnation: d.Incarnation, Devices: make(map[string]struct{ Enc, Sign []byte })}
	for _, dev := range prev.Devices {
		if dev.Revoked == nil {
			head.Devices[dev.ID] = struct{ Enc, Sign []byte }{pageBytes(dev.Enc), pageBytes(dev.Sign)}
		}
	}
	return head, chain, len(head.Devices) > 0
}
