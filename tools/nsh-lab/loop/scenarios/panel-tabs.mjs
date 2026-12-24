// The Pull requests panel: the branch's pull request, a reply kept through a refresh, and a Linear link that opens as its own tab.
// On a phone the same link moves the Source Board to that item.
import { execFileSync } from "node:child_process"

const ITEM = "https://linear.app/acme/issue/APP-42/align"
const HOST = { provider: "github", instance: "github.com" }
const REPO = "https://github.com/acme/app"
const REMOTE = { displayUrl: `${REPO}.git`, fingerprint: "f".repeat(64) }
const project = { ...HOST, id: "acme/app", owner: "acme", name: "app", url: REPO }
const user = { ...HOST, id: "7", username: "octo", name: "Octo" }
const account = { id: "cred", credentialId: "cred", credentialRevision: 1, providerUserId: "7", providerUserStatus: "available", user, current: true, source: "pat", status: "valid", usable: true }
const repository = { supported: true, repositoryId: "repo_c", configRevision: "cfg", bare: false, remotes: [{ name: "origin", fetch: REMOTE, push: REMOTE }] }
const binding = { repository, revision: 1, binding: {
  repositoryId: "repo_c", configRevision: "cfg", revision: 1, state: "bound", auxiliary: [], remotes: [],
  providers: [{ ...HOST, accountId: "cred", primaryRemote: "origin", readiness: "ready", endpoint: REMOTE, repository: { owner: "acme", name: "app" } }],
} }
const capabilities = {
  identity: HOST, authentication: true, authenticationMethods: ["pat"], multipleAccounts: true, projects: true, issues: true,
  changeRequests: true, draftChangeRequests: true, draftConversion: true, mergeChangeRequests: true, mergeMethods: ["squash"], ci: true,
}
const BODY = `Keeps the actions visible. See [the header task](${ITEM}).`
const pull = (title) => ({
  ...HOST, id: "acme/app#3", number: 3, project, title, body: BODY, url: `${REPO}/pull/3`,
  state: "open", draft: false, base: "main", head: "feature", headSha: "b".repeat(40), author: user,
})
const listedOf = (body) => ({
  provider: "github", kind: "pull", number: 3, title: "Keep the header still", body, bodyTruncated: false, url: `${REPO}/pull/3`, state: "open", draft: false,
  author: { login: "octo" }, labels: [], commentCount: 0, createdAt: null, updatedAt: null, sourceRepo: { owner: "acme", repo: "app", source: "origin" },
  head: "feature", base: "main", headSha: "b".repeat(40), headRepo: null,
})
const detailOf = (body) => ({ connected: true, detail: {
  number: 3, body, writeAccess: true, branchWriteAccess: true, comments: [], commentTotal: 0,
  pull: { reviewDecision: null, reviewers: [], additions: 2, deletions: 1, changedFiles: 1, commits: [], commitTotal: 1 },
} })
const status = (title) => ({ identity: HOST, project, branch: "feature", defaultBranch: "main", changeRequest: pull(title), canMerge: true })
const answer = (net, match, body, extra) => net.fault({ match, status: 200, body, ...extra })

const setup = async ({ net, state }, { body = BODY, items = [] } = {}) => {
  const git = (...args) => execFileSync("git", ["-C", state.project, ...args], { stdio: "pipe" })
  git("checkout", "-q", "-B", "feature")
  git("config", "remote.origin.url", REMOTE.displayUrl)
  git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*")
  for (const branch of ["main", "feature"]) git("update-ref", `refs/remotes/origin/${branch}`, "HEAD")
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main")
  git("branch", "-q", "--set-upstream-to=origin/feature")
  await answer(net, "/api/source-control/repository-context", repository)
  await answer(net, "/api/source-control/binding", binding)
  await answer(net, "/api/source-control/instances", { instances: [HOST] })
  await answer(net, "/api/source-control/github/auth/status", { ...HOST, status: "connected", connected: true, user, accounts: [account] })
  await answer(net, "/api/source-control/github/capabilities", capabilities)
  await answer(net, "/api/source-control/github/references/detail", detailOf(body))
  await answer(net, "/api/source-control/github/references", { connected: true, repo: { owner: "acme", repo: "app", url: REPO }, items, cursor: null, hasMore: false, total: items.length })
  await answer(net, "/api/tracker/linear/auth/status", { connected: true, account: { id: "a", name: "Ada", current: true }, accounts: [] })
  await answer(net, "/api/tracker/linear/states", { connected: true, states: [] })
  await answer(net, "/api/tracker/linear/items/get", { connected: true, item: {
    provider: "linear", id: "APP-42", identifier: "APP-42", url: ITEM, title: "Align the header",
    state: { id: "s", name: "In Progress", category: "in-progress" }, description: "Match every layout.", comments: [],
  } })
}
const lateStatus = (net, title) => answer(net, "/api/source-control/github/pr/status", status(title))

const TITLE = "Keep the header still"
const RENAMED = "Keep the header still on scroll"
const DRAFT = "Half a reply"
const texts = async (side) => (await side.texts()).map(({ text }) => text.trim()).join(" ").replace(/\s+/g, " ")
const shows = async (side, words) => { const all = await texts(side); return words.filter((word) => all.includes(word)) }
const FIELD = { sel: "[role=textbox][aria-label=Comment]" }
const value = `(()=>{const e=window.__kit.find(${JSON.stringify(FIELD)}).at(-1);const v=e?.cmView?.view??e?.cmTile?.view;return v?v.state.doc.toString():(e?.value??e?.innerText??null)})()`

export const scenarios = [{ name: "panel-tabs", setup: async (context) => { await setup(context); await lateStatus(context.net, TITLE) }, run: async (side, context) => {
  const { note, shot, wait, net } = context
  await side.wait({ label: "Tracker" }, { timeoutMs: 30_000 })
  await side.click({ label: "Tracker" })
  await side.waitText(TITLE, { timeoutMs: 30_000 }); await wait(2500)
  note("the branch's pull request", await shows(side, [TITLE, "#3", "octo", "feature", "main", "Keeps the actions visible.", "Approve", "Request changes", "Squash and merge"]))
  await shot("pull request")
  await side.click(FIELD); await side.type(DRAFT); await wait(500)
  note("typed", await side.evaluate(value))
  await net.clear(); await setup(context); await lateStatus(net, RENAMED)
  await side.click({ label: "Refresh" })
  await side.waitText(RENAMED, { timeoutMs: 30_000 }); await wait(1500)
  note("the reply survives a refresh", await side.evaluate(value))
  await shot("refreshed")
  await side.click({ text: "the header task" })
  await side.waitText("Match every layout.", { timeoutMs: 30_000 }); await wait(1500)
  note("the Linear item in its own tab", await shows(side, ["APP-42", "Align the header", "In Progress", "Match every layout."]))
  note("the state's colour", await side.evaluate(`(()=>{let c;const walk=(n)=>{for(const e of n.querySelectorAll("*")){if(e.shadowRoot)walk(e.shadowRoot);if(e.textContent.trim()==="In Progress")c=getComputedStyle(e).color}};walk(document);return c})()`))
  await shot("tracker item")
} }, {
  name: "phone board link",
  touch: true, width: 390, height: 844,
  setup: async (context) => {
    const body = `[APP-42](${ITEM}) has the details.`
    await setup(context, { body, items: [listedOf(body)] })
    await lateStatus(context.net, TITLE)
  },
  run: async (side, { note, shot, wait }) => {
    await wait(4000)
    await side.click({ label: "Open sessions and projects" }); await wait(1500)
    await side.click({ label: "More" }); await wait(1000)
    await side.click({ text: "Issues and PRs" }); await wait(3000)
    await side.click({ label: "Pull requests" })
    await side.waitText(TITLE, { timeoutMs: 30_000 }); await wait(500)
    await side.click({ text: TITLE })
    await side.waitText("has the details.", { timeoutMs: 30_000 }); await wait(1000)
    await side.click({ text: "APP-42" })
    await side.waitText("Match every layout.", { timeoutMs: 30_000 }); await wait(1500)
    note("the board shows the Linear item", await shows(side, ["Align the header", "In Progress", "Match every layout."]))
    await shot("board item")
  },
}]
