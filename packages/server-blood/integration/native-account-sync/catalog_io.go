package main

// #include <stdint.h>
import "C"

import (
	"runtime/cgo"
	"unsafe"
)

type syncCatalogs struct {
	current func() bool
	receive func(github, scm, linear []byte) bool
}

func (t *syncTxn) catalogCurrent() bool {
	return t.catalogs != nil && t.provider != nil && !t.blocked && t.document == nil &&
		t.current() && t.catalogs.current()
}

//export oc_sync_catalog_current
func oc_sync_catalog_current(handle C.uint64_t) C.int32_t {
	t := cgo.Handle(handle).Value().(*syncTxn)
	if t.catalogs == nil {
		return 0
	}
	if t.catalogCurrent() {
		return 1
	}
	return -1
}

//export oc_sync_catalog_finish
func oc_sync_catalog_finish(handle C.uint64_t, github unsafe.Pointer, a C.uint64_t, scm unsafe.Pointer, b C.uint64_t, linear unsafe.Pointer, c C.uint64_t) C.int32_t {
	t := cgo.Handle(handle).Value().(*syncTxn)
	if !t.catalogCurrent() || a > 8<<20 || b > 8<<20 || c > 8<<20 || github == nil || scm == nil || linear == nil {
		return 0
	}
	if !t.finishCatalogs(C.GoBytes(github, C.int(a)), C.GoBytes(scm, C.int(b)), C.GoBytes(linear, C.int(c))) {
		return 0
	}
	return 1
}

func (t *syncTxn) finishCatalogs(github, scm, linear []byte) bool {
	if !t.catalogCurrent() {
		return false
	}
	owners := t.catalogs
	t.catalogs = nil
	complete := owners.receive(github, scm, linear)
	status := t.selection == syncStatusSelection
	if (!complete && !status) || !owners.current() || !t.current() {
		return false
	}
	if status && complete {
		// Pin the grant through the final read, including the size/copy gap.
		t.statusGrant = owners.current
	}
	account, ok := t.provider.(*syncAccount)
	if !ok {
		return false
	}
	doc, err := account.snapshot()
	if err != nil || (!status && !account.adapters["sign-ins"]) || !owners.current() || !t.current() {
		return false
	}
	t.document = doc
	return true
}
