// Sidebar marks of linked issues and a branch's pull request take the colour of their state, and keep it when the state changes.
import { execFileSync } from "node:child_process"
import { rmSync } from "node:fs"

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
const ISSUES = [["open-issue", 11, "open"], ["done-issue", 12, "completed"], ["dropped-issue", 13, "not_planned"]]
const link = (number) => ({ id: `acme/app#${number}`, kind: "issue", number, title: `Issue ${number}`, url: `${REPO}/issues/${number}`, linkedAt: 1 })
const record = (number, state) => ({
  key: `github|github.com|issue|acme/app#${number}`, item: { ...HOST, owner: "acme", repo: "app", number, kind: "issue" },
  state: { owner: "acme", repo: "app", number, title: `Issue ${number}`, state }, fetchedAt: Date.now(),
})

const pull = (state, head) => ({
  ...HOST, id: "acme/app#3", number: 3, project, title: "Keep the header still", body: "", url: `${REPO}/pull/3`,
  state, draft: false, base: "main", head, headSha: "b".repeat(40), author: user,
})

export const setup = async ({ net, state }, pullState, answers = {}) => {
  state.branchChats = {}
  const git = (...args) => execFileSync("git", ["-C", state.project, ...args], { stdio: "pipe" })
  git("config", "remote.origin.url", REMOTE.displayUrl)
  const answer = (match, body) => net.fault({ match, status: 200, body })
  await answer("/api/source-control/repository-context", repository)
  await answer("/api/source-control/binding", binding)
  await answer("/api/source-control/instances", { instances: [HOST] })
  await answer("/api/source-control/github/auth/status", { ...HOST, status: "connected", connected: true, user, accounts: [account] })
  await answer("/api/source-control/github/capabilities", capabilities)
  await answer("/api/tracked-items/interest", { states: ISSUES.map(([, number, value]) => record(number, value)) })
  for (const [branch] of ISSUES) await answer(`branch=${branch}`, { identity: HOST, project, branch, defaultBranch: "main", changeRequest: pullState ? pull(pullState, branch) : null, canMerge: false, ...answers })
  for (const [branch, number] of ISSUES) {
    const path = `${state.project}-${branch}`
    rmSync(path, { recursive: true, force: true })
    git("worktree", "prune")
    git("worktree", "add", "-B", branch, path)
    const made = await fetch(`http://127.0.0.1:${state.server}/api/session`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: `Chat ${branch}`, location: { directory: path }, metadata: { openchamber: { linked_issues: [link(number)] } } }),
    })
    if (!made.ok) throw new Error(`session ${made.status} ${await made.text()}`)
    state.branchChats[branch] = (await made.json()).data.id
  }
}

// The colour of each icon on the line of `text`: React paints an svg in the text colour, NSH a masked box.
const tints = (text) => `(()=>{
  const at=window.__kit.find(${JSON.stringify({ text })}).map(window.__kit.center)[0];if(!at)return null
  const found=new Map()
  const walk=(root)=>{for(const e of root.querySelectorAll("*")){
    if(e.shadowRoot)walk(e.shadowRoot)
    const r=e.getBoundingClientRect(),c=getComputedStyle(e),masked=c.maskImage!=="none"
    if(!(e.matches("svg")||masked)||r.width<8||r.width>18||Math.abs(r.y+r.height/2-at.cy)>8||r.right>300&&innerWidth>500)continue
    let shown=1;for(let n=e;n;n=n.parentElement??n.getRootNode().host)shown*=Number(getComputedStyle(n).opacity)
    if(shown>0.5)found.set(Math.round(r.x+r.width/2),masked?c.backgroundColor:c.color)
  }}
  walk(document);return [...found].sort((a,b)=>a[0]-b[0]).map(([,colour])=>colour)})()`
const colours = async (side, note, named = (branch) => branch) => { for (const [branch] of ISSUES) note(branch, await side.evaluate(tints(named(branch)))) }
const shown = async (side, wait) => {
  for (const [branch] of ISSUES) await side.waitText(branch, { timeoutMs: 40_000 })
  await wait(6000)
}

export const scenarios = [{ name: "issue tints", height: 1100, setup: (context) => setup(context), run: async (side, { note, shot, wait }) => {
  await shown(side, wait)
  await colours(side, note)
  await shot("issues")
} }, ...["open", "merged"].map((state) => ({ name: `${state} pull tint`, height: 1100, setup: (context) => setup(context, state), run: async (side, { note, shot, wait, net }) => {
  await shown(side, wait)
  await colours(side, note)
  note("asked", (await net.log()).filter((entry) => /pr\/status/.test(JSON.stringify(entry))).length)
  await shot("branches")
} })), { name: "phone issue tints", touch: true, width: 390, height: 1400, setup: (context) => setup(context), run: async (side, { note, shot, wait }) => {
  await wait(4000)
  await side.click({ label: "Open sessions and projects" })
  await shown(side, wait)
  await colours(side, note, (branch) => `Chat ${branch}`)
  await shot("phone issues")
} }]
