package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"encoding/json"
	"os"
	"testing"
)

func testPair(t *testing.T) (*ecdsa.PrivateKey, string) {
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := k.Bytes()
	if err != nil {
		t.Fatal(err)
	}
	priv := pushJWK(k)
	priv["d"] = url64.EncodeToString(raw)
	data, err := json.Marshal(map[string]any{"publicJwk": pushJWK(k), "privateJwk": priv})
	if err != nil {
		t.Fatal(err)
	}
	return k, string(data)
}

func TestIdentity(t *testing.T) {
	k, signing := testPair(t)
	_, encryption := testPair(t)
	legacy := `{"relaySigningKey":` + signing + `,"theme":"dark"}`
	for _, c := range []struct {
		name, identity, settings, machine string
		ok                                bool
	}{
		{"managed", `{"encryptionKey":` + encryption + `}`, legacy, relayIdentity(k), true},
		{"wrong-machine", "", legacy, "wrong", false},
		{"retry", `{"signingKey":` + signing + `}`, legacy, "", true},
		{"conflict", `{"signingKey":` + encryption + `}`, legacy, "", false},
		{"reset", "{}", "{}", "", false},
		{"broken", "{", legacy, "", false},
		{"missing-key", "", `{"relaySigningKey":null}`, "", false},
		{"truncated", "", "{", "", false},
		{"duplicate", "", `{"relaySigningKey":null,"relaySigningKey":` + signing + `}`, "", false},
		{"bad-encryption", "", `{"relaySigningKey":` + signing + `,"relayEncryptionKey":{}}`, "", false},
		{"busy", "", legacy, "", false},
		{"fresh", "", "", "", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			path := t.TempDir()
			dir, err := os.Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer dir.Close()
			files := map[string]string{pushIdentityFile: c.identity, "settings.json": c.settings}
			if c.name == "busy" {
				files["settings.json.lock"] = "held"
			}
			for name, data := range files {
				if data != "" {
					if err := os.WriteFile(path+"/"+name, []byte(data), 0600); err != nil {
						t.Fatal(err)
					}
				}
			}
			in := relayFrame{Op: "bind", ServerID: c.machine}
			if c.machine != "" {
				in.Op = "recover"
			}
			got, err := relaySigningKey(int(dir.Fd()), in)
			if (err == nil) != c.ok {
				t.Fatal("unexpected migration result")
			}
			if !c.ok {
				for name, data := range files {
					b, e := os.ReadFile(path + "/" + name)
					if (data == "" && !os.IsNotExist(e)) || string(b) != data {
						t.Fatal("changed", name)
					}
				}
				return
			}
			again, err := relaySigningKey(int(dir.Fd()), relayFrame{Op: "identity"})
			if err != nil || !again.Equal(got) || c.name != "fresh" && !got.Equal(k) {
				t.Fatal("wrong identity")
			}
			if c.settings != "" {
				b, e := os.ReadFile(path + "/settings.json")
				if e != nil || string(b) != `{"theme":"dark"}` {
					t.Fatal("settings not scrubbed")
				}
			}
		})
	}
}
