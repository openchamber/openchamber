package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// The proxy the owner saved carries a phone push. The relay's name is left for the proxy to resolve.
func TestPushRelayThroughSavedProxy(t *testing.T) {
	var target, body string
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, _ := io.ReadAll(r.Body)
		target, body = r.URL.String(), string(data)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer proxy.Close()
	t.Setenv("OPENCHAMBER_PUSH_RELAY_URL", "http://relay.invalid/send")
	out := pushOne(pushRequest{Path: "/v1/push/send", Proxy: proxy.URL, Body: []byte(`{"a":1}`)})
	if target != "http://relay.invalid/send" || body != `{"a":1}` {
		t.Fatalf("the proxy saw %q with %q", target, body)
	}
	if string(out.Reply) != `{"ok":true}` {
		t.Fatalf("the answer is lost: %q", out.Reply)
	}
}
