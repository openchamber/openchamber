#pragma once
#include "policy-writer.h"

// The owner loop calls readable once per POLLIN. It owns the socket and
// withdraws admission on failure, hangup or loss of the launch proof.
int oc_policy_channel_open(const struct oc_policy_context *);
int oc_policy_readable(int fd);
void oc_policy_channel_close(void);
