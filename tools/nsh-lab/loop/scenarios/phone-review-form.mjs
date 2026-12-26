// Phone: Git panel > Pull request scope > the Review popup with two unsent comments.
const user = { provider: "github", instance: "github.com", id: "7", username: "octocat", name: "The Octocat" }
const endpoint = { displayUrl: "https://github.com/team/project", fingerprint: "fetch" }
const AT = "2026-12-20T09:00:00Z"
const pr = { provider: "github", instance: "github.com", id: "9", number: 42, title: "Retry fires after cancel", url: "https://github.com/team/project/pull/42", state: "open", draft: false, base: "main", head: "retry", headSha: "a".repeat(40), createdAt: AT, updatedAt: AT, author: user,
  project: { provider: "github", instance: "github.com", id: "1", owner: "team", name: "project", url: "https://github.com/team/project" } }
const PATCH = "diff --git a/retry.ts b/retry.ts\nindex 1111111..2222222 100644\n--- a/retry.ts\n+++ b/retry.ts\n@@ -1,2 +1,2 @@\n-const a = 1\n+const a = 2\n const b = 3\n"
const comment = (id) => ({ id, path: "retry.ts", side: "new", line: 1, startLine: null, body: "Note " + id, author: { login: "octocat" } })
const setup = async ({ net }) => {
  const get = (match, body, extra = {}) => net.fault({ match, method: "GET", status: 200, body, ...extra })
  await get("/api/source-control/instances", { instances: [{ provider: "github", instance: "github.com" }] })
  await get("/api/source-control/github/auth/status", { provider: "github", instance: "github.com", connected: true, status: "connected", user, accounts: [{ id: "github.com#7", credentialId: "github.com#7", credentialRevision: 1, providerUserId: "7", providerUserStatus: "available", source: "oauth", scope: "repo", user, current: true, status: "valid" }] })
  await get("/api/source-control/binding?", { status: "bound", revision: 4,
    repository: { supported: true, repositoryId: "repo", configRevision: "config", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] },
    binding: { repositoryId: "repo", configRevision: "config", revision: 4, state: "bound", remotes: [], auxiliary: [], providers: [{ provider: "github", instance: "github.com", accountId: "github.com#7", primaryRemote: "origin", readiness: "ready", endpoint }] } })
  await get("/github/pulls/list", { items: [pr], page: 1, hasMore: false })
  await get("/github/pr/review/state", { connected: true, viewerIsAuthor: false, headSha: pr.headSha, draft: { id: "d", body: "", comments: [comment("c1"), comment("c2")] }, threads: [], truncated: false })
  await get("/api/walkthrough/pr-diff", PATCH, { headers: { "content-type": "text/plain" } })
}
const READ = `(() => { const out = { buttons: {}, field: null, focus: null }; const r = (n) => Math.round(n * 100) / 100; const box = (e) => { const b = e.getBoundingClientRect(); return [r(b.x), r(b.y), r(b.width), r(b.height)] };
  const all = []; const walk = (n) => { for (const e of n.querySelectorAll("*")) { all.push(e); if (e.shadowRoot) walk(e.shadowRoot) } }; walk(document);
  let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; out.focus = a ? [a.tagName, a.getAttribute("aria-label")] : null;
  for (const e of all) { if (!e.matches("button,[role=button]")) continue; const t = (e.getAttribute("aria-label") || e.textContent || "").trim(); if (/^(Review · 2|Discard review|Request changes|Approve|Send 2 comments)$/.test(t) && e.getBoundingClientRect().width) out.buttons[t] = box(e) }
  const f = all.find((e) => e.matches("textarea") && /summary|review|comment/i.test((e.placeholder || "") + (e.getAttribute("aria-label") || "")) && e.getBoundingClientRect().width > 200);
  if (f) { out.field = []; for (let p = f, i = 0; p && i < 6; i++, p = p.parentElement ?? p.getRootNode().host) { const s = getComputedStyle(p); out.field.push([p.tagName, ...box(p), s.backgroundColor, s.borderTopWidth]) } }
  return out })()`

const run = async (side, { note, shot, state, wait }) => {
  await wait(3000)
  await side.open(state, "?session=" + state.sessions.main); await wait(4000)
  await side.click({ labelPrefix: "Open workspace panel" }); await wait(2000)
  await side.click({ label: "Git" }); await wait(2500)
  await side.click({ label: "Select change mode" }); await wait(1000)
  const mode = (await side.texts()).filter(({ text }) => /pull request/i.test(text)).at(-1)
  await side.click({ x: mode.box.x + 8, y: mode.box.y + 8 }); await wait(3000)
  await side.click({ label: "Select pull request" }); await wait(2000); await shot("picker")
  const row = (await side.texts()).filter(({ text }) => text.includes("Retry fires after cancel")).at(-1)
  await side.click({ x: row.box.x + 8, y: row.box.y + row.box.h / 2 }); await wait(3500); await shot("picked")
  await side.click({ label: "Review · 2" }); await wait(1500)
  const got = await side.evaluate(READ); await shot("form")
  for (const name of ["Discard review", "Request changes", "Approve", "Send 2 comments"]) note(name + " box", got.buttons[name]?.map(Math.round))
  note("field size", got.field?.find((box) => box[4] === 112)?.slice(1, 5).map(Math.round))
  note("focused", got.focus?.[1])
}
export const scenarios = ["dark", "light"].map((theme) => ({ name: "phone-" + theme, theme, width: 390, touch: true, setup, run }))
