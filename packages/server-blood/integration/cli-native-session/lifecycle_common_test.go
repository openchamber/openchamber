package main

import "testing"

func TestLoopbackHostClassificationMatchesWeb(t *testing.T) {
	for _, host := range []string{"localhost", "LOCALHOST", "127.0.0.1", "127.25.1.2", "::1", "[::1]", "::ffff:127.0.0.1", " 127.0.0.1 "} {
		if !isLoopbackHost(host) {
			t.Fatalf("expected loopback for %q", host)
		}
	}
	for _, host := range []string{"", "0.0.0.0", "0", "0x0", "::", "[::]", "192.168.1.10", "10.0.0.5", "::ffff:192.168.1.10", "fe80::1", "openchamber.local", "example.com", "127.0.0.256", "127.0.0"} {
		if isLoopbackHost(host) {
			t.Fatalf("expected exposed for %q", host)
		}
	}
}

func TestHostResolutionOrder(t *testing.T) {
	cases := []struct {
		name, host, hostname, env, want string
		lan                             bool
	}{
		{"default", "", "", "", "127.0.0.1", false},
		{"env", "", "", " 10.0.0.2 ", "10.0.0.2", false},
		{"blank env", "", "", "   ", "127.0.0.1", false},
		{"host beats env", "192.168.1.5", "", "10.0.0.2", "192.168.1.5", false},
		{"lan beats hostname and env", "", "box.local", "10.0.0.2", "0.0.0.0", true},
		{"host beats lan", "127.0.0.1", "", "", "127.0.0.1", true},
		{"hostname beats env", "", "box.local", "10.0.0.2", "box.local", false},
	}
	for _, tc := range cases {
		if got := resolveHostValue(tc.host, tc.hostname, tc.lan, tc.env); got != tc.want {
			t.Fatalf("%s: got %q want %q", tc.name, got, tc.want)
		}
	}
}

func TestMissingHostMessageText(t *testing.T) {
	want := "OpenChamber refuses to bind to 0.0.0.0 without UI authentication. Set --ui-password or OPENCHAMBER_UI_PASSWORD before exposing it over LAN, or set OPENCHAMBER_ALLOW_UNAUTHENTICATED_LAN=true to accept the risk."
	if got := unauthLanError("0.0.0.0"); got != want {
		t.Fatalf("got %q", got)
	}
}

func TestUnsafeBrowserPorts(t *testing.T) {
	for _, port := range []int{1, 22, 6000, 6667, 10080, 3659} {
		if !unsafeBrowserPort(port) {
			t.Fatalf("expected unsafe port %d", port)
		}
	}
	for _, port := range []int{3000, 5173, 8080, 65535} {
		if unsafeBrowserPort(port) {
			t.Fatalf("unexpected unsafe port %d", port)
		}
	}
}

func TestClosestCommandSuggestions(t *testing.T) {
	if got := closestCommand("frobnicate"); got != "" {
		t.Fatalf("unexpected suggestion %q", got)
	}
	if got := closestCommand("sttus"); got != "status" {
		t.Fatalf("got %q", got)
	}
}

func TestApiHostForUrls(t *testing.T) {
	cases := map[string]string{"": "127.0.0.1", "0.0.0.0": "127.0.0.1", "::": "[::1]", "[::]": "[::1]", "localhost": "localhost", "192.168.1.5": "192.168.1.5", "::1": "[::1]", "[::1]": "[::1]"}
	for host, want := range cases {
		if got := apiHost(host); got != want {
			t.Fatalf("apiHost(%q)=%q want %q", host, got, want)
		}
	}
}
