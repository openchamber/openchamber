package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode"
	"unicode/utf8"
)

func readPasswordFile(path string) (string, error) {
	// Match prepare_password without forwarding the file contents through exec.
	unreadable := errors.New("OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.")
	file, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NONBLOCK, 0)
	if err != nil {
		return "", unreadable
	}
	defer file.Close()
	const limit = 65536
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return "", unreadable
	}
	raw, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || int64(len(raw)) != info.Size() || !utf8.Valid(raw) || bytes.IndexByte(raw, 0) >= 0 {
		return "", unreadable
	}
	password := strings.TrimFunc(string(raw), func(r rune) bool { return unicode.IsSpace(r) || r == '\ufeff' })
	if password == "" {
		return "", errors.New("OPENCHAMBER_UI_PASSWORD_FILE contains a blank password.")
	}
	return password, nil
}

func environmentPassword() string {
	if password := os.Getenv("OPENCHAMBER_UI_PASSWORD"); strings.TrimSpace(password) != "" {
		return password
	}
	if password := os.Getenv("OPENCHAMBER_LOCAL_UI_PASSWORD"); strings.TrimSpace(password) != "" {
		return password
	}
	return ""
}

func (c *command) resolveTarget() owner {
	if c.port == 0 {
		return c.managedTarget()
	}
	live, err := owners(context.Background(), c.port)
	if err != nil || len(live) != 1 || live[0].Port != c.port {
		c.fail(1, "Cannot verify the local daemon for this port.")
	}
	return live[0]
}

// Connect to the running server as its owner. A password the launch saved
// wins over OPENCHAMBER_UI_PASSWORD, as the old command read its run file.
func (c *command) connectAuto() {
	target := c.resolveTarget()
	password := ""
	if target.Protected {
		if saved, protected, found := discoveredPassword(target.Port); found && protected && saved != "" {
			password = saved
		} else {
			password = environmentPassword()
		}
	}
	token := ""
	if password == "" {
		token = os.Getenv("OPENCHAMBER_LOCAL_TOKEN")
		if token != "" && (len(token) < 32 || strings.ContainsAny(token, "\r\n")) {
			c.fail(1, "Local authorization required.")
		}
	}
	c.port, c.client, c.password, c.token = target.Port, target.client(), password, token
}

func (c *command) connectSchedule() {
	c.connectAuto()
}

func (c *command) connectProjects(explicit string) {
	if _, configured := os.LookupEnv("OPENCHAMBER_UI_PASSWORD_FILE"); configured {
		password, err := readPasswordFile(os.Getenv("OPENCHAMBER_UI_PASSWORD_FILE"))
		if err != nil {
			c.fail(1, err.Error())
		}
		c.connectOwner(password)
		return
	}
	if explicit != "" {
		c.connectOwner(explicit)
		return
	}
	c.connectAuto()
}

// Unlike an explicit bearer target, the password must never go to an
// unregistered listener. Pin the same daemon for login, control and logout.
func (c *command) connectOwner(password string) {
	if password == "" || !utf8.ValidString(password) || strings.ContainsRune(password, 0) {
		c.fail(1, "Invalid local UI password.")
	}
	var target owner
	if c.port == 0 {
		target = c.managedTarget()
	} else {
		live, err := owners(context.Background(), c.port)
		if err != nil || len(live) != 1 || live[0].Port != c.port {
			c.fail(1, "Cannot verify the local daemon for this port.")
		}
		target = live[0]
	}
	if !target.Protected {
		c.fail(1, "Start the local daemon with a UI password.")
	}
	c.port, c.client, c.password, c.token = target.Port, target.client(), password, ""
}

func ownerHeaders(req *http.Request, session *http.Cookie) {
	req.Header.Set("Origin", "http://"+req.URL.Host)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	req.Header.Set("Content-Type", "application/json")
	if session != nil {
		req.AddCookie(session)
	}
}

func (c *command) auth(path string, body []byte, session *http.Cookie) *http.Response {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	url := fmt.Sprintf("http://127.0.0.1:%d/auth/%s", c.port, path)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return nil
	}
	ownerHeaders(req, session)
	resp, err := c.client.Do(req)
	if err != nil {
		return nil
	}
	resp.Body.Close()
	return resp
}

func (c *command) signIn() *http.Cookie {
	body, _ := json.Marshal(object{"password": c.password})
	resp := c.auth("session", body, nil)
	if resp != nil && resp.StatusCode == http.StatusOK {
		cookies := resp.Cookies()
		if len(cookies) == 1 && cookies[0].Name == "oc_ui_session_"+strconv.Itoa(c.port) && cookies[0].Value != "" {
			return cookies[0]
		}
	}
	c.fail(1, "Local owner sign-in failed.")
	return nil
}

func (c *command) signOut(session *http.Cookie) {
	resp := c.auth("logout", nil, session)
	if resp == nil || resp.StatusCode != http.StatusOK {
		if c.action == "list" {
			c.fail(1, "Could not close the local owner session.")
		}
		c.fail(1, "Could not close the local owner session. Check the scheduled tasks before retrying.")
	}
}
