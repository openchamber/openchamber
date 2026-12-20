# Skills Catalog Module Documentation

## Purpose
This module provides skill discovery, scanning, and installation capabilities for OpenCode. It supports skill sources backed by git repositories, with caching and conflict resolution for skill installation.

## Entrypoints and structure
- `packages/web/server/lib/skills-catalog/`: Skills catalog module directory containing all skill-related functionality.
  - `cache.ts`: In-memory cache for scan results with TTL support.
  - `curated-sources.ts`: Predefined skill sources (Anthropic, OpenAI, Cursor, Matt Pocock).
  - `disk-cache.ts`: Shared disk persistence and cache-entry validation.
  - `github-meta.ts`: Best-effort GitHub repository metadata (stars, last push) with in-memory TTL cache.
  - `git.ts`: Git operations helpers for cloning and auth error detection.
  - `install.ts`: Skills installation from git repositories.
  - `installed-sources.ts`: Which source and repo subpath each catalog-installed skill came from, for the Installed badge.
  - `remove-directory.ts`: Deletes a clone or skill folder, retrying a delete Windows refuses for a moment.
  - `scan.ts`: Skills scanning from git repositories.
  - `skill-dirs.ts`: Shared folder eligibility, Git listing and sparse pattern handling, and selection checks for the server and VS Code catalogs.
  - `source.ts`: Source string parsing for git repositories.

Relative imports and the API headings retain `.js` specifiers for emitted JavaScript and the source resolver.

## Invariants

- The in-memory scan and metadata caches are authoritative. A disk write that fails or is skipped keeps every entry for the running process, and the next successful write persists the current entries.
- The data directory is resolved on every call, so a test can point `OPENCHAMBER_DATA_DIR` at a fresh directory. The installed-sources temp file name is unique per write, so two installs finishing together never rename each other's file away.
- A scan of a subpath that does not exist returns `ok: true` with no items. A failed `ls-tree` reads as an empty catalog, so a mistyped or removed subpath shows no skills instead of an error.
- A root-level `SKILL.md` is dropped from scan results. OpenCode names a skill after the folder that holds it, and a file at the repository root has no such folder name.
- Explicit and default subpaths preserve spaces, including at either end. A subpath written in a shorthand source (`owner/repo/<subpath>`) is trimmed at its ends; the subpath field keeps it exact. Git's sparse patterns are line-based, so scan uses a literal tree lookup for a subpath with a line break and install refuses folder names it cannot pass as a single pattern. On Windows it also refuses components ending in a space or dot, which may resolve as a different name.
- Install coalesces repeated selections of an exact path. Distinct selected folders that would install under the same name are skipped, leaving the installed copy and unrelated selections intact.
- A source `#ref` is limited to letters, digits and `._/-`, never starts with `-` (it becomes a git argument) and never contains `..`.

## Decisions

### Why persisted values retain their checked shape

Disk cache entries validate only a numeric expiry and a non-null object value, including arrays. Cache reads therefore expose `object`, without promising scan or GitHub metadata fields the reader never checks. HTTP consumers own the narrowing they need. Install provenance validates only the 3 non-empty identity strings, retains their original whitespace, and passes optional metadata through unchecked. Its entry type leaves that metadata `unknown` so reading a file cannot promise valid scope or source enums.

The provenance guard checks and narrows those strings locally. The shared JavaScript `asNonEmptyString` helper has no declaration, so importing it into this TypeScript implementation would break the VS Code consumer, whose compiler does not enable `allowJs`.

### Why external checks remain at parsing boundaries

Source strings and subpaths retain their runtime string checks. Disk JSON, expiry, object values, GitHub payloads and push timestamps, installed-source records, and YAML name and description fields remain checked at their input boundaries. Internally generated skill names and file contents need no repeated string checks; Node and Bun timers expose `unref` directly. Array checks that govern fallback or dictionary acceptance remain unchanged.

### Installation conversion contracts

The installer records `HEAD` per installed skill. A pinned import fetches the
named commit and verifies it after checkout. The installer copies into a
sibling staging folder and retains the previous installation until the new
copy and its provenance are published. User-scope installs write a local
marker before publishing the directory. A missing registry after a crash
does not make the copied files authored content. The recorded file digest
keeps remote changes from replacing or deleting an edited installation.
Web catalog installs register provenance under the skill mutation queue,
including direct Git installs. Registry reads for sync are strict; the
Installed badge continues to accept older records with no commit.

`../opencode/config-files.d.ts` exposes the existing `OPENCODE_CONFIG_DIR` string used
by `install.ts`. Its implementation derives the path from environment variables
and the home directory. Conversion imports that owner value.

Install results expose the validated scope and generated target source, with
separate success and failure shapes. Scope, target source, selections and the
default subpath retain their input checks. Skill names come from
`path.posix.basename`, which already returns a string. Conflict decisions retain
ordinary dictionary lookup and truthiness behavior, including inherited keys.
Copying a skill keeps file permissions best-effort if `chmod` fails.

### Why the Git home probe uses config path expansion

`git config --path` expands `~` using Git's own home setting. A shell alias starts Git Bash on Windows, which rewrites `HOME=NUL` into a checkout-relative path before printing it. The config probe checks the unchanged isolated environment without that shell transformation.

## Public API

The following functions are exported and used by the web server:

### Cache (`cache.js`)
- `getCacheKey({ normalizedRepo, subpath, identityId })`: Generate cache key for scan results.
- `getCachedScan(key)`: Retrieve cached scan result if not expired.
- `setCachedScan(key, value, ttlMs)`: Store scan result with TTL (default 3 hours).
- `scanWithCache(key, loader, { refresh })`: Run a scan loader with cache lookup, in-flight deduplication, and a global concurrency limit (2 concurrent scans); only `ok: true` results are cached.
- `clearCache()`: Clear all cached scan results.
- Scan results persist to `skills-catalog-cache.json` in the OpenChamber data dir (debounced, atomic rename) and survive server restarts within the TTL.

### Curated Sources (`curated-sources.js`)
- `getCuratedSkillsSources()`: Return list of curated skill sources (Anthropic, OpenAI, Cursor, Matt Pocock).
- `CURATED_SKILLS_SOURCES`: Constant array of predefined sources.
- `excludedSkills` (optional, per source): skill directory names the catalog never lists for that source. Used for skills whose license forbids redistribution (Anthropic's `docx`, `pdf`, `pptx`, `xlsx`). Server-only; stripped from the sources sent to the UI.

### GitHub Repository Metadata (`github-meta.js`)
- `fetchGitHubRepoMetas(normalizedRepos)`: Fetch `{ stars, repoUpdatedAt }` for GitHub `owner/repo` strings. Best-effort: failures resolve to `null`; in-flight requests deduplicate; results cached in memory and on disk (`skills-github-meta.json`) for three hours.
- `clearGitHubMetaCache()`: Test-only cache reset.

### Source Parsing (`source.js`)
- `parseSkillRepoSource(source, { subpath })`: Parse git repository source string into structured object with SSH/HTTPS clone URLs, normalized repo, and effective subpath. Supports SSH URLs, HTTPS URLs, and shorthand `owner/repo[/subpath]` format.

### Git Repository Scanning (`scan.js`)
- `scanSkillsRepository({ source, subpath, defaultSubpath, identity, credentialResolver })`: Scan a Git repository for skills by cloning it and reading its `SKILL.md` files. Account identities use their connected HTTPS credential, SSH identities use their managed key, anonymous identities use credential-free HTTPS, and no identity (labelled "This machine" in the catalog dialog) uses the server's own Git configuration and credential helpers.

### Git Repository Installation (`install.js`)
- `installSkillsFromRepository({ source, subpath, defaultSubpath, identity, credentialResolver, scope, targetSource, workingDirectory, userSkillDir, selections, conflictPolicy, conflictDecisions })`: Install selected skills from a Git repository. It uses the same identity transports as scanning and supports user/project scopes, opencode/agents targets, conflict resolution (prompt/skipAll/overwriteAll), and sparse checkout.

### Install provenance (`installed-sources.js`)
The catalog's Installed badge used to match by name alone, so every same-named entry from every source read as installed (#4756). An install that names its catalog `sourceId` now records `{ skillName, skillDir, sourceId, scope, source, sourceRef }` in `skills-installed-sources.json` in the OpenChamber data dir (`version: 1`, mode 0600, atomic rename through a per-write temporary name).
- `appendInstalledSources(entries)`: record installs, deduped on source, subpath and scope. A pinned user reinstall replaces the previous record for that location. Web installs roll back if the new provenance cannot be recorded.
- `readInstalledSources()`: entries keyed by skill name. A missing or malformed file means "no records", never an error.
- `removeInstalledSources(skillName)`: forget a deleted skill's records, called after a skill delete.
- `isInstalledFromSource(byName, skillName, sourceId, skillDir)`: the badge rule. A name with records reads as installed only for a recorded source and subpath; a name without records (installed before the registry existed, or by hand) keeps the plain name match.
Web (`../opencode/skill-routes.js`) and VS Code (`packages/vscode/src/skillsCatalog.ts`, `bridge-config-runtime.ts`) share this module and file.

## Internal Helpers

The following functions are internal helpers used by exported functions:

### Git Helpers (`git.js`)
- `runGit(args, options)`: Execute a Git command with optional managed identity, credential resolver, timeout, and max buffer. HTTPS tokens go through the one-use local credential broker and never enter Git's arguments. Returns `{ ok, stdout, stderr, message, code, signal }`.
- `looksLikeAuthError(message)`: Detect if error message indicates authentication failure (permission denied, publickey, etc.).
- `assertGitAvailable()`: Check if git is available in PATH.

### Skill Name Validation (used in `install.js`, `scan.js`)
- `validateSkillName(skillName)`: Validate skill name against pattern `/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/` (1-64 chars, lowercase alphanumeric with hyphens).

### File System Helpers (`install.js`, `scan.js`, `remove-directory.js`)
- `removeDirectory(dir, { warn })` (`remove-directory.js`): Remove a directory recursively, trying again after 250, 500, 1000 and 2000 ms. A delete that still fails logs a warning naming the folder and leaves it; the scan or install still succeeds. `packages/vscode/src/skillsCatalog.ts` uses the same helper and passes a `warn` that writes to the "OpenChamber" Output channel, because the extension host's console is not kept in any log.
- `removeStaleCatalogFolders()` (`remove-directory.js`): Remove `openchamber-(vscode-)?skills-(scan|install)-*` folders the current user owns and that are older than an hour from the temp directory. Every scan and install, in both runtimes, starts it right before creating its own clone and does not wait for it. One sweep runs at a time per process. A folder it cannot delete stays without a log line; a failed delete removes some of its files and so makes the folder new again, and the first sweep an hour after that tries again.
- `ensureDir(dirPath)`: Ensure directory exists with recursive creation.
- `copyDirectoryNoSymlinks(srcDir, dstDir)`: Copy directory contents without symlinks, with path traversal protection.
- `normalizeUserSkillDir(userSkillDir)`: Normalize the user skill directory path (handles the legacy `skill` directory in the XDG config location, or `~/.config/opencode/skill` when XDG is unset, by selecting the plural `skills` directory when appropriate).

### Git Clone Helpers (`install.js`, `scan.js`)
- `cloneRepo({ cloneUrl, identity, credentialResolver, tempDir, ref })`: Clone git repository with preferred partial clone (`--filter=blob:none`) and fallback, on `ref` when the source names one. Uses non-interactive mode.

### SKILL.md Parsing (`scan.js`)
- `parseSkillMd(content)`: Parse YAML frontmatter from SKILL.md content. Returns `{ ok, frontmatter, warnings }`.

### Path Helpers (`install.js`)
- `toFsPath(repoDir, repoRelPosixPath)`: Convert POSIX path to filesystem path.
- `getTargetSkillDir({ scope, targetSource, workingDirectory, userSkillDir, skillName })`: Determine target installation directory based on scope (user/project), targetSource (opencode/agents), and skill name.

## Response Contracts

### Scan Skills Repository Response
- `ok`: Boolean indicating success.
- `normalizedRepo`: Normalized repo string (`owner/repo`).
- `effectiveSubpath`: Effective subpath used for scanning (may be from source string or defaultSubpath).
- `items`: Array of skill items with `{ repoSource, repoSubpath, skillDir, skillName, frontmatterName, description, installable, warnings }`. `skillDir` is the directory relative to the repository root and already includes `repoSubpath`, so a consumer that builds a repository path must not prepend the subpath again. `repoSubpath` describes the source (and is what a reinstall passes back), not a prefix to strip from `skillDir`.
- `error`: Error object with `{ kind, message }` on failure.

### Install Skills Response
- `ok`: Boolean indicating success.
- `installed`: Array of installed skills with `{ skillName, skillDir, scope, source }`; `skillDir` is the repo subpath the skill was copied from.
- `skipped`: Array of skipped skills with `{ skillName, reason }`.
- `error`: Error object with `{ kind, message, conflicts? }` on failure. Kinds: `authRequired`, `networkError`, `conflicts`, `invalidSource`, `unknown`.

### Parse Source Response
- `ok`: Boolean indicating success.
- `host`: Git host (e.g., `github.com`, `gitlab.com`).
- `owner`: Repository owner.
- `repo`: Repository name.
- `cloneUrlSsh`: SSH clone URL.
- `cloneUrlHttps`: HTTPS clone URL.
- `effectiveSubpath`: Subpath for scanning (from source string or options).
- `normalizedRepo`: Normalized repo string (`owner/repo`).
- `error`: Error object with `{ kind, message }` on failure.

## Notes for Contributors

### Adding a New Skill Source
1. Create a new subdirectory under `packages/web/server/lib/skills-catalog/` (e.g., `newsource/`).
2. Implement `scan.js` with a function that returns `{ ok, items, error? }` matching the SkillsCatalogItem contract.
3. Implement `install.js` with a function that accepts selections and returns `{ ok, installed, skipped, error? }`.
4. Add the source to `CURATED_SKILLS_SOURCES` in `curated-sources.js` if it should appear in the default catalog.
5. Update `packages/web/server/index.js` to import and wire up the new source.

### Skill Name Validation
- All skill names must match `/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/` (1-64 chars).
- Skill names are derived from directory basenames for git repos.
- Invalid names result in non-installable skills with appropriate warnings.

### Git cloning strategy
- Use sparse checkout to minimize checkout size: `sparse-checkout init`, `sparse-checkout set`, `checkout HEAD`.
- Keep managed credentials scoped to the selected provider endpoint. Do not fall back to System Git after a selected identity fails, and refuse a selected identity that names no credential.
- Only commands that reach the remote resolve the identity: the clone, the `checkout`, and the `show` fallback in `scan.js`, which fetch blobs lazily from the partial clone. Local commands (`sparse-checkout`, `ls-files`, `ls-tree`) run without it.
- Managed HTTPS and anonymous runs point `HOME`, `USERPROFILE`, and `XDG_CONFIG_HOME` at the null device, so an ambient `~/.netrc` cannot sign in as another account. SSH runs keep `HOME` for `known_hosts`.
- Preferred clone uses `--depth=1 --filter=blob:none` for partial clone with fallback to `--depth=1`.
- Always use non-interactive mode (`GIT_TERMINAL_PROMPT=0`) to avoid hangs.
- Managed SSH keys are injected as `-c core.sshCommand=<wrapper>` through the shared SSH wrapper; the operation's key copy is removed after the run.

### Conflict Resolution
- Installation checks for existing skills before downloading/cloning.
- Three conflict policies: `prompt`, `skipAll`, `overwriteAll`.
- Per-skill decisions override global policy via `conflictDecisions` map.
- Conflict response includes `{ skillName, scope, source }` for each conflict.

### Why an SSH source takes its subpath only from options
An SSH URL is `git@host:owner/repo.git`, so the part after the colon is the repository itself and nothing in the URL can name a skill subpath. `options.subpath` is the only source of a subpath for an SSH source. A shorthand source reads the subpath from the URL tail, as in `owner/repo/sub/path`.

### Cache Management
- Cache keys include `normalizedRepo`, `ref`, the exact `subpath`, and `identityId`. The dialog and saved settings preserve spaces in explicit subpaths, so `team` and ` team ` scan and cache separate catalogs. The ref belongs in the key because branches of one repository are different catalogs.
- Default TTL is 3 hours for both scan results and GitHub repository metadata.
- Scan and GitHub metadata caches persist to JSON files in the OpenChamber data dir, so app restarts and page refreshes reuse previous results instead of re-hitting GitHub.
- GitHub metadata lookups time out after 1.5 seconds, well under the catalog route's client request deadline, so optional enrichment never aborts catalog loading. A failed lookup is cached for five minutes, which keeps a rate-limited or failing API from being hit on every catalog load.
- Scans run through a global concurrency limiter (2 at a time) with per-key in-flight deduplication.
- The refresh button passes `refresh: true` and bypasses the cache.

### Security Considerations
- Path traversal protection in `copyDirectoryNoSymlinks`: resolves real paths and checks containment.
- Symlinks are explicitly rejected to prevent escape from skill directory. The install and the scan also run one check on Git's listing of each skill folder (`skillDirRefusals` in `skill-dirs.ts`): the folder's `SKILL.md` must be listed under that exact name as a regular file, no entry in the folder may be a link, and the folder may have no twin. With `core.symlinks=false`, the Windows default, Git checks a link out as a plain file that the copy cannot tell from any other.
  - An install skips duplicate destination names before checkout. A selected parent can still contain files from a skipped nested skill, so if the batch checkout fails, the installer checks the Git tree and retries each eligible folder by its literal path. The tree check uses the same folder selection and ASCII case matching as the index check; unrelated non-ASCII spellings outside that selection do not become conflicts. Only successful checkouts can replace installed skills; failed copies are reported alongside successful installs.
- Two paths are twins when they differ but the clone's volume treats them as one name. Git probes the volume when it makes the clone and records what it found: `core.ignoreCase` when the volume folds letter case (macOS, Windows), `core.precomposeUnicode` when it also folds Unicode normalization (macOS). The check folds the same way: on macOS or with `core.precomposeUnicode` it normalizes to NFC, and with `core.ignoreCase` it also maps `toLowerCase()`, `toUpperCase()` and `toLowerCase()` again and then normalizes once more, so `ß` and `ẞ` fold to `ss` and the fold joins at least the names those volumes treat as one. NFC applies on every macOS volume, case-sensitive APFS included, because `core.precomposeUnicode=false` in a user's global config stops Git's own path conversion, not the folding of the volume. Examples on macOS: `Team/review` and `team/review`, `Équipe/review` and `équipe/review`, `Équipe` written in NFC and in NFD. Elsewhere, on a volume with neither setting, such as Linux, no two different paths are twins, so a skill holding `review/Docs/guide.md` and `review/docs/reference.md` installs. The check collects the path of each folder it checks and every folder and file path in Git's listing, and refuses a folder when a twin pair sits at the folder's own path or inside it: another folder of the check, an entry under another spelling of the folder, or two spellings of one subfolder. With `core.precomposeUnicode` it also refuses a folder whose path is not in NFC, because Git there turns a path it is given into NFC and would not find that folder; elsewhere a lone decomposed `Café/review` installs. A twin is refused with "Selected skill path is not a plain directory", or with "Symlinks are not supported in skills" when a twin's entry is a link.
- After a checkout the check lists the folders with `ls-files -s -z -- :(literal)<folder>`, about 8,000 characters of pathspecs per Git command, far below the 32,767 characters of a Windows command line. With `core.ignoreCase` the pathspecs add `icase`, so the listing also holds entries under an ASCII twin that is not itself a skill folder, such as `team/review/helper.sh` for `Team/review`; Git's `icase` folds only ASCII letters. Without `core.ignoreCase`, `icase` would also make Git test every pathspec against the whole index, which took about 0.4 seconds per 250 folders in a repository of 130,000 files against 0.05 seconds without it. After a failed scan checkout the check reads the tree listing the scan already made of the subpath. Under `core.ignoreCase` or `core.precomposeUnicode`, it also lists, for each folder of the subpath, its siblings (`ls-tree -z --name-only`), and reads the tree of every sibling whose name folds like that folder's, such as `team` for the subpath `Team`. A folder whose listing fails is refused with "Failed to read SKILL.md", and a failed sibling or twin listing refuses every folder.
- The scan checks every folder it found, so both folders of a twin pair read not installable. The install checks the folders of one selection: it refuses a twin pair selected together, a folder that holds twins, and, with `core.ignoreCase`, a folder whose ASCII twin holds files. A lone folder whose non-ASCII twin is not selected installs, because the sparse checkout does not write that twin, so nothing can merge into the folder: neither Git's cone hash nor its no-cone pattern match folds a non-ASCII letter.
- The copy creates each folder with a plain `mkdir` and each file with `COPYFILE_EXCL`. The twin check reads the clone's volume, but the copy writes to the destination's: with a clone on a case-sensitive temporary folder and a project on a case-insensitive mount, `Docs` and `docs` are one folder there, and the second one stops the copy instead of joining or replacing the first, so the install skips the skill and keeps the installed one.
- An overwrite copies the new skill to a staging folder beside the installed one, moves the installed one aside and puts the copy in its place. When that fails, the install puts the installed skill back. When putting it back fails as well, the skill stays in the staging folder, the skip reason names that folder, and the other selections go on. When recording an install fails and the new copy cannot be moved out of the way, the reason names where it stays.
- Temporary directories are cleaned up in `finally` blocks, and the next scan or install removes any that were left (`removeStaleCatalogFolders`).

### Why the temp folder delete retries in its own loop and not with `fs.rm` `maxRetries`
On Windows a virus scanner or git's background maintenance can hold a file of the fresh clone right when the scan deletes it. A single delete with the error swallowed left one folder in the temp directory per catalog refresh (#5405). `fs.rm`'s own `maxRetries` retries again at every folder level, so a file held for good four levels deep in a clone kept one delete retrying for the whole 10 minutes the file stayed held on Windows (Node 24), and the catalog request waited on it. The loop in `remove-directory.js` gives up after about four seconds.

### Why old clones are swept and the delete does not wait longer
With an endpoint security agent on Windows, a fresh clone stayed held longer than the four seconds of retries on every scan, and each one stayed in the temp directory (#5497); folders about 50 minutes old deleted on the first try. Waiting longer would hold the catalog request for as long as the scanner keeps the files, which nobody controls. The sweep removes what was left at a later scan or install instead, along with folders earlier versions left. It skips folders younger than an hour: a folder's time changes only when its top-level entries do, and a scan that falls back to one `git show` per SKILL.md can keep using its clone for many minutes, in this process or in another window or app on the same machine. The prefixes cover the server and the extension because both write to the same temp directory.

The sweep reads entries with `lstat` and removes only real folders the current user owns. On a Linux `/tmp` shared with other users, a folder someone else made with a catalog name could hold a link swapped in while the recursive delete walks it, and the delete would then remove the link's target with our rights. Our own clones come from `mkdtemp`, which only we can write into. Windows reports no uid, and its temp directory is per user.

### Why the sparse listing names the subpath
After the sparse checkout the scan lists SKILL.md files with `git ls-files`. The index also holds the files the sparse checkout left out, and every one of those has no file on disk, so the scan read it with its own `git show`, and in a partial clone each of those fetches its blob from the remote. A source with a subpath in a large repository started thousands of Git processes per scan: 114 for Cursor's `pstack/skills`, about 5,700 for `sickn33/agentic-awesome-skills` with `skills` (#5446). It also listed skills from outside the subpath. The scan now keeps only the listed `SKILL.md` files under the subpath, which are the ones the checkout wrote, the same set the `ls-tree` fallback reads. `ls-files` asks Git only for `:(glob)**/SKILL.md`, so its output grows with the number of skills, not of files: a listing of every file passed Git's 4 MiB output limit in a repository of about 100,000 files, and the scan then showed no skills. `packages/vscode/src/skillsCatalog.ts` does the same.

### Why a folder reaches Git as an exact name
A subpath or a skill folder is a name, never a pattern. The `ls-tree` fallback names the subpath as `:(literal)<subpath>`; the `ls-files` pattern holds no folder name, and the scan compares each listed name with the subpath. Both read Git's answer with `-z`. The catalog's Git runner drops the inherited variables that change how Git reads a pathspec (`PATHSPEC_MODE_ENV_NAMES` in `../git/directory-entry.ts`), as `buildGitEnv` does: with `GIT_LITERAL_PATHSPECS` set, Git would look for a folder named `:(literal)skills`. Git reads a bare `:` as no filter, so a scan of the folder `:` listed every skill of the repository. Without `-z` Git quotes a path that holds a non-ASCII character, a double quote or a backslash, and the scan dropped that skill. The sparse-checkout patterns escape `\`, `*`, `?` and `[` (`sparseFolderPattern` in `skill-dirs.ts`), so the folder `skills[1]` checks out itself and not `skills1`. An install keeps cone mode for every folder cone mode accepts, because cone mode also writes the files of the parent folders. Cone mode refuses a folder with `*`, `?`, `[` or `]`, or one that starts with `!`, and drops the spaces at the ends of a folder name. An install that names such a folder uses the same escaped patterns in no-cone mode. A listed name with a `\` is left out on Windows, where `path.join` would read it as a separator and no checkout can hold it. The scan offers a skill as installable only when the installer accepts its folder (`isInstallableSkillDir` in `skill-dirs.ts`: no empty, `.` or `..` part, no part starting with `-`, and, as the server passes it, no `\`, `:` or NUL; the VS Code catalog allows `\` and `:` on macOS and Linux), and the check of Git's listing that the install also runs (`skillDirRefusals`) passes. It reads a `SKILL.md` only when Git lists it as a regular file, and never reads a link from the checkout, because a link can point outside the clone. The scan normalizes the subpath once, as Git would (`./skills/` reads as `skills`, `.` as the whole repository, and on Windows `\` as a separator), and uses that one spelling for the sparse-checkout patterns, the `ls-tree` fallback and the comparison with listed names. When the checkout failed, the scan reads every `SKILL.md` with `git show` and nothing from disk: `ls-tree` also lists paths Git refuses to write, such as one through `..`, and `path.join` would read such a path outside the clone. The `ls-tree` fallback lists every file under the subpath with its mode, so it takes up to 64 MiB of output, 16 times the 4 MiB the catalog's other Git commands take: a mode adds 53 bytes to each file's entry with SHA-1 ids and 77 with SHA-256, so any listing whose names fit in 4 MiB fits, unless its paths average under five bytes. After a checkout, the scan reads a `SKILL.md` from disk only when its real path is the path Git listed. On a case-insensitive file system, a link named `skill.md` and the file `SKILL.md` share one path, and the checkout can leave the link there; the scan then reads `SKILL.md` with `git show`.

### Error Handling
- All exported functions return `{ ok, ... }` result objects, not throw.
- Error kinds: `authRequired`, `networkError`, `conflicts`, `invalidSource`, `unknown`.
- Use `looksLikeAuthError` to detect SSH/HTTPS auth failures for better UX.
- Log errors to console for debugging but return structured errors to callers.

### Testing
- Run `bun run type-check`, `bun run lint`, and `bun run build` before finalizing changes.
- Consider edge cases: non-existent repos, private repos without auth, missing SKILL.md files, invalid skill names, conflicts, network failures.

## Verification Commands
- Type-check: `bun run type-check`
- Lint: `bun run lint`
- Build: `bun run build`

### Why the saved proxy is limited to system Git

Catalog commands using the system identity receive the saved proxy in
per-command Git configuration. Managed and anonymous Git keep their
isolated environment and explicit empty Git proxy configuration for HTTPS.
