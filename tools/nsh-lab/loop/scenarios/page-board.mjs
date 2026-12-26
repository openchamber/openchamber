// Issues and PRs drawn as page DOM (`?page-dom=board`) with real pull requests and issues, against React; `engine` plays the same with the layer off.
const HOST = { provider: "github", instance: "github.com" }, REPO = "https://github.com/acme/app"
const REMOTE = { displayUrl: `${REPO}.git`, fingerprint: "f".repeat(64) }
const user = { ...HOST, id: "7", username: "octo", name: "Octo" }
const account = { id: "cred", credentialId: "cred", credentialRevision: 1, providerUserId: "7", providerUserStatus: "available", user, current: true, source: "pat", status: "valid", usable: true }
const repository = { supported: true, repositoryId: "repo_c", configRevision: "cfg", bare: false, remotes: [{ name: "origin", fetch: REMOTE, push: REMOTE }] }
const binding = { repository, revision: 1, binding: { repositoryId: "repo_c", configRevision: "cfg", revision: 1, state: "bound", auxiliary: [], remotes: [],
  providers: [{ ...HOST, accountId: "cred", primaryRemote: "origin", readiness: "ready", endpoint: REMOTE, repository: { owner: "acme", name: "app" } }] } }
const capabilities = { identity: HOST, authentication: true, authenticationMethods: ["pat"], multipleAccounts: true, projects: true, issues: true,
  changeRequests: true, draftChangeRequests: true, draftConversion: true, mergeChangeRequests: true, mergeMethods: ["squash"], ci: true }
const TITLES = ["Keep the header still", "Retry stops after a cancel", "Sidebar forgets its width", "Dark theme: links are hard to read", "Terminal cuts the last line"]
const BODY = "Keeps the actions visible.\n\n- one `code`\n- two\n\n```ts\nconst still = true\n```\n"
const HEADS = { issue: null, pull: { head: "feature", base: "main", headSha: "b".repeat(40), headRepo: null } }
const item = (kind, number) => ({ provider: "github", kind, number, title: `${TITLES[number % 5]} (${number})`, body: BODY, bodyTruncated: false, url: `${REPO}/${kind}/${number}`, state: "open", draft: number % 4 === 0,
  author: { login: "octo" }, labels: number % 2 ? [{ name: "bug", color: "d73a4a" }] : [{ name: "enhancement", color: "a2eeef" }], commentCount: number % 3, createdAt: "2026-01-02T10:00:00Z", updatedAt: "2026-01-03T10:00:00Z",
  sourceRepo: { owner: "acme", repo: "app", source: "origin" }, ...HEADS[kind] })
const items = Array.from({ length: 40 }, (_, at) => item(at % 2 ? "pull" : "issue", at + 1))
const detail = { connected: true, detail: { number: 2, body: BODY, writeAccess: true, branchWriteAccess: true, commentTotal: 0, comments: [],
  pull: { reviewDecision: null, reviewers: [], additions: 2, deletions: 1, changedFiles: 1, commits: [], commitTotal: 1 } } }
const setup = async ({ net }) => {
  const answer = (match, body) => net.fault({ match, status: 200, body })
  await answer("/api/source-control/repository-context", repository)
  await answer("/api/source-control/binding", binding)
  await answer("/api/source-control/instances", { instances: [HOST] })
  await answer("/api/source-control/github/auth/status", { ...HOST, status: "connected", connected: true, user, accounts: [account] })
  await answer("/api/source-control/github/capabilities", capabilities)
  await answer("/api/source-control/github/references/detail", detail)
  await answer("/api/source-control/github/references", { connected: true, repo: { owner: "acme", repo: "app", url: REPO }, items, cursor: null, hasMore: false, total: items.length })
}
const PARTS = `(() => { const all = (r) => [...r.querySelectorAll("*")].flatMap((e) => [e, ...(e.shadowRoot ? all(e.shadowRoot) : [])]); return all(document).filter((e) => e.closest?.(".pg")).length })()`
const words = async (side, from) => (await side.texts()).filter(({ box }) => box.x >= from && box.y > 0 && box.y < 840).map(({ text }) => text.trim().replace(/\s+/g, " ")).filter((text) => /\(\d+\)$/.test(text))
const shows = async (side, looked) => { const all = (await side.texts()).map(({ text }) => text.trim()).join(" ").replace(/\s+/g, " "); return looked.filter((word) => all.includes(word)) }
const DETAIL = ["Keeps the actions visible.", "const still = true", "Approve", "Squash and merge", "bug"]

const run = (surface, phone) => async (side, { note, shot, wait, kind }) => {
  await wait(5000)
  if (phone) { await side.click({ label: "Open sessions and projects" }); await wait(1500); await side.click({ label: "More" }); await wait(1000) }
  await side.click({ text: "Issues and PRs" }); await side.waitText("(1)", { timeoutMs: 30_000 }); await wait(2000)
  if (kind !== "react") {
    const parts = await side.evaluate(PARTS), lacks = await side.evaluate("[...(window.__pageLacks ?? [])]")
    console.log(`${parts} parts on the page, lacks ${JSON.stringify(lacks)}`)
    if ((parts > 60) !== (surface === "board")) throw Error(`${parts} parts on the page with page-dom=${surface}`)
  }
  note("issues", [...new Set(await words(side, 0))]); await shot("issues")
  await side.wheel({ x: phone ? 200 : 480, y: 500 }, { y: 400 }); await wait(1000); note("scrolled", [...new Set(await words(side, 0))].length > 3); await shot("scrolled")
  await side.click({ label: "Pull requests" }); await wait(2000); note("pull requests", [...new Set(await words(side, 0))]); await shot("pulls")
  const row = (await side.texts()).filter(({ text, box }) => text.trim().endsWith("(2)") && box.y > 0)[0].box
  await side.click({ x: row.x + 20, y: row.y + row.h / 2 }); await side.waitText("Keeps the actions visible.", { timeoutMs: 20_000 }); await wait(2500)
  note("one pull request", await shows(side, DETAIL)); await shot("pull request")
}
export const scenarios = [["page", "board"], ["engine", "none"]].flatMap(([by, surface]) => [false, true].map((phone) => ({
  name: `${phone ? "phone" : "desktop"} ${by}`, theme: "dark", width: phone ? 390 : 1454, height: phone ? 844 : 841, touch: phone, setup, expectedConsole: () => true,
  query: ({ sessions }) => `?session=${sessions.main}&page-dom=${surface}`, run: run(surface, phone),
})))
