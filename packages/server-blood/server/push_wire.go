// Link this file into the host's single Go c-archive. The fixture supplies
// the connection policy separately and never resolves provider names.
package main

import "C"

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
	"unsafe"
)

// One message: to a browser, to a phone, or to the relay when Path names its
// address. A relay message has its signature in the body already.
type pushRequest struct {
	Path       string
	Proxy      string
	Background bool
	Phone      bool
	Target     struct {
		Endpoint, P256dh, Auth, DeviceToken, Environment, PushKey, Platform string
	}
	Config struct {
		PublicKey, PrivateKey, Subject, P8, TeamID, KeyID, BundleID, Environment string
	}
	Body json.RawMessage
}

var badPush = errors.New("invalid push input")
var url64 = base64.RawURLEncoding

func jwtES256(key *ecdsa.PrivateKey, header, claims any) (string, error) {
	h, err := json.Marshal(header)
	if err != nil {
		return "", err
	}
	c, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	input := url64.EncodeToString(h) + "." + url64.EncodeToString(c)
	digest := sha256.Sum256([]byte(input))
	r, s, err := ecdsa.Sign(rand.Reader, key, digest[:])
	if err != nil {
		return "", err
	}
	var sig [64]byte
	r.FillBytes(sig[:32])
	s.FillBytes(sig[32:])
	return input + "." + url64.EncodeToString(sig[:]), nil
}

func encryptPush(key, nonce, plain []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return aead.Seal(nil, nonce, plain, nil), nil
}

// RFC 8291 section 3.4 and RFC 8188: a single final record.
func webRecord(p pushRequest) ([]byte, error) {
	if len(p.Body) > 3993 {
		return nil, badPush
	}
	ua, err := url64.DecodeString(strings.TrimRight(p.Target.P256dh, "="))
	if err != nil {
		return nil, err
	}
	auth, err := url64.DecodeString(strings.TrimRight(p.Target.Auth, "="))
	if err != nil || len(auth) != 16 {
		return nil, badPush
	}
	peer, err := ecdh.P256().NewPublicKey(ua)
	if err != nil {
		return nil, err
	}
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	shared, err := key.ECDH(peer)
	if err != nil {
		return nil, err
	}
	pub := key.PublicKey().Bytes()
	ikm, err := hkdf.Key(sha256.New, shared, auth, "WebPush: info\x00"+string(ua)+string(pub), 32)
	if err != nil {
		return nil, err
	}
	salt := make([]byte, 16)
	rand.Read(salt)
	cek, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	record, err := encryptPush(cek, nonce, append(p.Body, 2))
	if err != nil {
		return nil, err
	}
	header := append(salt, 0, 0, 16, 0, 65)
	return append(append(header, pub...), record...), nil
}

func webRequest(p pushRequest) (*http.Request, error) {
	u, err := url.Parse(p.Target.Endpoint)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return nil, badPush
	}
	// An http address is named as it was given and still asked over TLS.
	audience := u.Scheme + "://" + strings.ToLower(u.Host)
	if u.Scheme == "https" {
		audience = strings.TrimSuffix(audience, ":443")
	} else {
		audience = strings.TrimSuffix(audience, ":80")
		u.Scheme = "https"
	}
	sub, err := url.Parse(p.Config.Subject)
	if err != nil || !(sub.Scheme == "mailto" && sub.Opaque != "" || sub.Scheme == "https" && sub.Hostname() != "") {
		return nil, badPush
	}
	d, err := url64.DecodeString(p.Config.PrivateKey)
	if err != nil {
		return nil, err
	}
	key, err := ecdsa.ParseRawPrivateKey(elliptic.P256(), d)
	if err != nil {
		return nil, err
	}
	publicKey, err := key.PublicKey.Bytes()
	if err != nil || url64.EncodeToString(publicKey) != p.Config.PublicKey {
		return nil, badPush
	}
	jwt, err := jwtES256(key, map[string]string{"alg": "ES256", "typ": "JWT"},
		map[string]any{"aud": audience, "exp": time.Now().Unix() + 43200, "sub": p.Config.Subject})
	if err != nil {
		return nil, err
	}
	wire, err := webRecord(p)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodPost, u.String(), bytes.NewReader(wire))
	if err != nil {
		return nil, err
	}
	req.Header["User-Agent"] = nil
	req.Header.Set("Authorization", "vapid t="+jwt+", k="+p.Config.PublicKey)
	req.Header.Set("Content-Encoding", "aes128gcm")
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("TTL", "2419200")
	req.Header.Set("Urgency", "normal")
	return req, nil
}

func phoneRequest(p pushRequest) (*http.Request, error) {
	cfg := p.Config
	block, _ := pem.Decode([]byte(cfg.P8))
	if block == nil || cfg.KeyID == "" || cfg.TeamID == "" {
		return nil, badPush
	}
	raw, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		return nil, err
	}
	key, ok := raw.(*ecdsa.PrivateKey)
	if !ok || key.Curve != elliptic.P256() {
		return nil, badPush
	}
	jwt, err := jwtES256(key, map[string]string{"alg": "ES256", "kid": cfg.KeyID},
		map[string]any{"iss": cfg.TeamID, "iat": time.Now().Unix()})
	if err != nil {
		return nil, err
	}
	token := strings.TrimSpace(p.Target.DeviceToken)
	if len(token) == 0 || len(token) > 256 || strings.Trim(token, "0123456789abcdefABCDEF") != "" {
		return nil, badPush
	}
	env := cfg.Environment
	if env != "sandbox" && env != "production" {
		env = p.Target.Environment
	}
	host := "api.push.apple.com"
	if env == "sandbox" {
		host = "api.sandbox.push.apple.com"
	}
	var body map[string]json.RawMessage
	if json.Unmarshal(p.Body, &body) != nil {
		return nil, badPush
	}
	content := body["privateContent"]
	delete(body, "privateContent")
	if p.Background {
		if len(content) != 0 || len(body["clear"]) == 0 || len(body["tag"]) != 0 {
			return nil, badPush
		}
	} else if len(content) != 0 || p.Target.PushKey != "" {
		secret, err := base64.StdEncoding.DecodeString(p.Target.PushKey)
		if err != nil || len(secret) != 32 || len(content) == 0 {
			return nil, badPush
		}
		nonce := make([]byte, 12)
		rand.Read(nonce)
		encrypted, err := encryptPush(secret, nonce, content)
		if err != nil {
			return nil, err
		}
		body["enc"], err = json.Marshal("v1." + base64.StdEncoding.EncodeToString(append(nonce, encrypted...)))
		if err != nil {
			return nil, err
		}
	}
	wire, err := json.Marshal(body)
	if err != nil || len(wire) > 4096 {
		return nil, badPush
	}
	req, err := http.NewRequest(http.MethodPost, "https://"+host+"/3/device/"+token, bytes.NewReader(wire))
	if err != nil {
		return nil, err
	}
	if cfg.BundleID == "" {
		cfg.BundleID = "com.openchamber.app"
	}
	req.Header["User-Agent"] = nil
	req.Header.Set("Authorization", "bearer "+jwt)
	req.Header.Set("apns-topic", cfg.BundleID)
	if p.Background {
		req.Header.Set("apns-push-type", "background")
		req.Header.Set("apns-priority", "5")
	} else {
		req.Header.Set("apns-push-type", "alert")
		req.Header.Set("apns-priority", "10")
	}
	var tag string
	if json.Unmarshal(body["tag"], &tag) == nil && tag != "" {
		if len(tag) > 64 {
			tag = tag[:64]
			for !utf8.ValidString(tag) {
				tag = tag[:len(tag)-1]
			}
		}
		req.Header.Set("apns-collapse-id", tag)
	}
	return req, nil
}

// What became of a message. Code 1 is delivered, 2 is a dead address, 0 is
// anything else. The relay answers about each token instead.
type pushResult struct {
	Code  int             `json:"code"`
	Reply json.RawMessage `json:"reply,omitempty"`
}

// A shutdown ends every send that is still waiting.
var (
	pushLifeMu   sync.Mutex
	pushLife     context.Context
	pushLifeDone context.CancelFunc
)

func pushContext() context.Context {
	pushLifeMu.Lock()
	defer pushLifeMu.Unlock()
	if pushLife == nil {
		pushLife, pushLifeDone = context.WithCancel(context.Background())
	}
	return pushLife
}

func pushStop() {
	pushLifeMu.Lock()
	defer pushLifeMu.Unlock()
	if pushLife != nil {
		pushLifeDone()
		pushLife = nil
	}
}

func pushOne(p pushRequest) (out pushResult) {
	if p.Path != "" {
		out.Reply, _ = relayPost(p.Path, p.Proxy, p.Body)
		return
	}
	build := webRequest
	if p.Phone {
		if !directAPNS(&p) {
			return
		}
		build = phoneRequest
	}
	req, err := build(p)
	if err != nil {
		return
	}
	client := pushClient(p.Phone, false)
	defer client.CloseIdleConnections()
	res, err := client.Do(req.WithContext(pushContext()))
	if err != nil {
		return
	}
	defer res.Body.Close()
	switch {
	case p.Phone && res.ProtoMajor != 2:
	case res.StatusCode == 410, !p.Phone && res.StatusCode == 404:
		out.Code = 2
	case p.Phone && res.StatusCode == 200, !p.Phone && res.StatusCode >= 200 && res.StatusCode < 300:
		out.Code = 1
	case p.Phone:
		var response struct{ Reason string }
		data, err := io.ReadAll(io.LimitReader(res.Body, 4097))
		if err == nil && len(data) <= 4096 && json.Unmarshal(data, &response) == nil {
			switch response.Reason {
			case "BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic":
				out.Code = 2
			}
		}
	}
	return
}

// Sends every message at once, so a slow service holds up nobody else. Only
// result codes and relay answers cross back to Blood. Never log provider
// errors, request URLs, response bodies, or headers.
//
//export ocpush_send
func ocpush_send(frame *C.char, out *C.uchar, size C.ulonglong) C.int {
	if C.GoString(frame) == `"stop"` {
		pushStop()
		return 0
	}
	var list []pushRequest
	if json.Unmarshal([]byte(C.GoString(frame)), &list) != nil {
		return -1
	}
	results := make([]pushResult, len(list))
	var wait sync.WaitGroup
	for i, p := range list {
		wait.Go(func() { results[i] = pushOne(p) })
	}
	wait.Wait()
	data, err := json.Marshal(results)
	if err != nil || len(data) > int(size) {
		return -1
	}
	return C.int(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(size)), data))
}
