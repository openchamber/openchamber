package main

/*
#include <stdint.h>
*/
import "C"

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"runtime/cgo"
	"strings"
	"time"
	"unsafe"
)

func catalogHost(host string) bool {
	return host == "open-vsx.org" || host == "openvsx.eclipsecontent.org"
}

var publishedTheme = regexp.MustCompile(`^/v1/gallery/themes/[a-f0-9-]{36}/(install|download)\.octheme$`)

func themeHost(u *url.URL, catalog bool) bool {
	if u.Scheme != "https" || u.User != nil || (u.Port() != "" && u.Port() != "443") {
		return false
	}
	host := strings.ToLower(u.Hostname())
	if catalog {
		return catalogHost(host)
	}
	return host == "openchamber.dev" || (host == "api.openchamber.dev" && publishedTheme.MatchString(u.EscapedPath()))
}

// Only an allowed catalog hostname enters the strict URL check. Other
// hosts have no icon, matching the catalog's nullable icon field.
//
//export octheme_icon
func octheme_icon(raw *C.char) C.int64_t {
	u, err := url.Parse(strings.TrimSpace(C.GoString(raw)))
	if err != nil || !catalogHost(strings.ToLower(u.Hostname())) {
		return 0
	}
	if !themeHost(u, true) {
		return -1
	}
	u.Host = strings.ToLower(u.Hostname())
	if u.Path == "" {
		u.Path = "/"
	}
	return C.int64_t(cgo.NewHandle([]byte(u.String())))
}

// Each redirect passes the same host check before any connection. The
// transport has no proxy, cookie jar or credentials from the host session.
//
//export octheme_get
func octheme_get(endpoint *C.char, catalog C.int, limit, timeout C.uint64_t) C.int64_t {
	u, err := url.Parse(C.GoString(endpoint))
	if err != nil {
		return -1
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(timeout)*time.Millisecond)
	defer cancel()
	tr := &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 100 << 10}
	defer tr.CloseIdleConnections()
	for i := 0; i < 4; i++ {
		if !themeHost(u, catalog != 0) {
			return -1
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
		if err != nil || !themeHost(req.URL, catalog != 0) {
			return -1
		}
		res, err := tr.RoundTrip(req)
		if err != nil {
			return -2
		}
		switch res.StatusCode {
		case 301, 302, 303, 307, 308:
			res.Body.Close()
			u, err = res.Location()
			if err != nil {
				return -2
			}
			continue
		}
		defer res.Body.Close()
		if res.StatusCode < 200 || res.StatusCode >= 300 {
			return -2
		}
		if res.ContentLength > int64(limit) {
			return -3
		}
		b, err := io.ReadAll(io.LimitReader(res.Body, int64(limit)+1))
		if err != nil {
			return -2
		}
		if len(b) > int(limit) {
			return -3
		}
		return C.int64_t(cgo.NewHandle(b))
	}
	return -2
}

//export octheme_copy
func octheme_copy(id C.int64_t, ptr unsafe.Pointer, n C.uint64_t) C.uint64_t {
	b := cgo.Handle(id).Value().([]byte)
	if len(b) > 0 && int(n) == len(b) {
		copy(unsafe.Slice((*byte)(ptr), len(b)), b)
	}
	return C.uint64_t(len(b))
}

//export octheme_close
func octheme_close(id C.int64_t) {
	cgo.Handle(id).Delete()
}
