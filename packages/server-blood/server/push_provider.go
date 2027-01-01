// Any browser vendor may run a Web Push service, so the endpoint can name any
// host, one of the owner's own network too. Whoever may subscribe here may also
// open a terminal, so an inner address gives them nothing new.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"net"
	"net/http"
	"time"
)

func pushTLS(ctx context.Context, host, port string) (net.Conn, error) {
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		return nil, badPush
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
