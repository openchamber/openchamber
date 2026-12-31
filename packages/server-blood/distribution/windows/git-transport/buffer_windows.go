package main

// #include <stdlib.h>
import "C"

import "unsafe"

// Release oc_http_poll's C.CBytes allocation in the DLL's own CRT.
//
//export oc_http_free
func oc_http_free(data unsafe.Pointer) {
	C.free(data)
}
