# Folder configuration assessment

`assess(directory: str, options: Options) -> Option<Report> needs { std.sys.Fs }`
reads the configuration a local OpenCode process would discover. Pass the
normalized absolute request spelling, the target process's home and global
OpenCode directories, `config_path` and `config_content`. The scanner neither
executes configuration nor expands substitutions. An environment variable or
file token contributes its name and relevant destination, never its value.

## Admission

1. Authorize the requested path and its canonical target against the selected
   project independently of this check. Rescan before process startup, before
   forwarding each location-scoped request and before recording a decision.
   Check both spellings when they differ. Compare both paths in `scan.location`
   to the host's fresh observations.
2. Refuse `.None`. Only a completed scan with `scan.opening == .None` means no
   findings. A missing literal plugin is itself a finding with a null content
   hash. The file appearing later changes the fingerprint.
3. Use the existing [project decisions](../ocprojects/trust.blood) with
   approvals keyed by `scan.repository`. `ocprojects.evaluate` decides opening
   and full activation. For a disabled MCP server the web check also accepts
   that server's current `disabled_fingerprints` entry in the same repository.
   The ordinary opening fingerprint alone does not authorize activation.
4. Present `items` for opening or `activation_items` for activation. Call
   `ocprojects.approve` with the fingerprint actually shown and a fresh scan.
   Reject a stale answer. The host owns atomic store updates, `renew` and
   explicit withdrawal via `ocprojects.withdraw`.

The scanner does not cache permission decisions or protect against changes
after a scan. The hub, process launcher and proxy must apply admission before
any upstream side effects. An already running process can observe subsequent
filesystem changes independently of a request.

## Scope and evidence

The compatibility target is [web assessment](../../../web/server/lib/opencode-trust/assessment.ts).
JSONC and YAML agent frontmatter feed a shared rule reader. Plugin hashing
follows literal local imports, including TypeScript resolution and previously
missing dependencies. It does not resolve installed package names, TypeScript
path aliases or arbitrary code. What the web server cannot read is a `config` finding of the project, never
a refusal. The same file of the user holds no rules. A missing folder holds
nothing. Only a plugin file that cannot be read refuses assessment. Inputs
are limited to 64 MiB per file, 65,536 names in agent folders,
128 nested directories and a bounded YAML
expansion. Path and ordering behavior is tested on Linux.
