# Lead session policy

Only a root session with a finite `metadata.openchamber.lead.at` is a lead.
A child can inherit this marker before cleanup. Read the current session on
every decision so changing the role takes effect without restarting Core.

The bundled Core uses `leadPermissions` to hide direct create and fork tools.
The permission evaluator and Code Mode lookup also reject calls by name and
HTTP writes that start sessions. Leads use `openchamber` for tracked work.
Other tools, including subagents and prompts, keep their existing permissions.

The script boundary protects `metadata.openchamber` even for ordinary callers.
Internal create and fork cannot inherit a managed role. Updates keep the stored
control data at projection time because a concurrent role change can occur
after validation. Requests from the host can still update the role.

`LEAD_POLICY_HOOK` covers external Core. The Blood managed preload registers
the same policy before tools become available. A guarded Core validates the
full request body itself. Otherwise a truncated preview or failed session read
cannot establish that a protected write is safe, so the hook refuses it.

Run `bun test packages/host-shared/lib/session-lead/lead-policy.test.ts` for
policy and external hooks. `server/local_plugin_tests.blood` runs the managed
preload with Node 24 (`OC_TEST_NODE` selects its executable). Run
`node packages/server-blood/chat/lead-policy.mjs /absolute/path/to/serve.mjs`
against the bundled Core. It uses a disposable home and a loopback model.
