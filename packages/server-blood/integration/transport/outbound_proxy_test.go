package main

import (
	"context"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestAccountClientUsesResolvedProxy(t *testing.T) {
	var seen atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen.Add(1)
		if r.URL.Host != "account.test" || r.URL.Path != "/v1/account" || r.Header.Get("Authorization") != "Bearer token" {
			t.Errorf("unexpected proxied account request: %s %s", r.URL.String(), r.Header.Get("Authorization"))
			w.WriteHeader(400)
			return
		}
		w.Write([]byte(`{"ok":true}`))
	}))
	defer proxy.Close()
	setLoginProxy(proxy.URL)
	defer setLoginProxy("")
	status, raw, err := loginHTTP(context.Background(), "http://account.test", "token", "GET", "/v1/account", nil)
	if err != nil || status != 200 || string(raw) != `{"ok":true}` || seen.Load() != 1 {
		t.Fatalf("proxied account request: status=%d raw=%q err=%v seen=%d", status, raw, err, seen.Load())
	}
	setLoginProxy("socks4://unsupported")
	if _, _, err := loginHTTP(context.Background(), "http://account.test", "token", "GET", "/v1/account", nil); err == nil {
		t.Fatal("an invalid account proxy fell back to a direct connection")
	}
	// Redirects are answers and never followed by the account client.
	setLoginProxy(proxy.URL)
	loginExchange(loginWire{Op: "public", Proxy: proxy.URL})
	if currentLoginProxy() != proxy.URL {
		t.Fatal("login wire proxy was not captured")
	}
}

func quotaConnectProxy(t *testing.T, dial string) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect {
			t.Errorf("quota proxy received %s", r.Method)
			w.WriteHeader(405)
			return
		}
		upstream, err := net.Dial("tcp", dial)
		if err != nil {
			w.WriteHeader(502)
			return
		}
		hijacker, ok := w.(http.Hijacker)
		if !ok {
			upstream.Close()
			w.WriteHeader(500)
			return
		}
		client, _, err := hijacker.Hijack()
		if err != nil {
			upstream.Close()
			return
		}
		fmt.Fprint(client, "HTTP/1.1 200 Connection Established\r\n\r\n")
		go func() { io.Copy(upstream, client); upstream.Close() }()
		go func() { io.Copy(client, upstream); client.Close() }()
	}))
}

func TestQuotaFetchUsesProxyAndLimits(t *testing.T) {
	var other atomic.Int32
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret-token" {
			t.Error("missing authorization header through the proxy")
		}
		switch r.URL.Path {
		case "/usage":
			w.Header().Set("Retry-After", "7")
			w.Write([]byte("usage-body"))
		case "/redirect":
			http.Redirect(w, r, "/other", http.StatusFound)
		case "/other":
			other.Add(1)
			w.Write([]byte("other"))
		case "/large":
			w.Write([]byte(strings.Repeat("x", (1<<20)+1)))
		case "/slow":
			time.Sleep(2 * time.Second)
			w.Write([]byte("late"))
		default:
			w.WriteHeader(404)
		}
	}))
	defer target.Close()
	ca := t.TempDir() + "/ca.pem"
	if err := os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: target.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("SSL_CERT_FILE", ca)
	proxy := quotaConnectProxy(t, target.Listener.Addr().String())
	defer proxy.Close()
	headers := [][2]string{{"Authorization", "Bearer secret-token"}}
	ask := func(path string, timeout uint64) quotaReply {
		return quotaFetch(quotaRequest{URL: target.URL + path, Method: http.MethodGet, Headers: headers, TimeoutMS: timeout, Proxy: proxy.URL})
	}
	answer := ask("/usage", 2000)
	if answer.Failed || answer.Timeout || answer.Status != 200 || string(answer.Body) != "usage-body" || answer.RetryAfter != "7" {
		t.Fatalf("proxied quota response: %+v", answer)
	}
	raw, _ := json.Marshal(answer)
	if strings.Contains(string(raw), "secret-token") || strings.Contains(string(raw), target.URL) {
		t.Fatalf("quota reply leaked request data: %s", raw)
	}
	if redirect := ask("/redirect", 2000); redirect.Failed || redirect.Timeout || redirect.Status != 302 || other.Load() != 0 {
		t.Fatalf("quota redirect was followed: %+v other=%d", redirect, other.Load())
	}
	if large := ask("/large", 2000); !large.Failed || large.Timeout {
		t.Fatalf("quota accepted more than 1 MiB: %+v", large)
	}
	if slow := ask("/slow", 50); !slow.Timeout || slow.Failed {
		t.Fatalf("quota timeout: %+v", slow)
	}
	if _, ok := outboundProxyURL("socks4://unsupported"); ok {
		t.Fatal("unsupported proxy accepted")
	}
	// The TLS host name is verified even through the proxy.
	mismatch := quotaFetch(quotaRequest{URL: "https://wrong.test/usage", Method: http.MethodGet, Headers: headers, TimeoutMS: 2000, Proxy: proxy.URL})
	if !mismatch.Failed || mismatch.Timeout {
		t.Fatalf("TLS host mismatch accepted: %+v", mismatch)
	}
}
