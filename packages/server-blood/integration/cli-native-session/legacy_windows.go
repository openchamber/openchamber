package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/sys/windows"
)

// Records written by the old packages/web server and CLI. An upgrade can find
// one still running or leave dead files behind.
type legacyRecord struct {
	Port          int               `json:"port"`
	PID           int               `json:"-"`
	Host          string            `json:"host"`
	LaunchMode    string            `json:"launchMode"`
	UiPassword    string            `json:"uiPassword"`
	HasUiPassword bool              `json:"hasUiPassword"`
	ApiOnly       bool              `json:"apiOnly"`
	StartedAt     int64             `json:"startedAt"`
	LaunchEnv     map[string]string `json:"launchEnv"`
	pidPath       string
	jsonPath      string
}

func legacyDialHost(host string) string {
	value := strings.TrimSpace(host)
	if value == "" || value == "0.0.0.0" || value == "::" || value == "[::]" {
		return "127.0.0.1"
	}
	if strings.HasPrefix(value, "[") && strings.HasSuffix(value, "]") {
		return value[1 : len(value)-1]
	}
	return value
}

func processAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	h, err := windows.OpenProcess(query, false, uint32(pid))
	if err != nil {
		return false
	}
	defer windows.CloseHandle(h)
	status, err := windows.WaitForSingleObject(h, 0)
	return err == nil && status == uint32(windows.WAIT_TIMEOUT)
}

func processCreatedMillis(pid int) (int64, bool) {
	h, err := windows.OpenProcess(query, false, uint32(pid))
	if err != nil {
		return 0, false
	}
	defer windows.CloseHandle(h)
	var created, exit, kernel, user windows.Filetime
	if windows.GetProcessTimes(h, &created, &exit, &kernel, &user) != nil {
		return 0, false
	}
	return (created.Nanoseconds() - 116444736000000000) / 1000000, true
}

type systemInfo struct {
	Runtime string `json:"runtime"`
	PID     int    `json:"pid"`
}

func probeSystemInfo(host string, port int) systemInfo {
	client := &http.Client{Timeout: 800 * time.Millisecond}
	url := "http://" + net.JoinHostPort(legacyDialHost(host), strconv.Itoa(port)) + "/api/system/info"
	resp, err := client.Get(url)
	if err != nil {
		return systemInfo{}
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return systemInfo{}
	}
	var info systemInfo
	if json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&info) != nil {
		return systemInfo{}
	}
	return info
}

func removeLegacyFiles(rec legacyRecord) {
	if rec.pidPath != "" {
		os.Remove(rec.pidPath)
	}
	if rec.jsonPath != "" {
		os.Remove(rec.jsonPath)
	}
}

func loadLegacy(i installation, native map[int]bool) []liveLocator {
	dir := filepath.Join(i.profile, "run")
	files, err := os.ReadDir(dir)
	if err != nil {
		return nil
	}
	var out []liveLocator
	for _, file := range files {
		name := file.Name()
		if !strings.HasPrefix(name, "openchamber-") || !strings.HasSuffix(name, ".pid") {
			continue
		}
		rawPort := strings.TrimSuffix(strings.TrimPrefix(name, "openchamber-"), ".pid")
		port, err := strconv.Atoi(rawPort)
		if err != nil || port <= 0 || port > 65535 {
			continue
		}
		pidPath := filepath.Join(dir, name)
		jsonPath := filepath.Join(dir, fmt.Sprintf("openchamber-%d.json", port))
		if native[port] {
			removeLegacyFiles(legacyRecord{pidPath: pidPath, jsonPath: jsonPath})
			continue
		}
		rawPID, err := os.ReadFile(pidPath)
		if err != nil {
			continue
		}
		pid, err := strconv.Atoi(strings.TrimSpace(string(rawPID)))
		if err != nil || pid <= 0 {
			removeLegacyFiles(legacyRecord{pidPath: pidPath, jsonPath: jsonPath})
			continue
		}
		var rec legacyRecord
		if raw, err := os.ReadFile(jsonPath); err == nil {
			json.Unmarshal(raw, &rec)
		}
		alive := processAlive(pid)
		if alive && rec.StartedAt > 0 {
			if created, ok := processCreatedMillis(pid); ok && created > rec.StartedAt+5000 {
				alive = false
			}
		}
		if !alive {
			removeLegacyFiles(legacyRecord{pidPath: pidPath, jsonPath: jsonPath})
			continue
		}
		rec.pidPath, rec.jsonPath = pidPath, jsonPath
		rec.Port = port
		if rec.Host == "" {
			rec.Host = "127.0.0.1"
		}
		info := probeSystemInfo(rec.Host, port)
		if info.Runtime == "" {
			// The process is alive but its endpoint is inconclusive: keep the
			// old record for the next run instead of deleting it.
			continue
		}
		if info.Runtime == "desktop" {
			removeLegacyFiles(rec)
			continue
		}
		if info.PID > 0 && info.PID != pid {
			removeLegacyFiles(rec)
			continue
		}
		livePID := pid
		if info.PID > 0 {
			livePID = info.PID
		}
		rec.PID = livePID
		mode := rec.LaunchMode
		if mode != "foreground" {
			mode = "daemon"
		}
		created := rec.StartedAt
		if created == 0 {
			if st, err := os.Stat(pidPath); err == nil {
				created = st.ModTime().UnixMilli()
			}
		}
		entry := liveLocator{
			locator: locator{
				Port: port, PID: livePID, Host: rec.Host, LaunchMode: mode,
				Protected: rec.HasUiPassword || strings.TrimSpace(rec.UiPassword) != "",
				Identity:  fmt.Sprintf("legacy:%d:%d", port, livePID),
				Created:   created,
			},
			legacy: &rec,
		}
		out = append(out, entry)
	}
	return out
}

func stopLegacy(rec legacyRecord) error {
	if rec.PID > 0 && processAlive(rec.PID) {
		client := &http.Client{Timeout: time.Second}
		url := "http://" + net.JoinHostPort(legacyDialHost(rec.Host), strconv.Itoa(rec.Port)) + "/api/system/shutdown"
		if req, err := http.NewRequest(http.MethodPost, url, nil); err == nil {
			if resp, err := client.Do(req); err == nil {
				io.Copy(io.Discard, resp.Body)
				resp.Body.Close()
				deadline := time.Now().Add(30 * time.Second)
				for time.Now().Before(deadline) && processAlive(rec.PID) {
					time.Sleep(100 * time.Millisecond)
				}
			}
		}
		if processAlive(rec.PID) {
			name := "taskkill.exe"
			if root := os.Getenv("SystemRoot"); root != "" {
				name = filepath.Join(root, "System32", "taskkill.exe")
			}
			taskkill := exec.Command(name, "/pid", strconv.Itoa(rec.PID), "/t", "/f")
			taskkill.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW, HideWindow: true}
			taskkill.Run()
			deadline := time.Now().Add(5 * time.Second)
			for time.Now().Before(deadline) && processAlive(rec.PID) {
				time.Sleep(100 * time.Millisecond)
			}
		}
		if processAlive(rec.PID) {
			if h, err := windows.OpenProcess(windows.PROCESS_TERMINATE|windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(rec.PID)); err == nil {
				windows.TerminateProcess(h, 1)
				windows.WaitForSingleObject(h, 5000)
				windows.CloseHandle(h)
			}
		}
		if processAlive(rec.PID) {
			return errors.New("Timed out stopping pid " + strconv.Itoa(rec.PID))
		}
	}
	removeLegacyFiles(rec)
	return nil
}

func (o *options) launchFromLegacy(i installation, rec legacyRecord) (launch, error) {
	dir, err := startDirectory(i.profile)
	if err != nil {
		return launch{}, err
	}
	host := rec.Host
	if host == "" {
		host = "127.0.0.1"
	}
	s := launch{Profile: i.profile, Directory: dir, Port: rec.Port, Host: host,
		ApiOnly: rec.ApiOnly || o.apiOnly || headlessEnv(), Settings: map[string]string{}}
	capture := func(value func(string) (string, bool)) {
		for _, key := range localSettings {
			if v, ok := value(key); ok {
				switch key {
				case "OPENCHAMBER_ACCOUNT_RELAY_URL":
					v = savedRelay(v)
				case "OPENCODE_HOST":
					v = savedOpenCodeHost(v)
					if v == "" {
						continue
					}
				}
				s.Settings[key] = v
			}
		}
	}
	if rec.LaunchEnv != nil {
		capture(func(key string) (string, bool) { v, ok := rec.LaunchEnv[key]; return v, ok })
	} else {
		capture(os.LookupEnv)
	}
	if rec.LaunchEnv != nil {
		if file, ok := rec.LaunchEnv["OPENCHAMBER_UI_PASSWORD_FILE"]; ok && strings.TrimSpace(file) != "" {
			if abs, err := filepath.Abs(file); err == nil {
				s.File = abs
			}
		}
	}
	if rec.UiPassword != "" {
		s.Password = rec.UiPassword
	}
	return s, nil
}
