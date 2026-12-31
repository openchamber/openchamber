// Build with -buildmode=c-archive. Only the generated header defines the C ABI.
package main

/*
#include <stdint.h>
#include <stdlib.h>
*/
import "C"

import (
	"context"
	"io"
	"mime"
	"net/http"
	"runtime/cgo"
	"strings"
	"time"
	"unsafe"
)

type discovery struct {
	cancel context.CancelFunc
	done   chan struct{}
	body   []byte
}

func read(ctx context.Context, endpoint string, limit int64) []byte {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil || req.URL.User != nil || req.URL.String() != endpoint ||
		(req.URL.Scheme != "https" && !(req.URL.Scheme == "http" && req.URL.Hostname() == "127.0.0.1")) {
		return nil
	}
	// RoundTrip never follows redirects. A fresh transport has no proxy,
	// cookie jar, shared connection pool or ambient client credentials.
	tr := &http.Transport{DisableKeepAlives: true, MaxResponseHeaderBytes: 100 << 10}
	defer tr.CloseIdleConnections()
	res, err := tr.RoundTrip(req)
	if err != nil {
		return nil
	}
	defer res.Body.Close()
	types := res.Header.Values("Content-Type")
	if res.StatusCode != http.StatusOK || len(types) != 1 {
		return nil
	}
	kind, _, err := mime.ParseMediaType(types[0])
	if err != nil || kind != "application/x-git-upload-pack-advertisement" {
		return nil
	}
	// net/http transparently decodes gzip. Reject any remaining encoding.
	for _, enc := range res.Header.Values("Content-Encoding") {
		if !strings.EqualFold(enc, "identity") {
			return nil
		}
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil || len(data) == 0 || int64(len(data)) > limit || ctx.Err() != nil {
		return nil
	}
	return data
}

//export oc_http_start
func oc_http_start(url *C.char, limit C.int) C.uintptr_t {
	endpoint := C.GoString(url)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	d := &discovery{cancel: cancel, done: make(chan struct{})}
	go func() {
		defer close(d.done)
		defer cancel()
		d.body = read(ctx, endpoint, int64(limit))
	}()
	return C.uintptr_t(cgo.NewHandle(d))
}

//export oc_http_poll
func oc_http_poll(id C.uintptr_t, dst *unsafe.Pointer) C.int {
	d := cgo.Handle(id).Value().(*discovery)
	select {
	case <-d.done:
		if d.body == nil {
			return -1
		}
		*dst = C.CBytes(d.body)
		return C.int(len(d.body))
	default:
		return 0
	}
}

//export oc_http_close
func oc_http_close(id C.uintptr_t) {
	h := cgo.Handle(id)
	d := h.Value().(*discovery)
	d.cancel()
	<-d.done
	h.Delete()
}

func main() {}
