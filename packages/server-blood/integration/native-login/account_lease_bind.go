package main

/*
#include <stdint.h>

typedef int32_t (*ocnode_lease)(char *, uint64_t, char *, uint64_t, uint64_t);
// Defined with the client store of this server. A Go test links without it.
extern void ocnode_account_lease(ocnode_lease) __attribute__((weak));
extern int32_t oc_login_browser_state(char *, uint64_t, char *, uint64_t, uint64_t);

static void bind_lease(void) {
	if (ocnode_account_lease) ocnode_account_lease(oc_login_browser_state);
}
*/
import "C"

// The client store asks this on every request of a machine or a window that
// the account let in. The answer comes from memory.
func init() { C.bind_lease() }
