---
name: security-boundaries
description: "Check enterprise mode and policy, outbound conversation data, usage reporting, provider setup and machine access (tunnels, relay, pairing, sharing), or isolated space protections for containers, networks, credentials, execution, file transfer and previews."
---

# Enterprise mode and isolated spaces

Read each applicable reference before changing behavior or tests. A change can affect both.

- [Enterprise policy](references/enterprise.md): policy files, `enterprise-mode.ts`, data sent beyond the machine or session provider, usage reports, provider keys or endpoints, listening addresses and remote access. Check new entry points even if they never mention enterprise mode.
- [Isolated spaces](references/isolated-spaces.md): container hardening, network and gatekeeper policy, exec and lifecycle, grants, credentials, code transfer and apply, dispatcher isolation and preview content.
