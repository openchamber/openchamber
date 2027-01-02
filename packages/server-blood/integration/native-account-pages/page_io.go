package main

/*
#include <stdint.h>
*/
import "C"

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
	"unicode/utf8"
	"unsafe"
)

// The trusted owner must recheck the client grant, identity, enterprise policy
// and unlock on each operation. Directory returns a verified extension of the
// pinned head, never a lookup by email after the first selection.
type pageProvider interface {
	Propose(pageProof) bool
	StageRecipients(pageProof, []pageRecipientPin) bool
	Commit(string) bool
	Current(session, call string) (pageProof, bool)
	Directory(pageProof, string, string, bool) (pageHead, bool)
	Sign(pageProof, []byte) ([]byte, bool)
	Relay(pageProof, string, string, json.RawMessage) ([]byte, bool)
}

// No unsigned file, environment variable or HTTP request can install a provider.
var pageAuthority pageProvider

type pageProof struct {
	selection                                           *pageSelection
	local                                               bool
	generation                                          <-chan struct{}
	SessionID, CallID, Execution, Client, Owner, Device string
	Account, Machine, Root, Name                        string
}

// Each render has its own identity, even when retrying the same execution.
type pageSelection struct {
	pins []pageRecipientPin
}

type pageRecipientPin struct {
	account, email, incarnation string
	chain                       []string
}

type pageHead struct {
	chain                              []string
	Account, Root, Digest, Incarnation string
	Devices                            map[string]struct{ Enc, Sign []byte }
	confirmSender                      func(string) bool
}
type pageWire struct {
	Op   string
	Body string
}
type pageAddress struct {
	Email, Label, AccountID, Root string
}
type pagePacket struct {
	SessionID, CallID string
	Address           pageAddress
	Document          json.RawMessage
	Deadline          int64
	Want              bool
	Seal              pageSeal
}
type pageSeal struct {
	ID       string          `json:"id"`
	Key      string          `json:"key"`
	Context  string          `json:"context"`
	Manifest string          `json:"manifest"`
	Upload   json.RawMessage `json:"upload"`
}
type pageContext struct {
	V        int    `json:"v"`
	ID       string `json:"shareId"`
	Kind     string `json:"kind"`
	Want     bool   `json:"wantsAnswer"`
	Deadline int64  `json:"deadline"`
	From     struct {
		Account string `json:"accountId"`
		Root    string `json:"root"`
		Device  string `json:"deviceId"`
		Name    string `json:"name"`
	} `json:"from"`
	To struct {
		Account string `json:"accountId"`
		Root    string `json:"root"`
		Digest  string `json:"headDigest"`
	} `json:"to"`
}
type pageObject = map[string]any

var pageEncoding = base64.RawURLEncoding.Strict()

func page64(b []byte) string { return pageEncoding.EncodeToString(b) }
func pageBytes(s string) []byte {
	b, err := pageEncoding.DecodeString(s)
	if err != nil || page64(b) != s {
		return nil
	}
	return b
}
func pageHash(b []byte) []byte { h := sha256.Sum256(b); return h[:] }
func pageAAD(items ...string) []byte {
	var out []byte
	for _, s := range items {
		if len(s) > 65535 {
			panic("oversized page field")
		}
		out = binary.BigEndian.AppendUint16(out, uint16(len(s)))
		out = append(out, s...)
	}
	return out
}
func pageJSON(v any) []byte {
	var buf bytes.Buffer
	e := json.NewEncoder(&buf)
	e.SetEscapeHTML(false)
	if e.Encode(v) != nil {
		return nil
	}
	return bytes.TrimSuffix(buf.Bytes(), []byte("\n"))
}
func pageRandom(n int) []byte { b := make([]byte, n); rand.Read(b); return b }
func pageGCM(secret, salt []byte, label string) cipher.AEAD {
	key, err := hkdf.Key(sha256.New, secret, salt, label, 32)
	if err != nil {
		panic(err)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		panic(err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		panic(err)
	}
	return gcm
}
func pageEncrypt(gcm cipher.AEAD, plain, aad []byte) []byte {
	nonce := pageRandom(12)
	return append(nonce, gcm.Seal(nil, nonce, plain, aad)...)
}
func pageWrap(head pageHead, device string, pub, ctx []byte, id, key string) string {
	peer, err := ecdh.P256().NewPublicKey(pub)
	if err != nil {
		return ""
	}
	ephemeral, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return ""
	}
	shared, err := ephemeral.ECDH(peer)
	if err != nil {
		return ""
	}
	prefix := append([]byte{1, 1}, ephemeral.PublicKey().Bytes()...)
	gcm := pageGCM(shared, pageHash(append(prefix, pub...)), "openchamber-account-v1 wrap page-key")
	aad := pageAAD("openchamber-account-v1 wrap", "page-key", "acct:"+head.Account, head.Incarnation, "\x00\x00\x00\x01", page64(pageHash(pub)), device+":"+page64(ctx))
	payload := []byte(`{"v":1,"shareId":"` + id + `","key":"` + key + `"}`)
	return page64(append(prefix, pageEncrypt(gcm, payload, aad)...))
}
func pagePrepare(p pageProof, a pagePacket, head pageHead) any {
	if len(head.Devices) == 0 || len(pageBytes(head.Digest)) != 32 || len(pageBytes(p.Root)) != 32 ||
		head.Incarnation == "" || len(a.Document) == 0 || a.Deadline <= parityNow().UnixMilli()+300000 {
		return nil
	}
	id, key := page64(pageRandom(16)), pageRandom(32)
	c := pageContext{V: 1, ID: id, Kind: "page", Want: a.Want, Deadline: a.Deadline}
	if a.Want {
		c.Kind = "questionnaire"
	}
	c.From.Account, c.From.Root, c.From.Device, c.From.Name = p.Account, p.Root, p.Machine, p.Name
	c.To.Account, c.To.Root, c.To.Digest = head.Account, head.Root, head.Digest
	raw := pageJSON(c)
	ctx := pageHash(pageAAD("openchamber-page-v1 context", string(raw)))
	doc := append([]byte{1}, pageEncrypt(pageGCM(key, ctx, "openchamber-page-v1 document"), a.Document, pageAAD("openchamber-page-v1 document", string(ctx)))...)
	manifest := pageHash(pageAAD("openchamber-page-v1 manifest", string(ctx), string(pageHash(doc))))
	wraps := map[string]string{}
	for device, keys := range head.Devices {
		wrap := pageWrap(head, device, keys.Enc, ctx, id, page64(key))
		if wrap == "" {
			return nil
		}
		wraps[device] = wrap
	}
	signature, ok := pageAuthority.Sign(p, manifest)
	if !ok || len(signature) != 64 {
		return nil
	}
	upload := pageObject{"shareId": id, "recipientAccountId": head.Account, "kind": c.Kind, "wantsAnswer": c.Want,
		"expiresAt": c.Deadline, "document": page64(doc), "wraps": wraps, "manifest": pageObject{
			"context": page64(raw), "digest": page64(ctx), "signature": page64(signature), "deviceId": p.Machine}}
	return pageSeal{id, page64(key), page64(raw), page64(manifest), pageJSON(upload)}
}
func pageVerify(p pageProof, a pagePacket, raw []byte) any {
	var state struct {
		ShareID, Status string
		AnsweredAt      int64
		Answer          struct{ DeviceID, Answer, Signature string }
	}
	if json.Unmarshal(raw, &state) != nil || state.ShareID != a.Seal.ID {
		return nil
	}
	if state.Status != "answered" {
		switch state.Status {
		case "open", "expired", "cancelled", "missing":
			return pageObject{"status": state.Status}
		}
		return nil
	}
	var upload struct{ Wraps map[string]string }
	var c pageContext
	context := pageBytes(a.Seal.Context)
	key, manifest := pageBytes(a.Seal.Key), pageBytes(a.Seal.Manifest)
	s := state.Answer
	if json.Unmarshal(context, &c) != nil || c.ID != a.Seal.ID || !c.Want || c.From.Root != p.Root ||
		c.From.Account != p.Account || c.From.Device != p.Machine || c.To.Account != a.Address.AccountID ||
		c.To.Root != a.Address.Root || len(key) != 32 || len(manifest) != 32 ||
		json.Unmarshal(a.Seal.Upload, &upload) != nil || upload.Wraps[s.DeviceID] == "" {
		return nil
	}
	head, ok := pageAuthority.Directory(p, "", c.To.Account, false)
	if !ok || head.Account != c.To.Account || head.Root != c.To.Root {
		return nil
	}
	pub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), head.Devices[s.DeviceID].Sign)
	if err != nil {
		return nil
	}
	blob, sig := pageBytes(s.Answer), pageBytes(s.Signature)
	if len(sig) != 64 || len(blob) < 29 || len(blob) > 32768 || blob[0] != 1 {
		return nil
	}
	msg := pageHash(pageAAD("openchamber-page-v1 answer signature", string(manifest), s.DeviceID, string(pageHash(blob))))
	if !ecdsa.Verify(pub, pageHash(msg), new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		return nil
	}
	ctx := pageHash(pageAAD("openchamber-page-v1 context", string(context)))
	plain, err := pageGCM(key, ctx, "openchamber-page-v1 answer").Open(nil, blob[1:13], blob[13:], pageAAD("openchamber-page-v1 answer", string(ctx), s.DeviceID))
	var answer struct {
		V           int
		Summary     *string
		Data        json.RawMessage
		SubmittedAt *int64
	}
	if err != nil || !utf8.Valid(plain) || json.Unmarshal(plain, &answer) != nil || answer.V != 1 || answer.Summary == nil ||
		len(utf16.Encode([]rune(*answer.Summary))) > 500 || answer.SubmittedAt == nil || *answer.SubmittedAt < 0 || len(answer.Data) == 0 {
		return nil
	}
	return pageObject{"status": "answered", "answer": pageObject{"summary": strings.TrimSpace(*answer.Summary),
		"data": answer.Data, "submittedAt": *answer.SubmittedAt, "via": "account"}, "answeredAt": state.AnsweredAt,
		"delivery": pageObject{"messageId": "msg_" + page64(pageRandom(18)), "delivered": false}}
}

var pageEmail = regexp.MustCompile(`^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$`)

func pageDraft(body string, local bool) any {
	var p pageProof
	var request struct {
		Input struct {
			Title string
			Share struct {
				Recipients     []string
				ExpectAnswer   *bool
				ExpiresInHours *int
				Summary        string
				Message, Plan  json.RawMessage
			}
		}
	}
	if json.Unmarshal([]byte(body), &p) != nil || json.Unmarshal([]byte(body), &request) != nil {
		return nil
	}
	in := request.Input.Share
	title := strings.TrimSpace(request.Input.Title)
	if title == "" || len(title) > 120 || len(in.Recipients) == 0 || len(in.Recipients) > 10 || len(in.Summary) > 200 ||
		in.Message != nil || in.Plan != nil || p.Execution == "" || p.SessionID == "" || p.CallID == "" {
		return nil
	}
	if local {
		if p.Client != "" || p.Owner != "" || p.Device != "" {
			return nil
		}
		p.local = true
	} else if p.Client == "" || p.Owner == "" || p.Device == "" {
		return nil
	}
	// All identity fields come from the owner, never the input object.
	p.Account, p.Machine, p.Root, p.Name = "", "", "", ""
	p.selection = &pageSelection{}
	if !pageAuthority.Propose(p) {
		return nil
	}
	now := parityNow()
	end := now
	for left := 48 * time.Hour; left > 0; {
		midnight := time.Date(end.Year(), end.Month(), end.Day()+1, 0, 0, 0, 0, end.Location())
		if end.Weekday() == time.Sunday || end.Weekday() == time.Saturday {
			end = midnight
			continue
		}
		step := min(midnight.Sub(end), left)
		end = end.Add(step)
		left -= step
	}
	if hours := in.ExpiresInHours; hours != nil {
		if *hours < 1 {
			return nil
		}
		if *hours < 100 {
			end = minPageTime(end, now.Add(time.Duration(*hours)*time.Hour))
		}
	}
	var recipients, views []pageObject
	var pins []pageRecipientPin
	seen := map[string]bool{}
	for i, raw := range in.Recipients {
		email := strings.ToLower(strings.TrimSpace(raw))
		label := email
		if before, after, ok := strings.Cut(strings.TrimSpace(raw), "<"); ok && strings.HasSuffix(after, ">") {
			email = strings.ToLower(strings.TrimSpace(strings.TrimSuffix(after, ">")))
			label = strings.TrimSpace(before)
			if label == "" || len(label) > 60 || strings.ContainsAny(label, "<>\r\n") {
				return nil
			}
		}
		if seen[email] || !pageEmail.MatchString(email) || len(email) > 254 {
			return nil
		}
		seen[email] = true
		head, ok := pageAuthority.Directory(p, email, "", true)
		if !ok || head.Account == "" || len(pageBytes(head.Root)) != 32 || len(head.chain) == 0 || head.chain[0] != head.Root {
			return nil
		}
		pins = append(pins, pageRecipientPin{head.Account, email, head.Incarnation, head.chain})
		recipients = append(recipients, pageObject{"recipientId": "r" + strconv.Itoa(i+1), "via": "account", "status": "preparing",
			"email": email, "label": label, "opens": []string{}, "address": pageAddress{email, label, head.Account, head.Root}})
		views = append(views, pageObject{"label": label, "status": "preparing"})
	}
	if !pageAuthority.StageRecipients(p, pins) {
		return nil
	}
	return pageObject{"title": title, "summary": in.Summary, "createdAt": now.UnixMilli(), "expiresAt": end.UnixMilli(),
		"expectAnswer": in.ExpectAnswer == nil || *in.ExpectAnswer, "recipients": recipients,
		"result": pageObject{"title": title, "shared": pageObject{"expiresAt": end.UTC().Format("2006-01-02T15:04:05.000Z"), "recipients": views},
			"note": "The card shows the current status. Each answer arrives later in this session. Do not wait or poll."}}
}
func minPageTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

type pageInboxProvider interface {
	pageProvider
	Identity() (pageProof, bool)
	EncryptionPublic(pageProof) ([]byte, bool)
	Derive(pageProof, []byte) ([]byte, bool)
}

type pageIncoming struct {
	Base, ID, ShareID, FromAccountID, Status string
	Account                                  struct{ OwnAccountID, DeviceID, Context, Manifest, PageKey string }
	Input                                    struct {
		Summary string
		Data    json.RawMessage
	}
}

func pageReceivedID(p pageProof, base, share string) string {
	key := strings.Join([]string{"account", p.Account, p.Machine, base, share}, "\x00")
	return "ra_" + hex.EncodeToString(pageHash([]byte(key))[:16])
}

func pageReceive(a pageInboxProvider, p pageProof, r pageIncoming, host string) any {
	raw, ok := a.Relay(p, "share", r.ShareID, nil)
	var s struct {
		Document, Wrap, FromAccountID, Status, Kind string
		WantsAnswer                                 bool
		ExpiresAt                                   int64
		Manifest                                    struct{ Context, Digest, Signature, DeviceID string }
	}
	if !ok || json.Unmarshal(raw, &s) != nil || s.Status != "open" || s.FromAccountID != r.FromAccountID {
		return nil
	}
	m := s.Manifest
	context := pageBytes(m.Context)
	var c pageContext
	now := parityNow().UnixMilli()
	if len(context) > 4096 || json.Unmarshal(context, &c) != nil || !bytes.Equal(context, pageJSON(c)) || c.V != 1 ||
		c.ID != r.ShareID || c.To.Account != p.Account || c.To.Root != p.Root || len(pageBytes(c.To.Digest)) != 32 ||
		c.From.Account != s.FromAccountID || c.From.Device != m.DeviceID || len(utf16.Encode([]rune(c.From.Name))) > 80 ||
		c.Deadline <= now || c.Deadline != s.ExpiresAt || c.Kind != s.Kind || c.Want != s.WantsAnswer ||
		(c.Kind != "page" && c.Kind != "questionnaire") {
		return nil
	}
	ctx := pageHash(pageAAD("openchamber-page-v1 context", string(context)))
	doc, sig, wrap := pageBytes(s.Document), pageBytes(m.Signature), pageBytes(s.Wrap)
	if m.Digest != page64(ctx) || len(doc) < 29 || len(doc) > 131072 || doc[0] != 1 || len(sig) != 64 ||
		len(wrap) < 95 || len(wrap) > 1024 || wrap[0] != 1 || wrap[1] != 1 {
		return nil
	}
	sender, ok := a.Directory(p, "", c.From.Account, false)
	if !ok || sender.Account != c.From.Account || sender.Root != c.From.Root {
		return nil
	}
	manifest := pageHash(pageAAD("openchamber-page-v1 manifest", string(ctx), string(pageHash(doc))))
	pub, err := ecdsa.ParseUncompressedPublicKey(elliptic.P256(), sender.Devices[c.From.Device].Sign)
	if err != nil || !ecdsa.Verify(pub, pageHash(manifest), new(big.Int).SetBytes(sig[:32]), new(big.Int).SetBytes(sig[32:])) {
		return nil
	}
	own, ok := a.Directory(p, "", p.Account, false)
	if !ok || own.Account != p.Account || own.Root != p.Root || own.Incarnation == "" {
		return nil
	}
	enc, ok := a.EncryptionPublic(p)
	if !ok || len(enc) != 65 || !bytes.Equal(enc, own.Devices[p.Machine].Enc) {
		return nil
	}
	shared, ok := a.Derive(p, wrap[2:67])
	if !ok || len(shared) != 32 {
		return nil
	}
	defer clear(shared)
	aad := pageAAD("openchamber-account-v1 wrap", "page-key", "acct:"+p.Account, own.Incarnation, "\x00\x00\x00\x01", page64(pageHash(enc)), p.Machine+":"+page64(ctx))
	gcm := pageGCM(shared, pageHash(append(wrap[:67:67], enc...)), "openchamber-account-v1 wrap page-key")
	unwrapped, err := gcm.Open(nil, wrap[67:79], wrap[79:], aad)
	var payload struct {
		V            int
		ShareID, Key string
	}
	if err != nil || json.Unmarshal(unwrapped, &payload) != nil || payload.V != 1 || payload.ShareID != r.ShareID || len(pageBytes(payload.Key)) != 32 {
		return nil
	}
	plain, err := pageGCM(pageBytes(payload.Key), ctx, "openchamber-page-v1 document").Open(nil, doc[1:13], doc[13:], pageAAD("openchamber-page-v1 document", string(ctx)))
	var d struct {
		V           int
		HTML, Title string
		Source      json.RawMessage
	}
	if err != nil || !utf8.Valid(plain) || !loginUnique(plain) || json.Unmarshal(plain, &d) != nil || d.V != 1 || strings.TrimSpace(d.HTML) == "" || len(d.Title) > 480 {
		return nil
	}
	var source any
	var src struct{ Format, Text, Summary string }
	if json.Unmarshal(d.Source, &src) == nil && src.Format == "html" && src.Text != "" {
		source = pageObject{"format": "html", "text": src.Text, "summary": src.Summary}
	}
	name := strings.TrimSpace(c.From.Name)
	if name == "" {
		name = c.From.Account
	}
	if c.Deadline <= parityNow().UnixMilli() || sender.Account != p.Account && (sender.confirmSender == nil || !sender.confirmSender(name)) {
		return nil
	}
	return pageObject{"html": d.HTML, "row": pageObject{"version": 1, "id": r.ID, "base": r.Base, "shareId": r.ShareID, "host": host, "linkKey": "", "secrets": nil,
		"createdAt": now, "updatedAt": now, "status": "open", "kind": c.Kind, "wantsAnswer": c.Want, "expiresAt": c.Deadline, "attemptsLeft": nil,
		"title": d.Title, "source": source, "answer": nil, "via": "account", "account": pageObject{"ownAccountId": p.Account, "deviceId": p.Machine,
			"fromAccountId": c.From.Account, "senderLabel": name, "contact": "unconfirmed", "pageKey": payload.Key, "context": m.Context, "manifest": page64(manifest)}}}
}

func pageInbox(req pageWire) any {
	a, ok := pageAuthority.(pageInboxProvider)
	var r pageIncoming
	if !ok || json.Unmarshal([]byte(req.Body), &r) != nil {
		return nil
	}
	p, ok := a.Identity()
	base, err := url.Parse(r.Base)
	if !ok || err != nil || base.Host == "" || p.Account == "" || p.Machine == "" {
		return nil
	}
	if req.Op == "inbox" {
		raw, ok := a.Relay(p, "inbox", "", nil)
		var batch struct{ Shares []pageIncoming }
		if !ok || json.Unmarshal(raw, &batch) != nil {
			return nil
		}
		rows := []pageObject{}
		for _, s := range batch.Shares {
			if len(rows) >= 100 {
				break
			}
			if len(pageBytes(s.ShareID)) != 16 || len(s.FromAccountID) > 64 || s.FromAccountID == "" {
				continue
			}
			switch s.Status {
			case "open", "cancelled", "answered", "expired":
				rows = append(rows, pageObject{"base": r.Base, "id": pageReceivedID(p, r.Base, s.ShareID), "shareId": s.ShareID, "fromAccountId": s.FromAccountID, "status": s.Status})
			}
		}
		return rows
	}
	if len(pageBytes(r.ShareID)) != 16 || r.ID != pageReceivedID(p, r.Base, r.ShareID) {
		return nil
	}
	if req.Op == "receive" {
		return pageReceive(a, p, r, base.Host)
	}
	k := r.Account
	if k.OwnAccountID != p.Account || k.DeviceID != p.Machine {
		return nil
	}
	if req.Op == "serves" {
		return true
	}
	var c pageContext
	context, key, manifest := pageBytes(k.Context), pageBytes(k.PageKey), pageBytes(k.Manifest)
	now := parityNow().UnixMilli()
	if json.Unmarshal(context, &c) != nil || c.ID != r.ShareID || c.To.Account != p.Account || c.To.Root != p.Root ||
		!c.Want || c.Deadline <= now || len(key) != 32 || len(manifest) != 32 || len(context) > 4096 {
		return nil
	}
	summary := r.Input.Summary
	if len(r.Input.Data) == 0 {
		r.Input.Data = json.RawMessage("null")
	}
	if len(utf16.Encode([]rune(string(r.Input.Data)))) > 16000 {
		return pageObject{"oversize": true}
	}
	if strings.TrimSpace(summary) == "" || len(utf16.Encode([]rune(summary))) > 500 {
		return pageObject{"invalid": true}
	}
	ctx := pageHash(pageAAD("openchamber-page-v1 context", string(context)))
	answer := pageObject{"summary": summary, "data": r.Input.Data, "submittedAt": now, "v": 1}
	blob := append([]byte{1}, pageEncrypt(pageGCM(key, ctx, "openchamber-page-v1 answer"), pageJSON(answer), pageAAD("openchamber-page-v1 answer", string(ctx), p.Machine))...)
	if len(blob) > 32768 {
		return pageObject{"invalid": true}
	}
	sig, ok := a.Sign(p, pageHash(pageAAD("openchamber-page-v1 answer signature", string(manifest), p.Machine, string(pageHash(blob)))))
	if !ok || len(sig) != 64 {
		return nil
	}
	raw, ok := a.Relay(p, "answer", r.ShareID, pageJSON(pageObject{"answer": page64(blob), "signature": page64(sig), "deviceId": p.Machine}))
	var result struct {
		OK     bool
		Status string
	}
	if !ok || json.Unmarshal(raw, &result) != nil {
		return nil
	}
	if !result.OK {
		return pageObject{"status": result.Status}
	}
	delete(answer, "v")
	return pageObject{"status": "answered", "answer": answer}
}

func pageExchange(req pageWire) any {
	if pageAuthority == nil {
		return nil
	}
	switch req.Op {
	case "inbox", "receive", "serves", "reply":
		return pageInbox(req)
	case "render", "local-render":
		return pageDraft(req.Body, req.Op == "local-render")
	case "commit":
		return pageAuthority.Commit(req.Body)
	}
	var a pagePacket
	if json.Unmarshal([]byte(req.Body), &a) != nil {
		return nil
	}
	p, ok := pageAuthority.Current(a.SessionID, a.CallID)
	if !ok || p.SessionID != a.SessionID || p.CallID != a.CallID || p.Account == "" || p.Machine == "" {
		return nil
	}
	switch req.Op {
	case "current":
		return pageObject{"owner": p.Owner, "device": p.Device}
	case "seal", "post":
		head, ok := pageAuthority.Directory(p, "", a.Address.AccountID, true)
		if !ok || head.Account != a.Address.AccountID || head.Root != a.Address.Root {
			return nil
		}
		if req.Op == "seal" {
			return pagePrepare(p, a, head)
		}
		var context pageContext
		if json.Unmarshal(pageBytes(a.Seal.Context), &context) != nil || context.From.Account != p.Account ||
			context.From.Root != p.Root || context.From.Device != p.Machine || context.To.Account != head.Account ||
			context.To.Digest != head.Digest || context.ID != a.Seal.ID {
			return nil
		}
	case "withdraw", "state", "ack":
	default:
		return nil
	}
	if len(pageBytes(a.Seal.ID)) != 16 {
		return nil
	}
	raw, ok := pageAuthority.Relay(p, req.Op, a.Seal.ID, a.Seal.Upload)
	if !ok {
		return nil
	}
	if req.Op == "post" || req.Op == "ack" {
		var r struct{ ShareID string }
		if json.Unmarshal(raw, &r) != nil || r.ShareID != a.Seal.ID {
			return nil
		}
		return true
	}
	return pageVerify(p, a, raw)
}

//export oclaunch_native_page_io
func oclaunch_native_page_io(input *C.char, n C.uint64_t, out *C.char, limit C.uint64_t) (result C.uint64_t) {
	defer func() {
		if recover() != nil {
			result = 0
		}
	}()
	if n > 1048576 || limit > 1048576 {
		return 0
	}
	var req pageWire
	if json.Unmarshal(C.GoBytes(unsafe.Pointer(input), C.int(n)), &req) != nil {
		return 0
	}
	reply := pageExchange(req)
	if reply == nil {
		return 0
	}
	raw := pageJSON(reply)
	if len(raw) > int(limit) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), raw))
}
