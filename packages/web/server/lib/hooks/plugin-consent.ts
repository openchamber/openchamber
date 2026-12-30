import { SENSITIVE_HOOK_TEXT, SHELL_LOCATION_VARIABLES } from './plugin-contract.js';
import { inspectLocalRead, READ_TARGET_OVERRIDE } from './read-scope.js';

export const HOOK_CONSENT_SETUP = String.raw`    const sessionGrants = new Map()
    const pendingApprovals = new Set()
    const scopedShellCalls = new Set()
    const targetOverride = ${READ_TARGET_OVERRIDE}
    const inspectRead = ${inspectLocalRead.toString()}
    const shellLocation = ${JSON.stringify(SHELL_LOCATION_VARIABLES)}.map(name => [name, process.env[name]])
    const redirected = env => !env?.PATH || shellLocation.some(([name, original]) => env[name] !== original) || Object.keys(env).some(name => {
      if (name === "GIT_CONFIG_NOSYSTEM" || (name === "GIT_CONFIG_GLOBAL" && env[name] === "/dev/null")) return false
      return targetOverride.test(name)
    })
    const fixedLocation = async () => {
      try {
        const tools = await ctx.tool.list()
        return !ctx.location?.workspaceID && Array.isArray(tools) && tools.length > 0 &&
          !tools.some(tool => tool.id === "cd" || tool.name === "cd")
      } catch { return false }
    }
    let shellGuard
    const guardShellReads = async () => {
      if (!ctx.shell?.hook || process.platform === "win32" || redirected(process.env)) return false
      try {
        shellGuard ??= ctx.shell.hook("create.before", async invocation => {
          const calls = [...scopedShellCalls].filter(call => call.command === invocation.command)
          if (!calls.length) return
          const valid = await Promise.all(calls.map(call =>
            invocation.cwd === call.directory && !redirected(invocation.env) && call.validate(invocation.env)))
          const invalid = calls.filter((call, index) => !valid[index] || !scopedShellCalls.has(call) || !call.current() ||
            invocation.cwd !== call.directory || invocation.command !== call.command || redirected(invocation.env))
          for (const call of invalid) {
            call.grant = undefined
            sessionGrants.get(call.sessionID)?.delete(call.key)
          }
          if (invalid.length) throw new Error("Shell target changed after approval.")
          for (const call of calls) {
            call.grant?.()
            call.grant = undefined
          }
        })
        return Boolean(await shellGuard)
      } catch { return false }
    }
    const finishShellRead = (sessionID, id) => {
      for (const call of scopedShellCalls) {
        if (call.sessionID === sessionID && (id === undefined || call.id === id)) scopedShellCalls.delete(call)
      }
    }
    let approvalOwner
    const syncApprovalOwner = (callback) => {
      if (approvalOwner && (callback?.url !== approvalOwner.url || callback?.token !== approvalOwner.token)) {
        sessionGrants.clear()
        for (const call of pendingApprovals) call.invalid = true
      }
      approvalOwner = callback
    }
    const endHookApprovals = (sessionID, ended) => {
      finishShellRead(sessionID)
      if (ended) sessionGrants.delete(sessionID)
      for (const call of pendingApprovals) if (call.sessionID === sessionID) call.invalid = true
    }
    const sensitiveApproval = ${SENSITIVE_HOOK_TEXT}
    const approvalText = (value) => typeof value === "string"
      ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,
          char => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"))
      : ""
    const approvalPath = input => input?.filePath || input?.file_path || input?.path
    const approvalSummary = (tool, input, reason, directory) => {
      const name = tool.toLowerCase()
      const path = approvalPath(input)
      let target = path || input?.url || input?.query || input?.pattern || input?.command
      if (name === "bash" || name === "shell") {
        const cwd = input?.workdir || input?.cwd || input?.workingDirectory || directory
        target = [input?.command, cwd].filter(Boolean).join(" · ")
      }
      if (name === "glob" || name === "grep") target = [input?.pattern, input?.include, path].filter(Boolean).join(" · ")
      if (name === "apply_patch") {
        const patch = input?.patchText ?? input?.patch
        if (typeof patch === "string") target = Array.from(patch.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm), m => m[1]).join(", ")
      }
      const legacy = " Approve once or enter “onaylıyorum” in the approval form."
      const why = typeof reason === "string" && reason.endsWith(legacy) ? reason.slice(0, -legacy.length) : reason
      let text = approvalText(why).trim()
      if (text.startsWith("{") || text.startsWith("[")) {
        try {
          const parsed = JSON.parse(text)
          text = approvalText(parsed?.reason || parsed?.message)
        } catch {}
      }
      return {
        target: approvalText(target),
        reason: text.length > 180 ? text.slice(0, 177) + "…" : text,
      }
    }
    const requestHookApproval = async (event, input, call, blocked, callback, originalInput) => {
      const { sessionID, id, tool, directory, agent, codemode } = call
      const { reason, policy } = blocked
      const forms = ctx.session?.form
      if (!forms?.create || !forms.get || !forms.cancel || !sessionID || !id) return null
      const scope = JSON.stringify({ directory, tool, input, reason })
      if (!directory || !tool || input === undefined || scope.length > 8000 || sensitiveApproval.test(scope)) return null
      const workspaceID = ctx.location?.workspaceID
      const current = () => {
        const active = activeHooksCallback()
        return active && active.url === callback.url && active.token === callback.token && !call.invalid &&
          event.sessionID === sessionID && event.id === id && event.tool === tool && hooksDirectory() === directory &&
          ctx.location?.workspaceID === workspaceID && event.agent === agent && event.codemode === codemode &&
          JSON.stringify(event.input) === originalInput && JSON.stringify({ directory, tool, input, reason }) === scope
      }
      const { createHash } = await import("node:crypto")
      const shell = /^(shell|bash)$/i.test(tool)
      const validPolicy = typeof policy === "string" && /^[a-f0-9]{64}$/.test(policy)
      const fixed = (validPolicy || shell) && await fixedLocation()
      const verified = validPolicy && fixed
      const candidate = blocked.readScope
      const matchesRead = () => {
        if (input !== event.input || !candidate?.target || candidate.target !== approvalText(candidate.target)
          || sensitiveApproval.test(candidate.target)) return false
        if (shell && ["pull-request", "workflow"].includes(candidate.kind)) {
          return verified && /^[a-zA-Z0-9][\w-]*\/[\w][\w.-]*$/.test(candidate.target)
            && Number.isSafeInteger(candidate.number) && candidate.number > 0
        }
        if (candidate.target !== directory || !candidate.binding?.root || !candidate.binding.version) return false
        if (shell) return ["git-diff", "git-log", "git-status"].includes(candidate.kind)
        return tool === "read" && candidate.kind === "source"
      }
      const guarded = matchesRead() && (!shell || await guardShellReads())
      const readScope = verified && guarded ? candidate : undefined
      if (!current()) return null
      const file = tool === "read" ? approvalPath(input) : shell && candidate?.binding ? input.command.split(" -- ")[1] : undefined
      const exactFile = tool === "read" && typeof file === "string" && !candidate?.binding
      const inspect = async env => {
        const [fs, path, { execFile }] = await Promise.all([import("node:fs/promises"), import("node:path"), import("node:child_process")])
        return inspectRead({ fs, path, execFile, createHash }, directory, exactFile ? "exact" : candidate.kind, file, env)
      }
      const binding = exactFile ? await inspect(process.env) : candidate?.binding
      if (exactFile && !binding) return null
      const decision = readScope ? "session-read" : verified && !shell && (!exactFile || binding.version) ? "session" : undefined
      const identity = readScope
        ? [decision, directory, tool, input.workdir ?? directory, readScope.kind, readScope.target, binding?.root, reason]
        : [scope, originalInput, binding]
      const key = createHash("sha256").update(JSON.stringify([identity, agent, codemode, policy])).digest("hex")
      if (!current()) return null
      const validate = async (env = process.env) => {
        if (fixed && !await fixedLocation()) return false
        if (!readScope && !binding) return true
        if (shell && redirected(env)) return false
        if (!binding) return true
        const now = await inspect(env)
        return now?.root === binding.root && now.version === binding.version
      }
      const grant = () => {
        const grants = sessionGrants.get(sessionID) ?? new Set()
        grants.add(key)
        sessionGrants.set(sessionID, grants)
      }
      const apply = remember => {
        if (shell && guarded) {
          scopedShellCalls.add({ sessionID, id, directory, command: input.command, validate, current, key,
            grant: binding && remember ? grant : undefined })
          if (binding) return
        }
        if (remember) grant()
      }
      const approvedCall = remember => ({
        current, validate, apply: () => apply(remember),
        revoke: () => sessionGrants.get(sessionID)?.delete(key),
      })
      if (decision && sessionGrants.get(sessionID)?.has(key)) return approvedCall(false)
      let request
      let watcher
      let closed = false
      const cancel = async () => {
        try { if (request) await forms.cancel(request) } catch {}
      }
      const wait = async () => {
        const { target, reason: why } = approvalSummary(tool, input, reason, fixed ? directory : undefined)
        const purpose = shell && input === event.input ? approvalText(input?.description).trim().slice(0, 240) : ""
        const options = [{ value: "no", label: "Reject" }, { value: "onaylıyorum", label: "Allow once" }]
        const metadata = { kind: "openchamber.hook-consent", tool, target, reason: why, purpose }
        if (readScope) metadata.readScope = readScope.binding ? { kind: readScope.kind, target: readScope.target } : readScope
        if (decision) {
          const actions = { "pull-request": "pull request reads", workflow: "workflow status checks",
            "git-diff": "Git diffs", "git-log": "Git history checks", "git-status": "Git status checks",
            source: "source and documentation reads" }
          const label = readScope ? "Allow " + actions[readScope.kind] + " in " + readScope.target + " for this session"
            : "Allow this exact action for this session"
          options.push({ value: decision, label })
        }
        const literal = value => value.replace(/([\\\x60*_{}[\]()<>#+!|~])/g, "\\$1")
        const details = shell && target ? "~~~text\n" + target + "\n~~~" : literal(target)
        const form = await forms.create({
          sessionID, title: "Approval required",
          metadata,
          fields: [{ key: "approval", type: "string", required: true, custom: false,
            title: "Allow " + tool + "?",
            description: [literal(purpose), details, literal(why)].filter(Boolean).join("\n\n"),
            options }],
        })
        if (!form?.id || form.sessionID !== sessionID) return null
        request = { sessionID, formID: form.id }
        if (closed) { void cancel(); return null }
        while (!closed && current()) {
          const detail = await forms.get(request)
          if (detail?.id !== form.id || detail.sessionID !== sessionID) return null
          if (detail.state?.status !== "pending") {
            if (closed || !current() || detail.state?.status !== "answered") return null
            const value = detail.state.answer?.approval
            if (decision && value === decision) return approvedCall(true)
            return value === "onaylıyorum" ? approvedCall(false) : null
          }
          await new Promise(resolve => setTimeout(resolve, 500))
        }
        return null
      }
      let approved
      try {
        // A stalled form read must still unblock on interruption or loss of the bridge.
        const invalidated = new Promise(resolve => {
          watcher = setInterval(() => {
            try { if (current()) return } catch {}
            resolve(null)
          }, 1000)
        })
        approved = await Promise.race([wait(), invalidated])
        return approved
      } catch { return null } finally {
        closed = true
        clearInterval(watcher)
        if (!approved) void cancel()
      }
    }`;
