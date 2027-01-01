// Any browser vendor may run a Web Push service, so the endpoint can name any
// host. Check the resolved address on every send: a subscription must not make
// this server post into its own network.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"time"
)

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

func pushTLS(ctx context.Context, host, port string) (net.Conn, error) {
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
		conn, err := dialer.DialContext(ctx, "tcp", net.JoinHostPort(ip.String(), port))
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

// Browser services may take their time, the phones answer within seconds.
func pushClient(h2, follow bool) *http.Client {
	client := &http.Client{Timeout: 15 * time.Second, Transport: &http.Transport{
		ForceAttemptHTTP2: h2, DisableKeepAlives: true, MaxResponseHeaderBytes: 32768,
		DialTLSContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			return pushTLS(ctx, host, port)
		},
	}}
	client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		req.Header.Del("Referer")
		if len(via) >= 20 {
			return errors.New("too many redirects")
		}
		return nil
	}
	if !follow {
		client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	}
	return client
}
