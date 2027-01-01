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
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAccountPushSealsForEachPhone(t *testing.T) {
	phone, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	point := phone.PublicKey().Bytes()
	lists, sent := 0, []map[string]any{}
	service := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "GET" {
			lists++
			w.Write(pageJSON(map[string]any{"version": "v1", "devices": []any{map[string]any{"deviceId": "one", "platform": "ios",
				"sealPublicJwk": map[string]string{"kty": "EC", "crv": "P-256", "x": page64(point[1:33]), "y": page64(point[33:])}}}}))
			return
		}
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		json.Unmarshal(raw, &body)
		sent = append(sent, body)
		w.Write([]byte(`{"results":[{"deviceId":"one","ok":true},{"deviceId":"two","ok":false}]}`))
	}))
	defer service.Close()
	version := "v1"
	a := &machineAccount{api: service.URL, token: "oc_app_push", instance: "inst", phonesVersion: &version}
	badge := int64(2)
	for range 2 {
		got := a.notify(context.Background(), accountPush{Content: []byte(`{"title":"T"}`), Tag: "ready ses", Badge: &badge})
		if len(got) != 1 || got[0] != "one" {
			t.Fatal("delivered", got)
		}
	}
	if lists != 1 || len(sent) != 2 {
		t.Fatal("list asked again", lists, len(sent))
	}
	row := sent[0]["notifications"].([]any)[0].(map[string]any)
	if row["badge"] != 2.0 || row["collapseId"] != accountTag("ready ses") || len(accountTag("ready ses")) != 30 {
		t.Fatal(row)
	}
	raw, err := base64.StdEncoding.DecodeString(row["sealed"].(string)[3:])
	if err != nil {
		t.Fatal(err)
	}
	from, err := ecdh.P256().NewPublicKey(raw[:65])
	if err != nil {
		t.Fatal(err)
	}
	shared, _ := phone.ECDH(from)
	key, _ := hkdf.Key(sha256.New, shared, nil, "openchamber-push-v2", 32)
	block, _ := aes.NewCipher(key)
	gcm, _ := cipher.NewGCM(block)
	if plain, err := gcm.Open(nil, raw[65:77], raw[77:], []byte("inst.one")); err != nil || string(plain) != `{"title":"T"}` {
		t.Fatal(string(plain), err)
	}
	a.unnotify(context.Background(), accountPush{Tags: []string{"ready@1", "ready@2"}})
	if body := sent[2]; len(body["tags"].([]any)) != 1 || body["tags"].([]any)[0] != "ready" {
		t.Fatal(sent[2])
	}
}
