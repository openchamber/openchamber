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
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
)

var publicationID = regexp.MustCompile(`^[a-zA-Z0-9_-]{22}$`)

type publicationPacket struct {
	Action, ID, Key, Access, Pin string
	Secrets                      struct{ Auth, Enc string }
	Kind                         string
	ExpiresAt                    int64
	Document                     json.RawMessage
}

func publicationHash(data []byte) string {
	h := sha256.Sum256(data)
	return url64.EncodeToString(h[:])
}

func (p *publicationPacket) seal() ([]byte, string, error) {
	if p.Action == "create" {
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
	key, err := url64.Strict().DecodeString(p.Key)
	if err != nil || len(key) != 32 {
		return nil, nil, badPush
	}
	salt := p.Pin
	if p.Access == "public" {
		salt = "openchamber-public-walkthrough-v1"
	} else if p.Access != "pin" || len(salt) != 6 {
		return nil, nil, badPush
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

func publicationPost(in relayFrame, key *ecdsa.PrivateKey, path, meta string, body []byte) ([]byte, error) {
	req, err := http.NewRequest(http.MethodPost, in.Path+path, bytes.NewReader(body))
	if err != nil || req.URL.User != nil || req.URL.Host == "" || req.URL.RawQuery != "" || req.URL.Fragment != "" {
		return nil, badPush
	}
	if key == nil {
		req.Header.Set("Content-Type", "application/json")
		return publicationRequest(in, req, false)
	}
	ts := strconv.FormatInt(time.Now().UnixMilli(), 10)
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
	return publicationRequest(in, req, strings.HasPrefix(path, "/w") || path == "/p")
}

func publicationRequest(in relayFrame, req *http.Request, upload bool) ([]byte, error) {
	client := http.Client{Timeout: 30 * time.Second, Transport: &http.Transport{DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	if upload {
		client.Timeout = 5 * time.Minute
	}
	allowed := controlAllowed(in.Content)
	if runtime.GOOS == "darwin" {
		allowed = policyRevisionMatches("/Library/Application Support/OpenChamber/policy.json", in.Content)
	}
	if !allowed {
		return nil, badPush
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if strings.HasSuffix(req.URL.Path, "/answer") {
		switch res.StatusCode {
		case 409, 410, 423:
			return []byte(`{"refused":true}`), nil
		case 200:
		default:
			return nil, badPush
		}
	}
	if req.Method == http.MethodGet && res.StatusCode == 404 {
		return io.ReadAll(io.LimitReader(res.Body, 65536))
	}
	if strings.HasSuffix(req.URL.Path, "/open") {
		if res.StatusCode == 200 {
			blob, err := io.ReadAll(io.LimitReader(res.Body, (32<<20)+1))
			if err != nil || len(blob) < 29 || len(blob) > 32<<20 || blob[0] != 1 {
				return nil, badPush
			}
			return blob, nil
		}
		switch res.StatusCode {
		case 403, 404, 409, 410, 423:
			return io.ReadAll(io.LimitReader(res.Body, 65536))
		}
	}
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, badPush
	}
	raw, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil || len(raw) > 65536 || !json.Valid(raw) {
		return nil, badPush
	}
	return raw, nil
}

func publicationRelay(dir int, in relayFrame) ([]byte, error) {
	var p publicationPacket
	if json.Unmarshal(in.Body, &p) != nil || (p.Action != "create" && !publicationID.MatchString(p.ID)) {
		return nil, badPush
	}
	if p.Action == "status" {
		req, err := http.NewRequest(http.MethodGet, in.Path+"/p/"+p.ID+"/status", nil)
		if err != nil || req.URL.Scheme != "https" || req.URL.User != nil || req.URL.Host == "" || req.URL.RawQuery != "" || req.URL.Fragment != "" {
			return nil, badPush
		}
		raw, err := publicationRequest(in, req, false)
		if err != nil {
			return nil, err
		}
		return viewerState(raw)
	}
	if p.Action == "answer" {
		auth, err := url64.Strict().DecodeString(p.Secrets.Auth)
		if err != nil || len(auth) != 32 || !strings.HasPrefix(in.Path, "https://") || p.Access != "pin" {
			return nil, badPush
		}
		enc, err := url64.Strict().DecodeString(p.Secrets.Enc)
		if err != nil || len(enc) != 32 || !json.Valid(p.Document) {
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
		return publicationPost(in, nil, "/p/"+p.ID+"/answer", "", body)
	}
	if p.Action == "open" {
		auth, enc, err := p.keys()
		if err != nil || p.Access != "pin" || !strings.HasPrefix(in.Path, "https://") {
			return nil, badPush
		}
		body, _ := json.Marshal(map[string]string{"auth": url64.EncodeToString(auth)})
		raw, err := publicationPost(in, nil, "/p/"+p.ID+"/open", "", body)
		if err != nil || len(raw) == 0 {
			return nil, badPush
		}
		if raw[0] != 1 {
			return viewerState(raw)
		}
		if len(raw) < 29 {
			return nil, badPush
		}
		gcm, err := publicationCipher(enc)
		if err != nil {
			return nil, err
		}
		plain, err := gcm.Open(nil, raw[1:13], raw[13:], []byte("openchamber-share-v1 document"))
		if err != nil || !json.Valid(plain) {
			return nil, badPush
		}
		return json.Marshal(map[string]any{"document": json.RawMessage(plain), "secrets": map[string]string{"auth": url64.EncodeToString(auth), "enc": url64.EncodeToString(enc)}})
	}
	key, err := relaySigningKey(dir, in)
	if err != nil || relayIdentity(key) != in.ServerID {
		return nil, badPush
	}
	switch p.Action {
	case "poll":
		raw, err := publicationPost(in, key, "/p/states", "", []byte(`{"ids":["`+p.ID+`"]}`))
		if err != nil {
			return nil, err
		}
		var reply struct {
			States []struct {
				ID, Status, Answer string
				AnsweredAt         int64
				Opens              []int64
			}
		}
		if json.Unmarshal(raw, &reply) != nil || len(reply.States) != 1 || reply.States[0].ID != p.ID {
			return nil, badPush
		}
		state := reply.States[0]
		if state.Status != "answered" {
			return json.Marshal(map[string]any{"status": state.Status, "opens": state.Opens})
		}
		_, enc, err := p.keys()
		if err != nil || p.Access != "pin" {
			return nil, badPush
		}
		gcm, err := publicationCipher(enc)
		if err != nil {
			return nil, err
		}
		blob, err := url64.Strict().DecodeString(state.Answer)
		if err != nil || len(blob) < 29 || blob[0] != 1 {
			return nil, badPush
		}
		plain, err := gcm.Open(nil, blob[1:13], blob[13:], []byte("openchamber-share-v1 answer"))
		if err != nil || !json.Valid(plain) {
			return nil, badPush
		}
		return json.Marshal(map[string]any{"status": state.Status, "answeredAt": state.AnsweredAt, "opens": state.Opens, "answer": json.RawMessage(plain)})
	case "read":
		return publicationPost(in, key, "/p/states", "", []byte(`{"ids":["`+p.ID+`"]}`))
	case "revoke":
		return publicationPost(in, key, "/p/"+p.ID+"/close", "", []byte("{}"))
	case "update", "create":
		if len(p.Document)+29 > 32<<20 {
			return []byte(`{"oversize":true}`), nil
		}
		blob, hash, err := p.seal()
		if err != nil {
			return nil, err
		}
		if p.Action == "update" {
			raw, err := publicationPost(in, key, "/w/"+p.ID, "", blob)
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
		raw, err := publicationPost(in, key, path, url64.EncodeToString(meta), blob)
		if err != nil {
			return nil, err
		}
		var created struct{ ID, URL string }
		if json.Unmarshal(raw, &created) != nil || !publicationID.MatchString(created.ID) {
			return nil, badPush
		}
		u, err := url.Parse(created.URL)
		base, _ := url.Parse(in.Path)
		if err != nil || u.Host == "" || u.User != nil || !strings.HasSuffix(u.EscapedPath(), path+"/"+created.ID) || len(created.URL) > 8192 ||
			(path == "/w" && u.EscapedPath() != "/w/"+created.ID) ||
			(path == "/p" && created.URL != in.Path+"/p/"+created.ID && !(in.Path == "https://relay.openchamber.dev" && created.URL == "https://share.openchamber.dev/p/"+created.ID)) ||
			strings.ContainsAny(created.URL, "?#\\") || (u.Scheme != "https" && (u.Scheme != base.Scheme || u.Host != base.Host)) {
			_, _ = publicationPost(in, key, "/p/"+created.ID+"/close", "", []byte("{}"))
			return nil, badPush
		}
		var pin any
		if p.Access == "pin" {
			pin = p.Pin
		}
		return json.Marshal(map[string]any{"id": created.ID, "url": created.URL, "key": p.Key, "pin": pin})
	}
	return nil, badPush
}

func viewerState(raw []byte) ([]byte, error) {
	var state struct {
		Status       string `json:"status"`
		Kind         string `json:"kind,omitempty"`
		ExpiresAt    *int64 `json:"expiresAt,omitempty"`
		WantsAnswer  *bool  `json:"wantsAnswer,omitempty"`
		AttemptsLeft *int   `json:"attemptsLeft,omitempty"`
		Error        string `json:"error,omitempty"`
		PinRejected  bool   `json:"pinRejected"`
	}
	if json.Unmarshal(raw, &state) != nil {
		return nil, badPush
	}
	state.PinRejected = state.Error == "wrong-pin"
	state.Error = ""
	return json.Marshal(state)
}
