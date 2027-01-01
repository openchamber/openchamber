package main

// #include <stdint.h>
import "C"

import (
	"context"
	"encoding/json"
	"regexp"
	"unsafe"
)

// The browser step of account sign-in asks the keys API as the browser's own
// device, never as this machine. Only that device's enrolment is in reach.
var browserStepPath = regexp.MustCompile(`^(POST /v1/keys/enrolments|(GET|DELETE) /v1/keys/enrolments/[A-Za-z0-9_-]{16,64}|POST /v1/keys/enrolments/[A-Za-z0-9_-]{16,64}/reveal)$`)

type browserStepCall struct{ API, Proxy, Token, Method, Path, Body string }

// Status 0 is a service that gave no answer. The token stays out of the reply.
func (q browserStepCall) send() map[string]any {
	setLoginProxy(q.Proxy)
	if !loginToken.MatchString(q.Token) || !browserStepPath.MatchString(q.Method+" "+q.Path) {
		return map[string]any{"status": 0, "body": ""}
	}
	var body []byte
	if q.Body != "" {
		body = []byte(q.Body)
	}
	status, raw, err := loginHTTP(context.Background(), q.API, q.Token, q.Method, q.Path, body)
	if err != nil || len(raw) > 16384 {
		status, raw = 0, nil
	}
	return map[string]any{"status": status, "body": string(raw)}
}

//export oc_login_browser_step
func oc_login_browser_step(input *C.char, n C.uint64_t, out *C.char, limit C.uint64_t) (result C.uint64_t) {
	defer func() {
		if recover() != nil {
			result = 0
		}
	}()
	if n == 0 || n > 65536 || limit > 1<<20 {
		return 0
	}
	raw := C.GoBytes(unsafe.Pointer(input), C.int(n))
	defer clear(raw)
	var q browserStepCall
	if json.Unmarshal(raw, &q) != nil {
		return 0
	}
	data := pageJSON(q.send())
	if len(data) > int(limit) {
		return 0
	}
	return C.uint64_t(copy(unsafe.Slice((*byte)(unsafe.Pointer(out)), int(limit)), data))
}
