package main

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdsa"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"ocplace/plat"
)

var publicationID = regexp.MustCompile(`^[a-zA-Z0-9_-]{22}$`)

type publicationPacket struct {
	Action, ID, Key, Access, Pin string
	Secrets                      struct{ Auth, Enc string }
	Kind                         string
	ExpiresAt                    int64
	Document                     json.RawMessage
	IDs                          []string
	Answer                       string
}

func publicationHash(data []byte) string {
	h := sha256.Sum256(data)
	return url64.EncodeToString(h[:])
}

func (p *publicationPacket) seal() ([]byte, string, error) {
	if p.Action == "create" && p.Key == "" {
		key := make([]byte, 32)
		rand.Read(key)
		p.Key = url64.EncodeToString(key)
		if p.Access == "pin" {
			n, err := rand.Int(rand.Reader, big.NewInt(1000000))
			if err != nil {
				return nil, "", err
			}
			p.Pin = fmt.Sprintf("%06d", n)
		}
	}
	auth, enc, err := p.keys()
	if err != nil {
		return nil, "", err
	}
	gcm, err := publicationCipher(enc)
	if err != nil {
		return nil, "", err
	}
	header := make([]byte, 13)
	header[0] = 1
	rand.Read(header[1:])
	return gcm.Seal(header, header[1:], p.Document, []byte("openchamber-share-v1 document")), publicationHash(auth), nil
}

func (p publicationPacket) keys() ([]byte, []byte, error) {
	key := publicationBytes(p.Key)
	salt := p.Pin
	if p.Access == "public" {
		salt = "openchamber-public-walkthrough-v1"
	}
	auth, err := hkdf.Key(sha256.New, key, []byte(salt), "openchamber-share-v1 auth", 32)
	if err != nil {
		return nil, nil, err
	}
	enc, err := hkdf.Key(sha256.New, key, []byte(salt), "openchamber-share-v1 enc", 32)
	if err != nil {
		return nil, nil, err
	}
	return auth, enc, nil
}

func publicationCipher(enc []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(enc)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

func publicationPost(in relayFrame, key *ecdsa.PrivateKey, path, meta string, body []byte, viewer string) ([]byte, error) {
	req, err := http.NewRequest(http.MethodPost, in.Path+path, bytes.NewReader(body))
	if err != nil || req.URL.User != nil || req.URL.Host == "" || req.URL.RawQuery != "" || req.URL.Fragment != "" {
		return nil, badPush
	}
	if key == nil {
		req.Header.Set("Content-Type", "application/json")
		raw, _, err := publicationRequest(in, req, false, viewer)
		return raw, err
	}
	ts := strconv.FormatInt(parityNow().UnixMilli(), 10)
	sig, err := relaySignature(key, strings.Join([]string{ts, "share", in.ServerID, "POST", req.URL.EscapedPath(), publicationHash(body), meta}, "."))
	if err != nil {
		return nil, err
	}
	var proof struct{ Sig string }
	if json.Unmarshal(sig, &proof) != nil {
		return nil, badPush
	}
	pk, err := json.Marshal(pushJWK(key))
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-OpenChamber-Ts", ts)
	req.Header.Set("X-OpenChamber-Sig", proof.Sig)
	req.Header.Set("X-OpenChamber-Pk", url64.EncodeToString(pk))
	req.Header.Set("Content-Type", "application/json")
	if meta != "" {
		req.Header.Set("Content-Type", "application/octet-stream")
		req.Header.Set("X-OpenChamber-Share", meta)
	}
	raw, _, err := publicationRequest(in, req, strings.HasPrefix(path, "/w") || path == "/p", "")
	return raw, err
}

// What the person reads when the relay did not do what was asked. Code is the
// status the relay gave, zero when it was not reached.
type publicationFailure struct {
	Failure string `json:"failure"`
	Code    int    `json:"code"`
}

func (f publicationFailure) Error() string { return f.Failure }

var publicationUnreached = publicationFailure{Failure: "fetch failed"}

// The statuses in which the relay describes a share to its reader.
var viewerStatuses = map[string][]int{"status": {200, 404}, "open": {403, 404, 409, 410, 423}, "answer": {200, 403, 404, 409, 410, 423}}

func publicationRequest(in relayFrame, req *http.Request, upload bool, viewer string) ([]byte, int, error) {
	client := http.Client{Timeout: 30 * time.Second, Transport: &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return publicationUnreached }}
	if upload {
		client.Timeout = 5 * time.Minute
	}
	allowed := controlAllowed(in.Content)
	if runtime.GOOS == "darwin" {
		allowed = policyRevisionMatches("/Library/Application Support/OpenChamber/policy.json", in.Content)
	}
	if !allowed {
		return nil, 0, badPush
	}
	res, err := client.Do(req)
	if err != nil {
		var slow interface{ Timeout() bool }
		if errors.As(err, &slow) && slow.Timeout() {
			return nil, 0, publicationFailure{Failure: "The operation was aborted due to timeout"}
		}
		return nil, 0, publicationUnreached
	}
	defer res.Body.Close()
	limit := int64(16 << 20)
	if viewer == "open" {
		limit = (32 << 20) + 1
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, limit))
	if err != nil {
		return nil, 0, publicationFailure{Failure: "terminated"}
	}
	answered := fmt.Sprintf("The relay answered %d", res.StatusCode)
	if viewer == "open" && res.StatusCode == 200 {
		return raw, 200, nil
	}
	if viewer != "" {
		if !slices.Contains(viewerStatuses[viewer], res.StatusCode) {
			return nil, 0, publicationFailure{Failure: answered, Code: res.StatusCode}
		}
		state, err := viewerState(raw, res.StatusCode)
		if err != nil {
			return nil, 0, publicationFailure{Failure: answered + " without a share state", Code: res.StatusCode}
		}
		return state, res.StatusCode, nil
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		if detail := utf16.Encode([]rune(string(raw))); len(detail) > 0 {
			answered += ": " + string(utf16.Decode(detail[:min(len(detail), 200)]))
		}
		return nil, 0, publicationFailure{Failure: answered, Code: res.StatusCode}
	}
	if !json.Valid(raw) {
		return nil, 0, publicationFailure{Failure: "Unexpected token in the answer of the relay"}
	}
	return raw, res.StatusCode, nil
}

// Link keys come from saved files too, so they are read as loosely as Node
// reads them.
func publicationBytes(text string) []byte {
	var kept strings.Builder
	for _, c := range text {
		if c == '=' {
			break
		}
		switch {
		case c == '+':
			c = '-'
		case c == '/':
			c = '_'
		}
		if c == '-' || c == '_' || c >= '0' && c <= '9' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' {
			kept.WriteRune(c)
		}
	}
	clean := kept.String()
	if len(clean)%4 == 1 {
		clean = clean[:len(clean)-1]
	}
	out, _ := url64.DecodeString(clean)
	return out
}

func publicationRelay(in relayFrame) ([]byte, error) {
	out, err := publicationWork(in)
	var failure publicationFailure
	if errors.As(err, &failure) {
		return json.Marshal(failure)
	}
	return out, err
}

func publicationWork(in relayFrame) ([]byte, error) {
	var p publicationPacket
	if json.Unmarshal(in.Body, &p) != nil {
		return nil, badPush
	}
	if p.Action == "status" {
		req, err := http.NewRequest(http.MethodGet, in.Path+"/p/"+url.PathEscape(p.ID)+"/status", nil)
		if err != nil || req.URL.User != nil || req.URL.Host == "" || req.URL.RawQuery != "" || req.URL.Fragment != "" {
			return nil, badPush
		}
		raw, _, err := publicationRequest(in, req, false, "status")
		return raw, err
	}
	if p.Action == "answer" {
		enc := publicationBytes(p.Secrets.Enc)
		if len(enc) != 16 && len(enc) != 32 {
			return []byte(`{"fault":"Invalid key length"}`), nil
		}
		if !json.Valid(p.Document) {
			return nil, badPush
		}
		gcm, err := publicationCipher(enc)
		if err != nil {
			return nil, err
		}
		header := make([]byte, 13)
		header[0] = 1
		rand.Read(header[1:])
		sealed := gcm.Seal(header, header[1:], p.Document, []byte("openchamber-share-v1 answer"))
		body, _ := json.Marshal(map[string]string{"auth": p.Secrets.Auth, "answer": url64.EncodeToString(sealed)})
		return publicationPost(in, nil, "/p/"+url.PathEscape(p.ID)+"/answer", "", body, "answer")
	}
	if p.Action == "open" {
		auth, enc, err := p.keys()
		if err != nil {
			return nil, err
		}
		body, _ := json.Marshal(map[string]string{"auth": url64.EncodeToString(auth)})
		raw, err := publicationPost(in, nil, "/p/"+url.PathEscape(p.ID)+"/open", "", body, "open")
		if err != nil {
			return nil, err
		}
		if bytes.HasPrefix(raw, []byte(`{"httpStatus":`)) {
			return raw, nil
		}
		plain, ok := publicationOpen(enc, raw, "openchamber-share-v1 document")
		if !ok {
			return []byte(`{"sealed":true}`), nil
		}
		return json.Marshal(map[string]any{"document": json.RawMessage(plain), "secrets": map[string]string{"auth": url64.EncodeToString(auth), "enc": url64.EncodeToString(enc)}})
	}
	// What the relay kept for the sender opens with the key of the link.
	if p.Action == "unseal" {
		_, enc, err := p.keys()
		if err != nil {
			return nil, err
		}
		plain, ok := publicationOpen(enc, publicationBytes(p.Answer), "openchamber-share-v1 answer")
		if !ok {
			return []byte(`{"sealed":true}`), nil
		}
		return json.Marshal(map[string]any{"answer": json.RawMessage(plain)})
	}
	dir, err := plat.OpenDir(in.Root)
	if err != nil {
		return nil, badPush
	}
	defer plat.Close(dir)
	if !plat.CheckDir(dir, in.Dev, in.Ino) {
		return nil, badPush
	}
	key, err := relaySigningKey(dir, in)
	if err != nil || relayIdentity(key) != in.ServerID {
		return nil, badPush
	}
	switch p.Action {
	case "states":
		body, err := json.Marshal(map[string][]string{"ids": p.IDs})
		if err != nil {
			return nil, err
		}
		return publicationPost(in, key, "/p/states", "", body, "")
	case "read":
		return publicationPost(in, key, "/p/states", "", []byte(`{"ids":["`+p.ID+`"]}`), "")
	case "revoke":
		return publicationPost(in, key, "/p/"+url.PathEscape(p.ID)+"/close", "", []byte("{}"), "")
	case "update", "create":
		if len(p.Document)+29 > 32<<20 {
			return []byte(`{"oversize":true}`), nil
		}
		blob, hash, err := p.seal()
		if err != nil {
			return nil, err
		}
		if p.Action == "update" {
			raw, err := publicationPost(in, key, "/w/"+p.ID, "", blob, "")
			if err != nil {
				return nil, err
			}
			var updated struct{ ID string }
			if json.Unmarshal(raw, &updated) != nil || updated.ID != p.ID {
				return []byte(`{"conflict":true}`), nil
			}
			return []byte(`{"updated":true}`), nil
		}
		path := "/w"
		info := map[string]any{"access": p.Access, "expiresAt": p.ExpiresAt, "authHash": hash, "kind": "walkthrough", "wantsAnswer": false}
		if p.Kind != "" {
			if p.Access != "pin" || (p.Kind != "page" && p.Kind != "questionnaire") {
				return nil, badPush
			}
			path = "/p"
			delete(info, "access")
			info["kind"], info["wantsAnswer"] = p.Kind, p.Kind == "questionnaire"
		}
		meta, err := json.Marshal(info)
		if err != nil {
			return nil, err
		}
		raw, err := publicationPost(in, key, path, url64.EncodeToString(meta), blob, "")
		if err != nil {
			return nil, err
		}
		if path == "/p" {
			return raw, nil
		}
		var created struct{ ID, URL string }
		if json.Unmarshal(raw, &created) != nil || !publicationID.MatchString(created.ID) {
			return nil, publicationFailure{Failure: "The relay answered without a share id"}
		}
		u, err := url.Parse(created.URL)
		base, _ := url.Parse(in.Path)
		if err != nil || base == nil || u.Host == "" || u.User != nil || u.EscapedPath() != "/w/"+created.ID ||
			strings.ContainsAny(created.URL, "?#\\") || (u.Scheme != "https" && (u.Scheme != base.Scheme || u.Host != base.Host)) {
			_, _ = publicationPost(in, key, "/p/"+url.PathEscape(created.ID)+"/close", "", []byte("{}"), "")
			return nil, publicationFailure{Failure: "Invalid publication URL", Code: 502}
		}
		var pin any
		if p.Access == "pin" {
			pin = p.Pin
		}
		return json.Marshal(map[string]any{"id": created.ID, "url": created.URL, "key": p.Key, "pin": pin})
	}
	return nil, badPush
}

func publicationOpen(enc, blob []byte, label string) ([]byte, bool) {
	if len(blob) < 29 || blob[0] != 1 {
		return nil, false
	}
	gcm, err := publicationCipher(enc)
	if err != nil {
		return nil, false
	}
	plain, err := gcm.Open(nil, blob[1:13], blob[13:], []byte(label))
	return plain, err == nil && json.Valid(plain)
}

// Only the fields the reader's card knows, and only in their own kinds.
func viewerState(raw []byte, status int) ([]byte, error) {
	var state struct {
		HTTPStatus   int      `json:"httpStatus"`
		Status       string   `json:"status"`
		Kind         *string  `json:"kind,omitempty"`
		ExpiresAt    *float64 `json:"expiresAt,omitempty"`
		WantsAnswer  *bool    `json:"wantsAnswer,omitempty"`
		AttemptsLeft *float64 `json:"attemptsLeft,omitempty"`
		AnsweredAt   *float64 `json:"answeredAt,omitempty"`
		Error        *string  `json:"error,omitempty"`
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil || json.Unmarshal(raw, &state) != nil {
		return nil, badPush
	}
	for _, name := range []string{"kind", "expiresAt", "wantsAnswer", "attemptsLeft", "error"} {
		if string(fields[name]) == "null" {
			return nil, badPush
		}
	}
	if !slices.Contains([]string{"open", "locked", "answered", "expired", "cancelled", "missing"}, state.Status) {
		return nil, badPush
	}
	state.HTTPStatus = status
	return json.Marshal(state)
}
