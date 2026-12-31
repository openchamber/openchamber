package main

import (
	"bytes"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

// A restart must retain the browser grant and the reserved event, but must
// not grant the new owner token access to the old owner's subscriptions.
func TestPushRestart(t *testing.T) {
	if _, err := os.Stat("/native/server"); os.IsNotExist(err) {
		t.Skip("set OC_TEST_SERVER to the dev.sh server")
	}
	if !pushNetwork(t) {
		return
	}
	f := pushSetup(t)
	const root = "/tmp/opencode/oc-managed-push"
	const profile = "/tmp/opencode/oc-profile-push"
	const dist = "/tmp/opencode/oc-dist-push"
	for _, dir := range []string{root, profile, dist} {
		pushCheck(t, os.MkdirAll(dir, 0700))
	}
	pushCheck(t, os.WriteFile(dist+"/index.html", []byte("<html></html>"), 0600))
	events := make(chan int)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/api/event":
			w.Header().Set("Content-Type", "text/event-stream")
			w.(http.Flusher).Flush()
			for {
				select {
				case <-r.Context().Done():
					return
				case n := <-events:
					fmt.Fprintf(w, `data: {"directory":%q,"payload":{"id":"evt_%d","type":"session.execution.succeeded","created":%d,"data":{"sessionID":"ses_%d"},"durable":{"aggregateID":"ses_%d","seq":1}}}`+"\n\n", root, n, time.Now().UnixMilli(), n, n)
					w.(http.Flusher).Flush()
				}
			}
		case "/api/session/ses_1", "/api/session/ses_2", "/api/session/ses_3", "/api/session/ses_4":
			fmt.Fprintf(w, `{"data":{"id":%q,"title":"Private test","location":{"directory":%q},"time":{"created":1,"updated":1}}}`, strings.TrimPrefix(r.URL.Path, "/api/session/"), root)
		default:
			io.WriteString(w, `{"data":[]}`)
		}
	}))
	t.Cleanup(upstream.Close)
	emit := func(n int) {
		select {
		case events <- n:
		case <-time.After(4 * time.Second):
			t.Fatal("no upstream event listener")
		}
	}
	const base = nativeBase
	password := strings.Repeat("p", 40)
	first, second := strings.Repeat("a", 40), strings.Repeat("b", 40)
	client := http.Client{Timeout: 3 * time.Second}
	start := func(token, enterprise string) func() {
		return startNative(t, root, profile, token, "OPENCHAMBER_LOCAL_DIST="+dist,
			"OPENCHAMBER_LOCAL_UI_PASSWORD="+password, "OPENCHAMBER_ENTERPRISE_MODE="+enterprise,
			"OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE=1", "OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION=Basic Zml4dHVyZQ==",
			"OPENCHAMBER_LOCAL_OPENCODE_PORT="+strings.TrimPrefix(upstream.URL, "http://127.0.0.1:"))
	}
	var cookie string
	request := func(method, path, auth, body string, want int) string {
		t.Helper()
		req, err := http.NewRequest(method, base+path, strings.NewReader(body))
		pushCheck(t, err)
		if auth == "browser" {
			req.Header.Set("Origin", base)
			req.Header.Set("Sec-Fetch-Site", "same-origin")
			if cookie != "" {
				req.Header.Set("Cookie", cookie)
			}
		} else if auth != "" {
			req.Header.Set("Authorization", "Bearer "+auth)
		}
		if body != "" {
			req.Header.Set("Content-Type", "application/json")
		}
		res, err := client.Do(req)
		pushCheck(t, err)
		defer res.Body.Close()
		raw, err := io.ReadAll(res.Body)
		pushCheck(t, err)
		if res.StatusCode != want {
			t.Fatalf("%s %s: got %d want %d", method, path, res.StatusCode, want)
		}
		if path == "/auth/session" {
			cookie, _, _ = strings.Cut(res.Header.Get("Set-Cookie"), ";")
		}
		return string(raw)
	}
	const web = "/api/push/subscribe"
	const phone = "/api/push/apns-token"
	const keys = "/api/push/vapid-public-key"
	const visibility = "/api/push/visibility"
	const file = profile + "/push.blood.json"
	sub := fmt.Sprintf(`{"endpoint":%q,"keys":{"auth":%q,"p256dh":%q}}`, f.web.Target.Endpoint, f.web.Target.Auth, f.web.Target.P256dh)
	owner := strings.Replace(sub, "/alert", "/owner", 1)
	stop := start(first, "0")
	request("POST", web, "", sub, 401)
	request("POST", phone, first, `{"token":"aa"}`, 403)
	request("POST", "/auth/session", "browser", `{"password":"`+password+`"}`, 200)
	vapid := request("GET", keys, "browser", "", 200)
	var public struct{ PublicKey string }
	pushCheck(t, json.Unmarshal([]byte(vapid), &public))
	f.web.Config.PublicKey = public.PublicKey
	pushCheck(t, os.Rename(file, file+".saved"))
	pushCheck(t, os.Symlink(file+".saved", file))
	request("GET", keys, "browser", "", 503)
	pushCheck(t, os.Rename(file+".saved", file))
	if request("GET", keys, "browser", "", 200) != vapid {
		t.Fatal("profile recovery changed VAPID key")
	}
	request("POST", web, "browser", sub, 503)
	stored := func() []byte {
		data, err := os.ReadFile(file)
		pushCheck(t, err)
		return data
	}
	if bytes.Contains(stored(), []byte(f.web.Target.Endpoint)) {
		t.Fatal("offline registration persisted")
	}
	f.listen(t, "93.184.216.34", true)
	request("POST", web, "browser", sub, 200)
	request("POST", web, "browser", sub, 200)
	request("POST", web, first, owner, 200)
	request("POST", web, "browser", strings.Replace(sub, "/alert", "/gone", 1), 200)
	request("POST", phone, "browser", `{"token":"bb"}`, 200)
	sealKey := make([]byte, 32)
	rand.Read(sealKey)
	request("POST", phone, "browser", fmt.Sprintf(`{"token":"cc","pushKey":%q}`, base64.StdEncoding.EncodeToString(sealKey)), 200)
	emit(1)
	expected := map[string]bool{"/fcm/send/alert": true, "/fcm/send/owner": true, "/fcm/send/gone": true, "/3/device/cc": true, "/3/device/bb": true}
	for len(expected) > 0 {
		d := f.next(t)
		if !expected[d.path] {
			t.Fatalf("unexpected or repeated delivery: %s", d.path)
		}
		delete(expected, d.path)
		if strings.HasPrefix(d.path, "/fcm/") && !bytes.Contains(f.openWeb(t, d), []byte("Private test")) {
			t.Fatal("missing session title")
		}
		if d.path == "/3/device/cc" && (bytes.Contains(d.body, []byte("Private")) || !bytes.Contains(d.openPhone(t, sealKey), []byte("Private test"))) {
			t.Fatal("APNs session title must be encrypted")
		}
	}
	// Reading the key takes the same profile lock as the receipt writer.
	request("GET", keys, "browser", "", 200)
	data := stored()
	if bytes.Contains(data, []byte("/fcm/send/gone")) {
		t.Fatal("Web Push 410 retained a stale subscription")
	}
	_, session, ok := strings.Cut(cookie, "=")
	if !ok || bytes.Contains(data, []byte(`"bb"`)) || !bytes.Contains(data, []byte(`"cc"`)) || bytes.Contains(data, []byte(first)) || bytes.Contains(data, []byte(session)) {
		t.Fatal("receipt cleanup or credential persisted")
	}
	request("POST", visibility, "browser", `{"platform":"ios","clientId":"phone","visible":true}`, 200)
	emit(4)
	if f.next(t).path != "/3/device/cc" {
		t.Fatal("visible iOS client should suppress desktop Web Push")
	}
	request("POST", visibility, "browser", `{"platform":"ios","clientId":"phone","visible":false}`, 200)
	request("GET", keys, "browser", "", 200)
	if len(f.received) != 0 {
		t.Fatal("unexpected second delivery while visible")
	}
	stop()
	start(second, "1")
	if request("GET", keys, "browser", "", 200) != vapid {
		t.Fatal("VAPID rotation")
	}
	request("POST", web, first, owner, 401)
	request("DELETE", web, second, owner, 200)
	if !bytes.Contains(stored(), []byte("/fcm/send/owner")) {
		t.Fatal("rotated owner deleted another subscription")
	}
	emit(1)
	emit(2)
	d := f.next(t)
	plain := f.openWeb(t, d)
	if d.path != "/fcm/send/alert" || !bytes.Contains(plain, []byte(`"sessionId":"ses_2"`)) || bytes.Contains(plain, []byte("Private")) || bytes.Contains(plain, []byte("sessionName")) {
		t.Fatal("replayed event or unredacted delivery")
	}
	phoneAlert := f.next(t)
	if phoneAlert.path != "/3/device/cc" || bytes.Contains(phoneAlert.body, []byte("Private")) {
		t.Fatal("transient failure lost device")
	}
	var redacted struct{ Title, Body string }
	pushCheck(t, json.Unmarshal(phoneAlert.openPhone(t, sealKey), &redacted))
	if redacted.Title != "Agent response is ready" || redacted.Body != "" {
		t.Fatal("enterprise APNs content not redacted before encryption")
	}
	request("DELETE", web, "browser", sub, 200)
	if bytes.Contains(stored(), []byte(f.web.Target.Endpoint)) {
		t.Fatal("unsubscribe did not persist")
	}
	request("POST", phone, "browser", `{"token":"aa"}`, 200)
	request("DELETE", phone, "browser", `{"token":"aa"}`, 200)
	if bytes.Contains(stored(), []byte(`"aa"`)) {
		t.Fatal("device removal did not persist")
	}
	request("POST", "/auth/logout", "browser", `{}`, 200)
	request("POST", phone, "browser", `{"token":"aa"}`, 401)
	request("POST", web, second, sub, 200)
	emit(3)
	if f.next(t).path != "/fcm/send/alert" {
		t.Fatal("wrong owner")
	}
	request("DELETE", web, second, sub, 200)
	if len(f.received) != 0 {
		t.Fatal("logged-out devices still receive alerts")
	}
}
