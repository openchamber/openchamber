package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// What the packages/web command wrote into run/openchamber-PORT.json. A person who goes back
// to it still sees, stops and restarts a server this command started, with the same password.
type webRecord struct {
	Port          int               `json:"port"`
	Host          string            `json:"host,omitempty"`
	LaunchMode    string            `json:"launchMode"`
	UiPassword    string            `json:"uiPassword,omitempty"`
	HasUiPassword bool              `json:"hasUiPassword"`
	ApiOnly       bool              `json:"apiOnly"`
	StartedAt     int64             `json:"startedAt"`
	LaunchEnv     map[string]string `json:"launchEnv"`
}

func webRecordText(l locator, s launch, dataDir string, now int64) ([]byte, error) {
	rec := webRecord{Port: l.Port, Host: l.Host, LaunchMode: l.LaunchMode, UiPassword: s.Password,
		HasUiPassword: l.Protected, ApiOnly: s.ApiOnly, StartedAt: now, LaunchEnv: map[string]string{}}
	for key, value := range s.Settings {
		rec.LaunchEnv[key] = value
	}
	// The old restart drops every launch setting the record does not name.
	if strings.TrimSpace(dataDir) != "" {
		rec.LaunchEnv["OPENCHAMBER_DATA_DIR"] = dataDir
	}
	if s.File != "" {
		rec.UiPassword = ""
		rec.LaunchEnv["OPENCHAMBER_UI_PASSWORD_FILE"] = s.File
	}
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	err := enc.Encode(rec)
	return bytes.TrimSuffix(out.Bytes(), []byte("\n")), err
}

func (i installation) webPaths(port int) (pid, record string) {
	base := filepath.Join(i.profile, "run", fmt.Sprintf("openchamber-%d", port))
	return base + ".pid", base + ".json"
}

// The record names the launcher: it lives as long as its server, also when it starts the server
// again after a crash, and ending it ends the server.
func (i installation) writeWebRecord(l locator, s launch) {
	pid, record := i.webPaths(l.Port)
	err := os.MkdirAll(filepath.Dir(pid), 0700)
	if err == nil {
		err = os.WriteFile(pid, []byte(strconv.Itoa(l.Parent)), 0600)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "Warning: Could not write PID file: %v\n", err)
	}
	raw, err := webRecordText(l, s, os.Getenv("OPENCHAMBER_DATA_DIR"), time.Now().UnixMilli())
	if err == nil {
		err = os.WriteFile(record, raw, 0600)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "Warning: Could not write instance file: %v\n", err)
	}
}

// Leaves the record alone once another server has taken the port.
func (i installation) removeWebRecord(l locator) {
	pid, record := i.webPaths(l.Port)
	if raw, err := os.ReadFile(pid); err != nil || strings.TrimSpace(string(raw)) != strconv.Itoa(l.Parent) {
		return
	}
	os.Remove(pid)
	os.Remove(record)
}
