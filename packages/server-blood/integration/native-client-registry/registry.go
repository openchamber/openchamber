package main

/*
#include <stdint.h>
*/
import "C"

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"io"
	"math/big"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	"ocplace/plat"
)

type registryMembers interface {
	LiveDevices() []string
	ClientSigningKey(string) ([]byte, string, bool)
}

type registryRequest struct {
	Op, Profile, Client, Grant, Target string
	Dev, Inode                         uint64
	Proof                              struct {
		DeviceID, Nonce, Sig string
		At                   int64
	}
}

type registryRow struct {
	ID, TokenHash, AccountID, AccountDeviceID, ProofDeviceID  string
	ClientKind, AuthMethod, CreatedAt, DenyAccountAccessScope string
	DedupeKey                                                 string
	IssuedBy, RevokedAt, ExpiresAt                            json.RawMessage
	DenyAccountAccess, AgentsOff, LocalOnly                   bool
}

// Readers never trust the path by itself. Match both the directory bound at
// unlock and the exact credential fingerprint in the private regular file.
func registryRead(b accountBinding, profile string) ([]registryRow, bool) {
	dir, err := syscall.Open(profile, syscall.O_DIRECTORY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, false
	}
	defer syscall.Close(dir)
	var st syscall.Stat_t
	if syscall.Fstat(dir, &st) != nil || uint64(st.Dev) != b.Dev || st.Ino != b.Inode ||
		st.Mode&0777 != 0700 || int(st.Uid) != os.Geteuid() {
		return nil, false
	}
	fd, err := plat.Openat(dir, "remote-clients.json", syscall.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, false
	}
	f := os.NewFile(uintptr(fd), "registry")
	defer f.Close()
	if syscall.Fstat(fd, &st) != nil || st.Mode&syscall.S_IFMT != syscall.S_IFREG ||
		st.Mode&077 != 0 || int(st.Uid) != os.Geteuid() || st.Nlink != 1 || st.Size > 16<<20 {
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(f, st.Size+1))
	var doc struct {
		Version int
		Clients []registryRow
	}
	if err != nil || int64(len(data)) != st.Size || !loginUnique(data) || json.Unmarshal(data, &doc) != nil || doc.Version != 1 {
		return nil, false
	}
	return doc.Clients, true
}

func clientPageGrant(source accountSource, profile, client string) (pageGrant, bool) {
	return registryGrant(source, profile, client, "")
}

func registryGrant(source accountSource, profile, client, target string) (pageGrant, bool) {
	return registryRole(source, profile, client, target, "")
}

// The background sender is a client of its own. It never passes for a window,
// and a window never passes for it.
func registryRole(source accountSource, profile, client, target, sender string) (pageGrant, bool) {
	var no pageGrant
	members, ok := source.(registryMembers)
	if !ok || !source.Current() || len(client) != 64 {
		return no, false
	}
	b := source.Binding()
	rows, ok := registryRead(b, profile)
	if !ok {
		return no, false
	}
	var r *registryRow
	ids := make(map[string]bool)
	for i := range rows {
		row := &rows[i]
		if row.ID == "" || ids[row.ID] {
			return no, false
		}
		ids[row.ID] = true
		if row.TokenHash == client {
			if r != nil {
				return no, false
			}
			r = row
		}
	}
	if r == nil || target != "" && target != r.ID || r.AuthMethod != "account-grant" || r.AccountID != b.Account ||
		r.AccountDeviceID == "" || r.ProofDeviceID != r.AccountDeviceID || r.AgentsOff ||
		!slices.Contains([]string{"browser", "mobile", "desktop"}, r.ClientKind) ||
		string(r.RevokedAt) != "null" || (len(r.IssuedBy) != 0 && string(r.IssuedBy) != "null") ||
		!slices.Contains(members.LiveDevices(), r.ProofDeviceID) {
		return no, false
	}
	if sender == "" && strings.HasPrefix(r.DedupeKey, senderPrefix) || sender != "" &&
		(r.DedupeKey != sender || !r.LocalOnly || r.ClientKind != "desktop" || r.ProofDeviceID != b.Device || string(r.ExpiresAt) == "null") {
		return no, false
	}
	key, instance, live := members.ClientSigningKey(r.ProofDeviceID)
	if !live || instance != b.Machine || len(key) != 65 {
		return no, false
	}
	for _, row := range rows {
		if row.DenyAccountAccess && row.DenyAccountAccessScope != "hub" && strings.TrimSpace(row.AccountID) == b.Account &&
			strings.TrimSpace(row.ProofDeviceID) == r.ProofDeviceID {
			return no, false
		}
	}
	var expires int64
	if string(r.ExpiresAt) != "null" {
		var t time.Time
		if json.Unmarshal(r.ExpiresAt, &t) != nil || t.UnixMilli() <= time.Now().UnixMilli() {
			return no, false
		}
		expires = t.UnixMilli()
	}
	if !source.Current() || b != source.Binding() {
		return no, false
	}
	raw, _ := json.Marshal(r)
	sum := sha256.Sum256(raw)
	return pageGrant{Client: client, Account: b.Account, Method: r.AuthMethod, Revision: hex.EncodeToString(sum[:]), ExpiresAt: expires}, true
}

var registryNonces = struct {
	sync.Mutex
	seen map[[2]string]time.Time
}{seen: make(map[[2]string]time.Time)}

func registryMessage(b accountBinding, req registryRequest, instance string) ([]byte, bool) {
	p := req.Proof
	var msg []byte
	for _, s := range []string{"openchamber-account-v1 connect", b.Keyspace, b.Incarnation, req.Grant, instance, b.Device,
		p.DeviceID, p.Nonce, strconv.FormatInt(p.At, 10)} {
		if len(s) == 0 || len(s) > 65535 {
			return nil, false
		}
		msg = binary.BigEndian.AppendUint16(msg, uint16(len(s)))
		msg = append(msg, s...)
	}
	sum := sha256.Sum256(msg)
	return sum[:], true
}

// account-core/connect.ts hashes the length-prefixed message, then WebCrypto
// ECDSA hashes that digest again. WebCrypto uses a fixed-width r || s.
func registryProof(b accountBinding, req registryRequest, pub []byte, instance string) bool {
	p := req.Proof
	now := time.Now()
	if p.At < now.UnixMilli()-300000 || p.At > now.UnixMilli()+300000 || instance == "" {
		return false
	}
	enc := base64.RawURLEncoding.Strict()
	nonce, err := enc.DecodeString(p.Nonce)
	if err != nil || len(nonce) != 16 || enc.EncodeToString(nonce) != p.Nonce {
		return false
	}
	sig, err := enc.DecodeString(p.Sig)
	if err != nil || len(sig) != 64 || enc.EncodeToString(sig) != p.Sig {
		return false
	}
	x, y := elliptic.Unmarshal(elliptic.P256(), pub)
	if x == nil {
		return false
	}
	first, ok := registryMessage(b, req, instance)
	if !ok {
		return false
	}
	h := sha256.Sum256(first)
	if !ecdsa.Verify(&ecdsa.PublicKey{Curve: elliptic.P256(), X: x, Y: y}, h[:], new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		return false
	}
	registryNonces.Lock()
	defer registryNonces.Unlock()
	for k, until := range registryNonces.seen {
		if !now.Before(until) {
			delete(registryNonces.seen, k)
		}
	}
	key := [2]string{p.DeviceID, p.Nonce}
	if _, ok := registryNonces.seen[key]; ok || len(registryNonces.seen) >= 65536 {
		return false
	}
	registryNonces.seen[key] = now.Add(10 * time.Minute)
	return true
}

func registryTimeout(l accountLease) (context.Context, context.CancelFunc) {
	return context.WithTimeout(l.ctx, 10*time.Second)
}

func registryExchange(req registryRequest) map[string]string {
	l, ok := accountAcquire()
	if !ok {
		return nil
	}
	defer l.Close()
	b := l.Binding()
	members, ok := l.g.source.(registryMembers)
	if !ok || b.Dev != req.Dev || b.Inode != req.Inode || !l.Current() {
		return nil
	}
	if req.Op == "check" {
		g, ok := registryGrant(l.g.source, req.Profile, req.Client, req.Target)
		if !ok || !l.Current() {
			return nil
		}
		return map[string]string{"revision": g.Revision, "generation": b.Generation}
	}
	switch req.Op {
	case "sender":
		return senderPoll(l, req)
	case "hold":
		return senderHold(l, req)
	}
	if req.Op != "verify" || !strings.HasPrefix(req.Grant, "oc_grant_") || len(req.Grant) <= 9 ||
		len(req.Grant) > 128 || len(req.Proof.DeviceID) > 64 {
		return nil
	}
	body, _ := json.Marshal(map[string]string{"grant": req.Grant})
	ctx, cancel := registryTimeout(l)
	defer cancel()
	status, data, err := l.Request(ctx, "POST", "/v1/connect-grants/verify", body)
	defer clear(data)
	if err != nil || status >= 500 {
		return map[string]string{"error": "unreachable"}
	}
	var v struct {
		Account struct{ ID string }
		Device  struct{ ID, Kind, Name, Platform string }
		Access  string
	}
	if status != 200 || len(data) > 65536 || !loginUnique(data) || json.Unmarshal(data, &v) != nil || v.Account.ID != b.Account {
		return map[string]string{"error": "rejected"}
	}
	if v.Device.ID == "" || v.Device.ID != req.Proof.DeviceID {
		return map[string]string{"error": "bad_proof"}
	}
	if !slices.Contains(members.LiveDevices(), v.Device.ID) {
		return map[string]string{"error": "device_not_member"}
	}
	key, instance, ok := members.ClientSigningKey(v.Device.ID)
	if !ok || instance != b.Machine || !registryProof(b, req, key, instance) {
		return map[string]string{"error": "bad_proof"}
	}
	again, current, ok := members.ClientSigningKey(v.Device.ID)
	if !ok || current != instance || !bytes.Equal(key, again) || !l.Current() {
		return nil
	}
	return map[string]string{"account": v.Account.ID, "device": v.Device.ID, "kind": v.Device.Kind,
		"name": v.Device.Name, "platform": v.Device.Platform, "access": v.Access, "generation": b.Generation}
}

// The background sender of scheduled tasks, as integration/schedule-client
// describes it. This device asks for its own connect grant and proves itself
// with the unlocked key, exactly like a window. The client it gets stays in
// memory for one supervisor generation. Nothing here decides whether a task may
// run: the caller asks only for a task its owner turned on at this computer.
const senderPrefix = "schedule:"

type heldSender struct {
	binding accountBinding
	client  string
}

var senderHeld atomic.Pointer[heldSender]
var senderToken = regexp.MustCompile(`^oc_client_[A-Za-z0-9_-]{43}$`)

func senderKey(b accountBinding) string {
	raw, _ := json.Marshal([]string{b.Account, b.Device})
	return senderPrefix + string(raw)
}

type senderSource interface{ SenderExpiry() int64 }

type senderJob struct {
	binding accountBinding
	done    chan struct{}
	ended   time.Time
	answer  map[string]string
}

var senderAsk struct {
	sync.Mutex
	job *senderJob
}

// The caller holds the server's writer, and the service may take its time or
// never answer. So the requests run on their own, and the caller asks again
// until the answer is there. It gets each answer once, only on the lease facts
// it was asked for, and checks everything again before it registers anything.
func senderPoll(l accountLease, req registryRequest) map[string]string {
	pin := senderPin(l.Binding())
	senderAsk.Lock()
	defer senderAsk.Unlock()
	if job := senderAsk.job; job != nil && job.binding == pin {
		select {
		case <-job.done:
			senderAsk.job = nil
			if time.Since(job.ended) < 10*time.Second {
				if !l.Current() {
					return nil
				}
				return job.answer
			}
		default:
			return map[string]string{"state": "pending"}
		}
	}
	job := &senderJob{binding: pin, done: make(chan struct{})}
	senderAsk.job = job
	go func() {
		defer func() {
			if recover() != nil {
				job.answer = nil
			}
			job.ended = time.Now()
			close(job.done)
		}()
		own, ok := accountAcquire()
		if !ok {
			return
		}
		defer own.Close()
		if senderPin(own.Binding()) == pin {
			job.answer = senderGrant(own, req)
		}
	}()
	return map[string]string{"state": "pending"}
}

func senderGrant(l accountLease, req registryRequest) map[string]string {
	b := l.Binding()
	source, ok := l.g.source.(senderSource)
	if !ok || b.Device == "" {
		return nil
	}
	body, _ := json.Marshal(map[string]string{"instanceId": b.Machine})
	ctx, cancel := registryTimeout(l)
	defer cancel()
	status, data, err := l.Request(ctx, "POST", "/v1/connect-grants", body)
	defer clear(data)
	if err != nil || status >= 500 || status == 429 {
		return map[string]string{"error": "unreachable"}
	}
	var issued struct{ Grant string }
	if status != 200 || len(data) > 65536 || !loginUnique(data) || json.Unmarshal(data, &issued) != nil ||
		!strings.HasPrefix(issued.Grant, "oc_grant_") {
		return map[string]string{"error": "rejected"}
	}
	nonce := make([]byte, 16)
	rand.Read(nonce)
	proof := registryRequest{Op: "verify", Profile: req.Profile, Dev: req.Dev, Inode: req.Inode, Grant: issued.Grant}
	proof.Proof.DeviceID, proof.Proof.Nonce, proof.Proof.At = b.Device, base64.RawURLEncoding.EncodeToString(nonce), time.Now().UnixMilli()
	digest, ok := registryMessage(b, proof, b.Machine)
	if !ok {
		return nil
	}
	sig, ok := l.Sign(digest)
	if !ok {
		return nil
	}
	proof.Proof.Sig = base64.RawURLEncoding.EncodeToString(sig)
	answer := registryExchange(proof)
	if answer == nil || answer["error"] != "" {
		return answer
	}
	if answer["device"] != b.Device || answer["account"] != b.Account || answer["generation"] != b.Generation || !l.Current() {
		return nil
	}
	answer["dedupe"] = senderKey(b)
	answer["expires"] = time.UnixMilli(source.SenderExpiry()).UTC().Format("2006-01-02T15:04:05.000Z")
	return answer
}

func senderHold(l accountLease, req registryRequest) map[string]string {
	b := l.Binding()
	if !senderToken.MatchString(req.Client) {
		return nil
	}
	sum := sha256.Sum256([]byte(req.Client))
	grant, ok := registryRole(l.g.source, req.Profile, hex.EncodeToString(sum[:]), "", senderKey(b))
	if !ok || !l.Current() {
		return nil
	}
	senderHeld.Store(&heldSender{binding: senderPin(b), client: req.Client})
	return map[string]string{"revision": grant.Revision, "generation": b.Generation}
}

// A renewed lease changes only these labels.
func senderPin(b accountBinding) accountBinding {
	b.Credential, b.Name, b.Relay, b.Secrets, b.Allowed = "", "", "", false, false
	return b
}

// A renewed lease keeps the sender only while every pinned fact is the same:
// account, device, access epoch, key head, profile and supervisor generation.
func senderClient(b accountBinding) string {
	h := senderHeld.Load()
	if h == nil || h.binding != senderPin(b) {
		return ""
	}
	return h.client
}

//export oclaunch_client_registry
func oclaunch_client_registry(input *C.char, n C.uint64_t, out *C.char, limit C.uint64_t) (result C.uint64_t) {
	defer func() {
		if recover() != nil {
			result = 0
		}
	}()
	if n > 131072 || limit > 65536 {
		return 0
	}
	var req registryRequest
	if json.Unmarshal(unsafe.Slice((*byte)(unsafe.Pointer(input)), int(n)), &req) != nil {
		return 0
	}
	answer := registryExchange(req)
	if answer == nil {
		return 0
	}
	raw, err := json.Marshal(answer)
	if err != nil || len(raw) > int(limit) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), raw))
}
