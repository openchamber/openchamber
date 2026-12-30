# Publishing a security advisory

Draft privately. A request to create a GitHub draft covers the private POST. Requesting a CVE and publishing each need explicit approval because they register or disclose the vulnerability externally. One instruction can authorize both. Keep credentials and private reporter data out of the advisory.

1. **Draft.** `gh api -X POST repos/openchamber/openchamber/security-advisories --input advisory.json`, with `summary`, `description`, `severity` (or `cvss_vector_string`), `credits` (`[{"login": "<reporter>", "type": "finder"}]`) and `vulnerabilities`: `[{"package": {"ecosystem": "npm", "name": "@openchamber/web"}, "vulnerable_version_range": "< X.Y.Z", "patched_versions": "X.Y.Z"}]`.
2. **Request a CVE**, before publishing: `gh api -X POST repos/openchamber/openchamber/security-advisories/<GHSA-id>/cve`.
3. **Publish**: `gh api -X PATCH repos/openchamber/openchamber/security-advisories/<GHSA-id> -f state=published`.

The repository enforces `.github/VULNERABILITY_REPORT.yml` on advisories: the description needs a `### ` section for each required field of that form, under its exact label (`What does the attacker start with?`, `Where does it reproduce?`, `OpenChamber version`, `Summary`, `Proof of concept`, `Impact`), or the API answers HTTP 422. Patches and Workarounds sections can follow.

Confirm the first patched release in the tagged code. After a rebase the hash may change; `git log --oneline --grep='<fix subject>' <tag>` finds candidates. A matching subject alone can miss a revert or identify another patch.
