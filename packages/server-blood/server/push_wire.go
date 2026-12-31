// Link this file into the host's single Go c-archive. The fixture supplies
// the connection policy separately and never resolves provider names.
package main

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
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

type pushRequest struct {
	Relay      bool
	Background bool
	Phone      bool
	Target     struct {
		Endpoint, P256dh, Auth, DeviceToken, Environment, PushKey, Platform string
	}
	Config struct {
		PublicKey, PrivateKey, Subject, P8, TeamID, KeyID, BundleID, Environment string
	}
	DeadlineAt *int64
	Body       json.RawMessage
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
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return nil, badPush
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
		map[string]any{"aud": "https://" + strings.ToLower(strings.TrimSuffix(u.Host, ":443")), "exp": time.Now().Unix() + 43200, "sub": p.Config.Subject})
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

// Only result codes cross back to Blood. Never log provider errors, request
// URLs, response bodies, or headers.
//
//export ocpush_post
func ocpush_post(frame *C.char) C.int {
	var p pushRequest
	if json.Unmarshal([]byte(C.GoString(frame)), &p) != nil {
		return 0
	}
	build := webRequest
	if p.Phone {
		if !directAPNS(&p) {
			return 0
		}
		build = phoneRequest
	}
	req, err := build(p)
	if err != nil {
		return 0
	}
	client, err := pushClient(req)
	if err != nil {
		return 0
	}
	defer client.CloseIdleConnections()
	if p.DeadlineAt != nil && time.Now().UnixMilli() > *p.DeadlineAt {
		return 3
	}
	res, err := client.Do(req)
	if err != nil {
		return 0
	}
	defer res.Body.Close()
	if p.Phone && res.ProtoMajor != 2 {
		return 0
	}
	if res.StatusCode == 410 {
		return 2
	}
	if !p.Phone {
		if res.StatusCode == 404 {
			return 2
		}
		if res.StatusCode >= 200 && res.StatusCode < 300 {
			return 1
		}
		return 0
	}
	if res.StatusCode == 200 {
		return 1
	}
	var response struct{ Reason string }
	data, err := io.ReadAll(io.LimitReader(res.Body, 4097))
	if err == nil && len(data) <= 4096 && json.Unmarshal(data, &response) == nil {
		switch response.Reason {
		case "BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic":
			return 2
		}
	}
	return 0
}
