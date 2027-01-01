package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Notices to the phones of this server's account. The account service passes
// them on and sees no text: each phone gets its own sealed copy.
type accountPush struct {
	Content json.RawMessage
	Tag     string
	Tags    []string
	Badge   *int64
}

type accountPhone struct {
	DeviceID, Platform string
	SealPublicJwk      *struct{ Kty, Crv, X, Y *string }
}

type accountPhones struct {
	token, version, instance string
	rows                     []accountPhone
}

var (
	accountPhonesMu   sync.Mutex
	accountPhonesHeld accountPhones
	accountPushTag    = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,30}$`)
)

func accountTag(value string) string {
	if accountPushTag.MatchString(value) {
		return value
	}
	sum := sha256.Sum256([]byte(value))
	return "h:" + base64.RawURLEncoding.EncodeToString(sum[:])[:28]
}

func accountSeal(instance string, phone accountPhone, content []byte) string {
	x, errX := base64.RawURLEncoding.DecodeString(strings.TrimRight(*phone.SealPublicJwk.X, "="))
	y, errY := base64.RawURLEncoding.DecodeString(strings.TrimRight(*phone.SealPublicJwk.Y, "="))
	if errX != nil || errY != nil || len(x) != 32 || len(y) != 32 {
		return ""
	}
	recipient, err := ecdh.P256().NewPublicKey(append(append([]byte{4}, x...), y...))
	if err != nil {
		return ""
	}
	own, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return ""
	}
	shared, err := own.ECDH(recipient)
	if err != nil {
		return ""
	}
	key, err := hkdf.Key(sha256.New, shared, nil, "openchamber-push-v2", 32)
	if err != nil {
		return ""
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return ""
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return ""
	}
	nonce := pageRandom(12)
	sealed := append(own.PublicKey().Bytes(), nonce...)
	return "v2." + base64.StdEncoding.EncodeToString(gcm.Seal(sealed, nonce, content, []byte(instance+"."+phone.DeviceID)))
}

// The list is asked for once per version the heartbeat named.
func (a *machineAccount) phones(ctx context.Context) []accountPhone {
	accountPhonesMu.Lock()
	held := accountPhonesHeld
	accountPhonesMu.Unlock()
	if held.token == a.token && held.instance == a.instance && a.phonesVersion != nil && held.version == *a.phonesVersion {
		return held.rows
	}
	status, raw, err := loginHTTP(ctx, a.api, a.token, "GET", "/v1/push/devices", nil)
	var answer struct {
		Version *string
		Devices []accountPhone
	}
	if err != nil || status != 200 || json.Unmarshal(raw, &answer) != nil || answer.Version == nil || answer.Devices == nil {
		return nil
	}
	for _, phone := range answer.Devices {
		key := phone.SealPublicJwk
		if phone.DeviceID == "" || phone.Platform != "ios" && phone.Platform != "android" || key == nil || key.X == nil || key.Y == nil ||
			key.Kty == nil || *key.Kty != "EC" || key.Crv == nil || *key.Crv != "P-256" {
			return nil
		}
	}
	accountPhonesMu.Lock()
	accountPhonesHeld = accountPhones{token: a.token, version: *answer.Version, instance: a.instance, rows: answer.Devices}
	accountPhonesMu.Unlock()
	return answer.Devices
}

// Each request has its own time, as the phones may be many.
func (a *machineAccount) post(path string, body map[string]any) (delivered []string) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	status, raw, err := loginHTTP(ctx, a.api, a.token, "POST", path, pageJSON(body))
	var answer struct {
		Results []struct {
			DeviceID *string
			OK       *bool
		}
	}
	if err != nil || status != 200 || json.Unmarshal(raw, &answer) != nil {
		return nil
	}
	for _, row := range answer.Results {
		if row.DeviceID == nil || row.OK == nil {
			return nil
		}
		if *row.OK {
			delivered = append(delivered, *row.DeviceID)
		}
	}
	return delivered
}

func (a *machineAccount) notify(ctx context.Context, q accountPush) []string {
	delivered := []string{}
	if a.instance == "" {
		return delivered
	}
	rows := []map[string]any{}
	for _, phone := range a.phones(ctx) {
		sealed := accountSeal(a.instance, phone, q.Content)
		if sealed == "" || len(sealed) > 3072 {
			continue
		}
		row := map[string]any{"deviceId": phone.DeviceID, "sealed": sealed}
		if q.Tag != "" {
			row["collapseId"] = accountTag(q.Tag)
		}
		if q.Badge != nil {
			row["badge"] = *q.Badge
		}
		rows = append(rows, row)
	}
	for len(rows) > 0 {
		n := min(50, len(rows))
		delivered = append(delivered, a.post("/v1/push/account/send", map[string]any{"notifications": rows[:n]})...)
		rows = rows[n:]
	}
	return delivered
}

func (a *machineAccount) unnotify(ctx context.Context, q accountPush) {
	if a.instance == "" {
		return
	}
	ids, tags, seen := []string{}, []string{}, map[string]bool{}
	for _, phone := range a.phones(ctx) {
		ids = append(ids, phone.DeviceID)
	}
	for _, entry := range q.Tags {
		name, _, _ := strings.Cut(entry, "@")
		if tag := accountTag(name); !seen[tag] {
			seen[tag] = true
			tags = append(tags, tag)
		}
	}
	for ; len(tags) > 0; tags = tags[min(20, len(tags)):] {
		for left := ids; len(left) > 0; left = left[min(50, len(left)):] {
			body := map[string]any{"deviceIds": left[:min(50, len(left))], "tags": tags[:min(20, len(tags))]}
			if q.Badge != nil {
				body["badge"] = *q.Badge
			}
			a.post("/v1/push/account/clear", body)
		}
	}
}
