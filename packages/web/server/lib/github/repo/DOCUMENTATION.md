# GitHub repository resolution

## Ownership

This folder parses Git remotes, applies the neighboring host-trust policy and
resolves the repository's parent/source network through Octokit. Git execution,
credentials and HTTP resource mapping remain owned by their existing modules.

## Invariants

- Remote input retains JavaScript string coercion. Missing or unreadable remotes
  return both fields as null; an untrusted host retains its remote URL.
- Network entries retain origin-first order and inherit the origin host.
  Parent/source duplicates are compared by normalized host, owner and name.
- The origin entry carries the name GitHub answers for the remote's repository.
  A renamed or transferred origin keeps the remote's name in `renamedFrom`, and
  has a one-entry network even when it is no fork; `isNetworkRepository`
  (`../mappers.js`) matches either name. PR status names its candidates the same
  way (`canonicalRepository`). `requested-repository.ts` selects the repository
  a read acts on: reads without a selector use the origin entry's canonical
  name, a selector naming the old remote resolves to it, and a linked item
  keeps its own repository.
- Metadata caching remains credential-scoped, bounded to 200 entries and fresh
  for 5 minutes. Clients without a cache identity do not reuse metadata.
- Strict reads reject malformed metadata and propagate provider failures.
  Best-effort reads suppress 403/404 and directory-resolution failures.

## Decisions

### Why a renamed repository takes GitHub's name and not the remote's

GitHub redirects a renamed repository's old name for Git and REST reads, so a
remote that still uses it keeps working. Search does not follow the redirect,
and every pull request names the new repository, so a network named after the
remote found none of its pull requests and refused their links. Matching by
GitHub's numeric repository id was the alternative; a pasted link carries only
owner and name, so it would cost a request per link.

### Why provider checks retain their original acceptance rules

Octokit supplies the repository response type; it does not replace the existing
runtime checks. Related-repository validation accepts boxed strings through its
string tag check, while cache-key normalization accepts only primitive strings.
Keeping both checks preserves malformed-response and best-effort behavior.

### Why repository types follow their owning boundaries

Parsed remotes have validated, required coordinates and URLs. Provider metadata
uses Octokit's response type without asserting that the strict validation
establishes a complete repository response. External errors retain their original
status comparisons through a property guard.
