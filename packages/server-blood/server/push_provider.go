// Web Push service endpoints are capabilities. Recheck the origin and resolved
// address on every send, including requests loaded from a previous process.
package main

import "C"

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

func pushProvider(u *url.URL) bool {
	if u == nil || u.Scheme != "https" || u.Opaque != "" || u.User != nil || u.Fragment != "" ||
		u.Host != u.Hostname() && u.Host != u.Hostname()+":443" || u.RawQuery != "" || u.ForceQuery || u.RawPath != "" {
		return false
	}
	var token string
	switch u.Hostname() {
	case "fcm.googleapis.com":
		token = strings.TrimPrefix(u.Path, "/fcm/send/")
	case "updates.push.services.mozilla.com":
		token = strings.TrimPrefix(u.Path, "/wpush/v2/")
	case "web.push.apple.com":
		token = strings.TrimPrefix(u.Path, "/")
	default:
		return false
	}
	if token == u.Path || token == "" || len(token) > 4096 {
		return false
	}
	for _, ch := range token {
		if !(ch >= 'a' && ch <= 'z' || ch >= 'A' && ch <= 'Z' || ch >= '0' && ch <= '9' || strings.ContainsRune("-_:=", ch)) {
			return false
		}
	}
	return true
}

func pushPublic(addr netip.Addr) bool {
	ip := addr.Unmap()
	if ip.Zone() != "" || !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
		return false
	}
	if ip.Is6() && !netip.MustParsePrefix("2000::/3").Contains(ip) {
		return false
	}
	for _, block := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "240.0.0.0/4", "2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"} {
		if netip.MustParsePrefix(block).Contains(ip) {
			return false
		}
	}
	return true
}

func pushTLS(ctx context.Context, host string) (net.Conn, error) {
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return nil, badPush
	}
	for _, ip := range ips {
		if !pushPublic(ip) {
			return nil, badPush
		}
	}
	config := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if apnsHost(host) {
		config.NextProtos = []string{"h2"}
	}
	dialer := tls.Dialer{Config: config}
	for _, ip := range ips {
		conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), "443"))
		if err == nil {
			if apnsHost(host) && conn.(*tls.Conn).ConnectionState().NegotiatedProtocol != "h2" {
				conn.Close()
				return nil, badPush
			}
			return conn, nil
		}
	}
	return nil, badPush
}

func pushClient(req *http.Request) (*http.Client, error) {
	if !pushProvider(req.URL) && !apnsRequest(req) {
		return nil, badPush
	}
	return pushHTTPS(req.URL.Hostname()), nil
}

func pushHTTPS(host string) *http.Client {
	transport := &http.Transport{
		ForceAttemptHTTP2: apnsHost(host),
		DisableKeepAlives: true, MaxResponseHeaderBytes: 32768,
		DialTLSContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			if addr != net.JoinHostPort(host, "443") {
				return nil, badPush
			}
			return pushTLS(ctx, host)
		},
	}
	return &http.Client{Transport: transport, Timeout: 5 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

// Check subscription material and provider reachability before committing a
// new subscription. The probe sends no HTTP request or device credentials.
//
//export ocpush_validate
func ocpush_validate(frame *C.char) C.int {
	var p pushRequest
	if json.Unmarshal([]byte(C.GoString(frame)), &p) != nil {
		return 0
	}
	return C.int(validateSubscription(p))
}

func validateSubscription(p pushRequest) int {
	if p.Phone && p.Relay {
		if p.Target.Platform == "android" {
			if len(p.Target.DeviceToken) == 0 || len(p.Target.DeviceToken) > 4096 ||
				strings.Trim(p.Target.DeviceToken, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_:=") != "" {
				return 0
			}
		} else if !apnsToken(p.Target.DeviceToken) {
			return 0
		}
		if s := p.Target.PushKey; s != "" {
			raw, err := base64.StdEncoding.Strict().DecodeString(s)
			if err != nil || len(s) != 44 || len(raw) != 32 {
				return 0
			}
		}
		return 1
	}
	if p.Phone {
		return validateAPNS(p)
	}
	u, err := url.Parse(p.Target.Endpoint)
	if err != nil || !pushProvider(u) || strings.ContainsAny(p.Target.Endpoint, "#%") {
		return 0
	}
	p.Body = json.RawMessage(`{}`)
	if _, err = webRequest(p); err != nil {
		return 0
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, err := pushTLS(ctx, u.Hostname())
	if err != nil {
		return -1
	}
	conn.Close()
	return 1
}
