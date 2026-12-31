package main

import (
	"context"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"ocplace/plat"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func apnsHost(host string) bool {
	return host == "api.push.apple.com" || host == "api.sandbox.push.apple.com"
}

func apnsToken(token string) bool {
	if len(token) == 0 || len(token) > 256 {
		return false
	}
	_, err := hex.DecodeString(token)
	return err == nil
}

func apnsRequest(req *http.Request) bool {
	u := req.URL
	return req.Method == http.MethodPost && u.Scheme == "https" && apnsHost(u.Host) &&
		u.User == nil && u.RawPath == "" && u.RawQuery == "" && !u.ForceQuery && u.Fragment == "" &&
		strings.HasPrefix(u.Path, "/3/device/") && apnsToken(strings.TrimPrefix(u.Path, "/3/device/"))
}

func apnsSigningKey() string {
	if raw := strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_P8")); raw != "" {
		return strings.ReplaceAll(raw, `\n`, "\n")
	}
	path := strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_P8_PATH"))
	if !filepath.IsAbs(path) {
		return ""
	}
	f, err := plat.ReadKey(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || !st.Mode().IsRegular() || !plat.KeyOwner(f, st) {
		return ""
	}
	data, err := io.ReadAll(io.LimitReader(f, 8193))
	if err != nil || len(data) > 8192 {
		return ""
	}
	return strings.TrimSpace(string(data))
}

// Never trust signing material in a delivery frame or stored subscription.
func directAPNS(p *pushRequest) bool {
	if strings.TrimSpace(os.Getenv("OPENCHAMBER_PUSH_RELAY_DISABLED")) != "true" || !apnsToken(p.Target.DeviceToken) {
		return false
	}
	p.Config.KeyID = strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_KEY_ID"))
	p.Config.TeamID = strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_TEAM_ID"))
	p.Config.BundleID = strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_BUNDLE_ID"))
	p.Config.Environment = strings.ToLower(strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_ENVIRONMENT")))
	p.Config.P8 = apnsSigningKey()
	return p.Config.KeyID != "" && p.Config.TeamID != "" && p.Config.P8 != "" &&
		(p.Config.Environment == "" || p.Config.Environment == "sandbox" || p.Config.Environment == "production")
}

func validateAPNS(p pushRequest) int {
	if !apnsToken(p.Target.DeviceToken) {
		return 0
	}
	p.Body = json.RawMessage(`{}`)
	if key := p.Target.PushKey; key != "" {
		raw, err := base64.StdEncoding.Strict().DecodeString(key)
		if err != nil || len(key) != 44 || len(raw) != 32 {
			return 0
		}
		p.Body = json.RawMessage(`{"privateContent":{}}`)
	}
	if !directAPNS(&p) {
		return -1
	}
	req, err := phoneRequest(p)
	if err != nil || !apnsRequest(req) {
		return -1
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, err := pushTLS(ctx, req.URL.Hostname())
	if err != nil {
		return -1
	}
	conn.Close()
	return 1
}
