import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import type { Spy } from "bun:test"
import { GitNetworkOperationRequestError } from "./api/types"
import type { GitAPI, GitStatus } from "./api/types"
import { generateCommitMessage, generatePullRequestDescription, getGitStatus, resolveGitRepositoryPrefix, stageGitFile, stageGitFiles, unstageGitFile, unstageGitFiles } from "./gitApi"
import { switchRuntimeEndpoint } from "./runtime-switch"
import { useSessionUIStore } from "@/sync/session-ui-store"
import { useConfigStore } from "@/stores/useConfigStore"
import { opencodeClient } from "@/lib/opencode/client"

const status: GitStatus = {
  current: "main",
  tracking: null,
  ahead: 0,
  behind: 0,
  files: [],
  isClean: true,
}

const withRuntimeGit = async (git: Partial<GitAPI>, callback: () => Promise<void>) => {
  const previousWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window")
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      // A runtime with its own Git adapter, as the VS Code bridge is.
      __OPENCHAMBER_RUNTIME_APIS__: { git, runtime: { isVSCode: true } },
    },
  })

  try {
    await callback()
  } finally {
    if (previousWindowDescriptor) {
      Object.defineProperty(globalThis, "window", previousWindowDescriptor)
    } else {
      delete (globalThis as { window?: Window }).window
    }
  }
}

describe("resolveGitRepositoryPrefix", () => {
  test("asks the runtime git API when one is registered", async () => {
    let asked = ""
    await withRuntimeGit({
      resolveRepositoryPrefix: async (directory: string) => {
        asked = directory
        return "ai"
      },
    }, async () => {
      expect(await resolveGitRepositoryPrefix("/repo/ai")).toBe("ai")
    })
    expect(asked).toBe("/repo/ai")
  })

  // The web runtime registers a git object that predates this operation, so a
  // registered runtime without it has to reach the server instead of failing.
  describe("when the registered runtime git object lacks the operation", () => {
    let request: Spy<typeof fetch>
    const answer = (body: string): Response =>
      new Response(body, { status: 200, headers: { "Content-Type": "application/json" } })

    afterEach(() => {
      request.mockRestore()
    })

    test("asks the server's toplevel route", async () => {
      request = spyOn(globalThis, "fetch").mockImplementation(async () => answer('{"root":"/repo","prefix":"ai"}'))
      switchRuntimeEndpoint({ apiBaseUrl: "https://git.test", runtimeKey: "git-api-repository-prefix" })

      await withRuntimeGit({}, async () => {
        expect(await resolveGitRepositoryPrefix("/repo/ai")).toBe("ai")
      })
      expect(request.mock.calls.map(([input]) => String(input)).filter((url) => url.includes("/git/toplevel"))).toEqual([
        `https://git.test/api/git/toplevel?directory=${encodeURIComponent("/repo/ai")}`,
      ])
    })

    test("rejects when an older server does not report the folder, instead of answering the repository root", async () => {
      request = spyOn(globalThis, "fetch").mockImplementation(async () => answer('{"root":"/repo"}'))
      switchRuntimeEndpoint({ apiBaseUrl: "https://git.test", runtimeKey: "git-api-repository-prefix-old" })

      await withRuntimeGit({}, async () => {
        await expect(resolveGitRepositoryPrefix("/repo/ai")).rejects.toThrow("did not report")
      })
    })

    test("rejects a null prefix", async () => {
      request = spyOn(globalThis, "fetch").mockImplementation(async () => answer('{"root":"/repo","prefix":null}'))
      switchRuntimeEndpoint({ apiBaseUrl: "https://git.test", runtimeKey: "git-api-repository-prefix-null" })

      await withRuntimeGit({}, async () => {
        await expect(resolveGitRepositoryPrefix("/repo/ai")).rejects.toThrow("did not report")
      })
    })
  })
})

describe("getGitStatus", () => {
  test("forwards light-mode options to runtime git APIs", async () => {
    let received: { directory: string; options?: { mode?: "light" } } | null = null
    const runtimeGit = {
      getGitStatus: async (directory: string, options?: { mode?: "light" }) => {
        received = { directory, options }
        return status
      },
    }

    await withRuntimeGit(runtimeGit, async () => {
      await getGitStatus("/repo", { mode: "light" })
    })

    expect(received).toEqual({ directory: "/repo", options: { mode: "light" } })
  })
})

describe("git index mutations", () => {
  test("forwards bulk stage requests to runtime git APIs", async () => {
    let received: { directory: string; paths: string[] } | null = null
    const runtimeGit = {
      stageGitFiles: async (directory: string, paths: string[]) => {
        received = { directory, paths }
      },
    }

    await withRuntimeGit(runtimeGit, async () => {
      await stageGitFiles("/repo", ["a.ts", "b.ts"])
    })

    expect(received).toEqual({ directory: "/repo", paths: ["a.ts", "b.ts"] })
  })

  test("forwards bulk unstage requests to runtime git APIs", async () => {
    let received: { directory: string; paths: string[] } | null = null
    const runtimeGit = {
      unstageGitFiles: async (directory: string, paths: string[]) => {
        received = { directory, paths }
      },
    }

    await withRuntimeGit(runtimeGit, async () => {
      await unstageGitFiles("/repo", ["a.ts", "b.ts"])
    })

    expect(received).toEqual({ directory: "/repo", paths: ["a.ts", "b.ts"] })
  })

  test("keeps single-file stage wrapper routed to runtime single-file API", async () => {
    let received: { directory: string; path: string } | null = null
    const runtimeGit = {
      stageGitFile: async (directory: string, path: string) => {
        received = { directory, path }
      },
    }

    await withRuntimeGit(runtimeGit, async () => {
      await stageGitFile("/repo", "a.ts")
    })

    expect(received).toEqual({ directory: "/repo", path: "a.ts" })
  })

  test("keeps single-file unstage wrapper routed to runtime single-file API", async () => {
    let received: { directory: string; path: string } | null = null
    const runtimeGit = {
      unstageGitFile: async (directory: string, path: string) => {
        received = { directory, path }
      },
    }

    await withRuntimeGit(runtimeGit, async () => {
      await unstageGitFile("/repo", "a.ts")
    })

    expect(received).toEqual({ directory: "/repo", path: "a.ts" })
  })
})

// Commit-message generation collects diffs for up to 30 selected files. Without
// a bound it issued two requests per file at once, saturating the browser
// connection pool. These tests count real transport calls and the peak number
// in flight at the exported `generateCommitMessage` boundary.
describe("generateCommitMessage diff collection", () => {
  const files = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`)

  let request: Spy<typeof fetch>
  let activeDiffRequests = 0
  let peakDiffRequests = 0
  let diffRequestCount = 0

  const jsonResponse = (body: string): Response =>
    new Response(body, { status: 200, headers: { "Content-Type": "application/json" } })

  beforeEach(() => {
    activeDiffRequests = 0
    peakDiffRequests = 0
    diffRequestCount = 0
    request = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes("/git/diff")) {
        diffRequestCount += 1
        activeDiffRequests += 1
        peakDiffRequests = Math.max(peakDiffRequests, activeDiffRequests)
        await new Promise((resolve) => setTimeout(resolve, 1))
        activeDiffRequests -= 1
        return jsonResponse(JSON.stringify({
          path: "src/file.ts",
          diff: "--- a/src/file.ts\n+++ b/src/file.ts\n",
          submodule: null,
        }))
      }
      if (url.includes("/git/log")) {
        return jsonResponse(JSON.stringify({ all: [], latest: null, total: 0 }))
      }
      if (url.includes("/api/magic-prompts")) {
        return jsonResponse(JSON.stringify({ version: 1, overrides: {} }))
      }
      if (url.includes("/small-model/generate")) {
        return jsonResponse(JSON.stringify({ text: '{"subject":"chore: bound diff collection","highlights":[]}' }))
      }
      if (url.includes("/auth/url-token")) {
        return jsonResponse(JSON.stringify({ token: "test-url-token", expiresAt: Date.now() + 60_000 }))
      }
      return jsonResponse("{}")
    })
    switchRuntimeEndpoint({ apiBaseUrl: "https://git.test", runtimeKey: "git-api-commit-diff" })
  })

  afterEach(() => {
    request.mockRestore()
  })

  test("caps diff collection at two selected files in flight", async () => {
    const result = await generateCommitMessage("/repo", files)

    expect(result.message.subject).toBe("chore: bound diff collection")
    expect(diffRequestCount).toBe(files.length * 2)
    // Two files in flight, each issuing a staged + unstaged pair.
    expect(peakDiffRequests).toBeLessThanOrEqual(4)
  })

  test("asks the server inside the space for a repository in an isolated space", async () => {
    await generateCommitMessage("/spaces/a1b2c3d4e5f6/repo", files.slice(0, 1))

    const generateCalls = request.mock.calls
      .filter(([input]) => String(input).includes("/small-model/generate"))
      .map(([input, init]) => `${String(input)} ${new Headers(init?.headers).get("x-opencode-directory")}`)
    expect(generateCalls).toEqual([`https://git.test/api/small-model/generate ${encodeURIComponent("/spaces/a1b2c3d4e5f6/repo")}`])
  })
})

// A pull request description started on one server reads the range's log, its
// commits' files, the prompts and templates, then asks the small model and, when
// that answers 404, a session. After a switch it sends none of the rest.
describe("generatePullRequestDescription after a server switch", () => {
  const jsonResponse = (body: string, status = 200): Response =>
    new Response(body, { status, headers: { "Content-Type": "application/json" } })
  const cases = [
    { delayed: "Git log read", held: "/git/log" },
    { delayed: "small-model 404", held: "/small-model/generate" },
  ] as const
  for (const { delayed, held } of cases) for (const route of ["to another server", "away and back"] as const) {
    test(`a ${delayed} answered after a switch ${route} sends no further request`, async () => {
      const calls: string[] = []
      let release: () => void = () => {}
      const released = new Promise<void>((resolve) => { release = resolve })
      let reached: () => void = () => {}
      const reachedHeld = new Promise<void>((resolve) => { reached = resolve })
      const request = spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = new URL(input instanceof Request ? input.url : String(input), "https://relative.test")
        if (url.pathname.includes("/auth/")) return jsonResponse(JSON.stringify({ token: "test-url-token", expiresAt: Date.now() + 60_000 }))
        calls.push(`${url.origin}${url.pathname}`)
        if (url.pathname.includes(held)) {
          reached()
          await released
        }
        if (url.pathname.includes("/git/log")) {
          const commit = { hash: "a".repeat(40), date: "2026-12-15", message: "Add topic", refs: "", body: "", author_name: "Live Run", author_email: "live@example.com", filesChanged: 1, insertions: 1, deletions: 0, parents: [] }
          return jsonResponse(JSON.stringify({ all: [commit], latest: commit, total: 1 }))
        }
        if (url.pathname.includes("/git/commit-files")) return jsonResponse(JSON.stringify({ files: [] }))
        if (url.pathname.includes("/api/magic-prompts")) return jsonResponse(JSON.stringify({ version: 1, overrides: {} }))
        if (url.pathname.includes("/small-model/generate")) return jsonResponse(JSON.stringify({ error: "No small model" }), 404)
        return jsonResponse(JSON.stringify({}), 404)
      })
      const sessionGeneration = spyOn(opencodeClient, "generateSessionText").mockImplementation(async () => {
        calls.push("session generation")
        return '{"title":"Add topic","body":""}'
      })
      const previousSession = useSessionUIStore.getState().currentSessionId
      const previousConfig = useConfigStore.getState()
      useSessionUIStore.setState({ currentSessionId: "ses_generation" })
      useConfigStore.setState({ currentProviderId: "provider", currentModelId: "model" })
      switchRuntimeEndpoint({ apiBaseUrl: "https://first.test", runtimeKey: "server:first" })
      try {
        const pending = generatePullRequestDescription("/repo", { base: "main", head: "topic" }).then(() => "generated", () => "stopped")
        await reachedHeld
        const sent = calls.length
        switchRuntimeEndpoint({ apiBaseUrl: "https://second.test", runtimeKey: "server:second" })
        if (route === "away and back") switchRuntimeEndpoint({ apiBaseUrl: "https://first.test", runtimeKey: "server:first" })
        release()
        expect(await pending).toBe("stopped")
        expect(calls.slice(sent)).toEqual([])
      } finally {
        release()
        request.mockRestore()
        sessionGeneration.mockRestore()
        useSessionUIStore.setState({ currentSessionId: previousSession })
        useConfigStore.setState({ currentProviderId: previousConfig.currentProviderId, currentModelId: previousConfig.currentModelId })
      }
    })
  }
})

describe("operations a registered runtime omits", () => {
  test("reject as unsupported instead of falling back to HTTP", async () => {
    const { getGitLog } = await import("./gitApi")
    await withRuntimeGit({}, async () => {
      const error = await getGitLog("/repo").catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(GitNetworkOperationRequestError)
      expect(error).toMatchObject({ code: "RUNTIME_UNSUPPORTED", status: 501 })
    })
  })
})
