// The native HTTP, event and attachment clients share one authenticated
// loopback endpoint. Only this transport knows the external Core credential.
package main

/*
#include <stdint.h>
*/
import "C"

import (
	"context"
	"crypto/subtle"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unsafe"
)

var externalCore *http.Server

var coreLabel = regexp.MustCompile(`^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$`)
var coreNumeric = regexp.MustCompile(`^[0-9.]+$`)

// Pin DNS once so the listener and authenticated client use the same address.
// Invalid syntax falls back to loopback. A valid but unresolved name is a
// launch error, just as when Core itself cannot bind a requested address.
//
//export occore_address
func occore_address(input *C.char, n C.uint64_t, out *C.char, size C.uint64_t) C.int32_t {
	if n == 0 || n > 253 || size < 64 {
		return 0
	}
	host := C.GoStringN(input, C.int(n))
	bracketed := strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]")
	if bracketed {
		host = host[1 : len(host)-1]
	}
	addr, err := netip.ParseAddr(host)
	if err != nil {
		if bracketed || coreNumeric.MatchString(host) {
			return 0
		}
		for _, label := range strings.Split(host, ".") {
			if !coreLabel.MatchString(label) {
				return 0
			}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
		if err != nil || len(ips) == 0 {
			return -1
		}
		addr = ips[0].Unmap()
	}
	if (bracketed && !addr.Is6()) || addr.Zone() != "" {
		return 0
	}
	return C.int32_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), 64), addr.String()))
}

//export occore_connect
func occore_connect(origin *C.char, n C.uint64_t, local *C.char, size C.uint64_t, password *C.char, length C.uint64_t) C.int32_t {
	if n > 4096 || size < 32 || size > 1024 || length > 65536 || externalCore != nil {
		return 0
	}
	target, err := url.Parse(C.GoStringN(origin, C.int(n)))
	if err != nil || (target.Scheme != "https" && target.Scheme != "http") || target.Hostname() == "" ||
		target.User != nil || target.RawQuery != "" || target.ForceQuery || target.Fragment != "" ||
		(target.Path != "" && target.Path != "/") {
		return 0
	}
	port, err := strconv.ParseUint(target.Port(), 10, 16)
	if err != nil || port == 0 {
		return 0
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return 0
	}
	auth := C.GoStringN(local, C.int(size))
	secret := C.GoStringN(password, C.int(length))
	quiet := log.New(io.Discard, "", 0)
	proxy := &httputil.ReverseProxy{
		ErrorLog: quiet,
		Transport: &http.Transport{
			DisableCompression:  true,
			IdleConnTimeout:     90 * time.Second,
			TLSHandshakeTimeout: 10 * time.Second,
			DialContext:         (&net.Dialer{Timeout: 10 * time.Second}).DialContext,
		},
		Rewrite: func(r *httputil.ProxyRequest) {
			r.Out.URL.Scheme, r.Out.URL.Host = target.Scheme, target.Host
			r.Out.Host = target.Host
			r.Out.Header.Del("Authorization")
			if secret != "" {
				r.Out.SetBasicAuth("opencode", secret)
			}
		},
	}
	externalCore = &http.Server{
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       90 * time.Second,
		ErrorLog:          quiet,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte(auth)) != 1 {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			proxy.ServeHTTP(w, r)
		}),
	}
	go externalCore.Serve(listener)
	return C.int32_t(listener.Addr().(*net.TCPAddr).Port)
}

//export occore_disconnect
func occore_disconnect() {
	if externalCore != nil {
		externalCore.Close()
		externalCore = nil
	}
}
