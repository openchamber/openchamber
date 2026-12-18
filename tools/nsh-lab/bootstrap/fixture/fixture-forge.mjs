import { createReadStream, existsSync, readFileSync } from "node:fs"
import { pipeline } from "node:stream"
import { join } from "node:path"

// The private Issues and PRs stand serves Gitea's wire format on loopback.
// OpenChamber still discovers, binds, and reads it through its real provider.
const owner = "fixture-team"
const repo = "relay-desk"
const repositoryPath = `/${owner}/${repo}`
const user = { id: 7, login: "mira", full_name: "Mira Chen" }
const labels = [
  { id: 1, name: "bug", color: "d73a4a" },
  { id: 2, name: "sidebar", color: "4078c0" },
]

export const fixtureForgeOrigin = (port) => `http://127.0.0.1:${port}`
export const fixtureForgeRemote = (port) => `${fixtureForgeOrigin(port)}${repositoryPath}.git`
export const fixtureForgeToken = "fixture-only"
export const isFixtureForgeOrigin = (origin) => /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)

// Dumb HTTP reads the bare fixture repo's published refs, packs and objects.
export function serveFixtureGit(request, response, gitDirectory) {
  const prefix = `${repositoryPath}.git/`
  if (request.method !== "GET" || !request.url?.startsWith(prefix)) return false
  const file = new URL(request.url, "http://localhost").pathname.slice(prefix.length)
  if (!/^(?:HEAD|info\/refs|objects\/(?:info\/packs|[a-f0-9]{2}\/[a-f0-9]{38}|pack\/pack-[a-f0-9]{40}\.(?:idx|pack)))$/.test(file)) return false
  const stream = createReadStream(join(gitDirectory, file))
  stream.once("error", () => { if (!response.headersSent) response.writeHead(404).end() })
  stream.once("open", () => {
    response.writeHead(200, { "content-type": "application/octet-stream" })
    pipeline(stream, response, () => {})
  })
  return true
}

const rows = [
  { number: 48, title: "Retain unread counts after reconnect", state: "open", body: "Keep the badge in sync after an offline refresh.", labels: [labels[0]] },
  { number: 49, title: "Show empty filters in the inbox", state: "open", body: "Keep the selected filter visible when it has no results.", labels: [labels[1]] },
  { number: 41, title: "Keep the inbox selection after refresh", state: "open", body: "Refresh the inbox and keep the conversation selected.", labels },
  { number: 42, title: "Restore the unread badge after undo", state: "closed", body: "Undo marking a conversation as read and restore its badge.", labels: [labels[0]] },
  { number: 43, title: "Move inbox filters into the sidebar", state: "open", body: "Keep inbox filters visible beside the conversation list.", labels: [labels[1]], branch: "inbox-filters" },
  { number: 44, title: "Simplify archived conversation sorting", state: "closed", body: "Sort the archive by the time each conversation was archived.", labels: [labels[1]], branch: "archive-sort" },
]

export const fixtureWatchPulls = [
  { number: 45, title: "Keep the inbox filter on refresh", branch: "parity-checks-pending", checks: "pending" },
  { number: 46, title: "Report the retry regression", branch: "parity-checks-failed", checks: "failure" },
  { number: 47, title: "Preserve selected labels", branch: "parity-checks-passed", checks: "success" },
]

export function serveFixtureForge(request, response, gitDirectory) {
  const origin = fixtureForgeOrigin(request.socket.localPort)
  const { pathname, searchParams } = new URL(request.url, origin)
  if (request.method !== "GET" || !pathname.startsWith("/api/v1/")) return false

  const url = `${origin}${repositoryPath}`
  const repository = {
    id: 17, name: repo, owner: { login: owner }, html_url: url,
    clone_url: `${url}.git`, default_branch: "main", permissions: { push: false },
  }
  const heads = new Map(fixtureWatchPulls.flatMap(({ branch }) => {
    const ref = join(gitDirectory, "refs/heads", branch)
    return existsSync(ref) ? [[branch, readFileSync(ref, "utf8").trim()]] : []
  }))
  const items = [...rows, ...fixtureWatchPulls.map(({ checks, ...pull }) => ({
    ...pull, state: "open", body: "A local fixture for change request status.", labels: [],
  }))].map(({ branch, ...item }) => ({
    ...item,
    html_url: `${url}/${branch ? "pulls" : "issues"}/${item.number}`,
    created_at: "2026-01-05T10:00:00Z",
    updated_at: "2026-01-05T11:00:00Z",
    user,
    ...(branch ? {
      pull_request: { merged: false },
      merged: false,
      base: { ref: "main", repo: repository },
      head: { ref: branch, repo: repository, sha: heads.get(branch) },
    } : { assignees: [user] }),
  }))

  const path = pathname.slice("/api/v1".length)
  const resource = path.startsWith(`/repos${repositoryPath}/`) ? path.slice(`/repos${repositoryPath}/`.length) : null
  let body
  if (path === "/version") body = { version: "1.27.3" }
  else if (path === "/user") body = user
  else if (path === `/repos${repositoryPath}`) body = repository
  else if (resource === "labels") body = labels
  else if (resource === "assignees") body = [user]
  else if (resource === "branches") body = ["main", ...heads.keys()].map((name) => ({ name }))
  else if (resource === "issues" || resource === "pulls") {
    const pulls = resource === "pulls" || searchParams.get("type") === "pulls"
    const state = searchParams.get("state") ?? "open"
    const query = searchParams.get("q")?.toLowerCase() ?? ""
    const wantedLabels = searchParams.get("labels")?.split(",") ?? []
    const page = Number(searchParams.get("page") ?? 1)
    const limit = Number(searchParams.get("limit") ?? 50)
    body = items.filter((item) => Boolean(item.pull_request) === pulls
      && (state === "all" || state === item.state)
      && `${item.title} ${item.body}`.toLowerCase().includes(query)
      && wantedLabels.every((name) => item.labels.some((label) => label.name === name))
      && (!searchParams.has("assigned_by") || item.assignees?.some((person) => person.login === searchParams.get("assigned_by")))
      && (!searchParams.has("created_by") || item.user.login === searchParams.get("created_by")))
      .slice((page - 1) * limit, page * limit)
  } else {
    const diffNumber = /^pulls\/(\d+)\.diff$/.exec(resource ?? "")?.[1]
    if (diffNumber) {
      const diffItem = items.find((entry) => entry.number === Number(diffNumber) && entry.pull_request)
      if (diffItem) {
        response.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("")
        return true
      }
    }
    const sha = /^commits\/([a-f0-9]{40})\/status$/.exec(resource ?? "")?.[1]
    const check = sha && fixtureWatchPulls.find(({ branch }) => heads.get(branch) === sha)?.checks
    if (check) body = { state: check, statuses: [{ id: 1, status: check, context: "Fixture CI" }] }
    const branch = /^pulls\/main\/([a-z0-9-]+)$/.exec(resource ?? "")?.[1]
    if (branch) body = items.find((item) => item.state === "open" && item.head?.ref === branch)
    const match = resource?.match(/^(issues|pulls)\/(\d+)(?:\/(comments|timeline|reviews|commits|files))?$/)
    const item = match && items.find((entry) => entry.number === Number(match[2]))
    if (item && (match[1] === "issues" || item.pull_request)) {
      if (!match[3]) body = item
      else if (["comments", "timeline"].includes(match[3]) || item.pull_request) body = []
    }
  }
  if (body === undefined) return false
  response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body))
  return true
}
