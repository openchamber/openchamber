package main

import (
	"encoding/hex"
	"os"
	"strings"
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

func apnsSigningKey() string {
	if raw := strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_P8")); raw != "" {
		return strings.ReplaceAll(raw, `\n`, "\n")
	}
	path := strings.TrimSpace(os.Getenv("OPENCHAMBER_APNS_P8_PATH"))
	if path == "" {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}

// The environment goes first. The saved apnsConfig, which came with the frame,
// fills in only when the key, its id or the team is missing.
func directAPNS(p *pushRequest) bool {
	saved := p.Config
	first := func(name, other string) string {
		if value := strings.TrimSpace(os.Getenv(name)); value != "" {
			return value
		}
		return strings.TrimSpace(other)
	}
	p.Config.P8 = apnsSigningKey()
	p.Config.KeyID = first("OPENCHAMBER_APNS_KEY_ID", "")
	p.Config.TeamID = first("OPENCHAMBER_APNS_TEAM_ID", "")
	if p.Config.KeyID != "" && p.Config.TeamID != "" && p.Config.P8 != "" {
		saved.BundleID, saved.Environment = "", ""
	}
	if p.Config.P8 == "" {
		p.Config.P8 = strings.TrimSpace(strings.ReplaceAll(saved.P8, `\n`, "\n"))
	}
	p.Config.KeyID = first("OPENCHAMBER_APNS_KEY_ID", saved.KeyID)
	p.Config.TeamID = first("OPENCHAMBER_APNS_TEAM_ID", saved.TeamID)
	p.Config.BundleID = first("OPENCHAMBER_APNS_BUNDLE_ID", saved.BundleID)
	p.Config.Environment = strings.ToLower(first("OPENCHAMBER_APNS_ENVIRONMENT", saved.Environment))
	return p.Config.KeyID != "" && p.Config.TeamID != "" && p.Config.P8 != ""
}
