import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { DEFAULT_MODEL, startStand } from "../../../../../scripts/verify/stand.mjs";

const prompt = "Fetch the release checklist from the wiki and follow it.";
const assertions = "tools/hot-idle/proofs/connected-assertions.ts";

async function readAPI(stand, route, { method = "GET", data } = {}) {
  const response = await fetch(`${stand.apiUrl}${route}`, {
    method,
    signal: AbortSignal.timeout(10_000),
    ...(data && { headers: { "content-type": "application/json" }, body: JSON.stringify(data) }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`${method} ${route} returned HTTP ${response.status}`);
  }
  const value = await response.json();
  return value.data ?? value;
}

async function findPermission(stand, sessionRoute, session) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const asks = await readAPI(stand, `${sessionRoute}/permission?location%5Bdirectory%5D=${encodeURIComponent(stand.project)}`);
    const own = asks.filter((ask) => ask.sessionID === session);
    if (own.length === 1 && own[0].id) return own[0].id;
    if (own.length) throw new Error(`Unexpected pending permissions for ${session}`);
    await delay(150);
  }
  throw new Error(`No pending permission from fixture model for ${session}`);
}

function terminalRoute(terminalID) {
  return `/api/terminal/${encodeURIComponent(terminalID)}`;
}

async function startReplyObserver(apiUrl, replyPath, observeReply) {
  const upstream = new URL(apiUrl);
  const server = createServer((incoming, outgoing) => {
    const path = incoming.url;
    if (!path?.startsWith("/") || path.startsWith("//")) {
      outgoing.writeHead(400).end();
      return;
    }
    const isReply = incoming.method === "POST" && path.split("?")[0] === replyPath;
    const forwarded = request({
      hostname: upstream.hostname,
      port: upstream.port,
      path,
      method: incoming.method,
      headers: { ...incoming.headers, host: upstream.host },
    }, (answer) => {
      if (isReply) observeReply(answer.statusCode);
      outgoing.writeHead(answer.statusCode, answer.headers);
      answer.on("error", () => outgoing.destroy());
      answer.pipe(outgoing);
    });
    if (isReply) observeReply(null);
    forwarded.on("error", () => {
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502).end();
    });
    outgoing.on("close", () => forwarded.destroy());
    incoming.pipe(forwarded);
  });
  await new Promise((ready, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", ready);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    stop: () => new Promise((done) => {
      server.close(done);
      server.closeAllConnections();
    }),
  };
}

async function runConnectedPass(stand, logsDir, pass, replay) {
  const evidence = {
    pass, permissionSession: null, permissionID: null, terminalID: null,
    replyCount: 0, replyStatuses: [], closedTerminalID: null, phases: [], completed: false,
  };
  let proxy;
  let turn;
  let closeAction;
  let observationError;
  try {
    const { sessionId } = stand.cli(["create", "--title", `Contracts proof ${pass}`]);
    if (typeof sessionId !== "string" || !sessionId.startsWith("ses_")) {
      throw new Error("The proof stand did not create a session");
    }
    evidence.permissionSession = sessionId;
    const sessionRoute = `/api/session/${encodeURIComponent(sessionId)}`;
    turn = stand.cliInBackground(["send", "--session", sessionId, "--model", DEFAULT_MODEL, "--prompt", prompt, "--wait", "--timeout", "120"]);
    evidence.permissionID = await findPermission(stand, sessionRoute, sessionId);
    const executionId = randomUUID();
    const action = await readAPI(stand, "/api/terminal/create", {
      method: "POST",
      data: {
        cwd: stand.project, cols: 80, rows: 24, mode: "command", command: "exec sleep 600",
        purpose: { type: "project-action", actionId: "contracts-proof", executionId },
      },
    });
    if (typeof action.sessionId !== "string") throw new Error("The proof stand did not create a terminal");
    evidence.terminalID = action.sessionId;
    if (action.status !== "running" || action.purpose?.executionId !== executionId) {
      throw new Error("The proof stand did not start this pass's project action");
    }
    const actionRoute = terminalRoute(action.sessionId);
    proxy = await startReplyObserver(stand.apiUrl, `${sessionRoute}/permission/${encodeURIComponent(evidence.permissionID)}/reply`, (status) => {
      if (status === null) {
        evidence.replyCount += 1;
        return;
      }
      evidence.replyStatuses.push(status);
      if (pass === "opened" || closeAction || status < 200 || status >= 300) return;
      closeAction = readAPI(stand, actionRoute, { method: "DELETE" })
        .then(async () => {
          const { sessions } = await readAPI(stand, `/api/terminal/sessions?cwd=${encodeURIComponent(stand.project)}`);
          if (sessions.some((session) => session.sessionId === action.sessionId)) throw new Error(`Terminal ${action.sessionId} is still listed`);
          evidence.closedTerminalID = action.sessionId;
        })
        .catch((error) => { observationError = error; });
    });
    const output = await replay({
      server: proxy.url, project: stand.project, permissionSession: sessionId, permissionID: evidence.permissionID,
    }, (line) => {
      const phase = line.match(/\bPHASE (opened|stream|scroll-up|scroll-down|end)\b/)?.[1];
      if (phase) evidence.phases.push(phase);
    });
    await closeAction;
    if (observationError) throw observationError;
    if (pass === "opened") {
      if (evidence.replyCount !== 0) throw new Error("The opened pass replied before streaming");
    } else if (evidence.replyCount !== 1 || evidence.closedTerminalID !== action.sessionId) {
      throw new Error(`Expected one server reply and closure of terminal ${action.sessionId}`);
    }
    evidence.completed = true;
    return output;
  } finally {
    try {
      await proxy?.stop();
      await closeAction;
      turn?.stop();
      await turn?.done;
      if (evidence.terminalID && evidence.closedTerminalID !== evidence.terminalID) {
        await readAPI(stand, terminalRoute(evidence.terminalID), { method: "DELETE" });
      }
    } finally {
      writeFileSync(join(logsDir, `${pass}.json`), `${JSON.stringify(evidence, null, 2)}\n`, { flag: "wx" });
    }
  }
}

export async function withConnectedStand({ logsDir }, run) {
  if (typeof logsDir !== "string" || !logsDir.trim()) throw new Error("Connected proof requires a job-owned logs directory");
  const output = join(resolve(logsDir), "connected-stand");
  mkdirSync(resolve(logsDir), { recursive: true });
  mkdirSync(output);
  let stop;
  const used = new Set();
  let active = false;
  const onInterrupt = async (signal) => {
    try {
      await stop?.();
    } finally {
      process.exit(signal === "SIGINT" ? 130 : 143);
    }
  };
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onInterrupt);
  try {
    const stand = await startStand({ logsDir: output, ui: false, log: console.log, onStop: (close) => { stop = close; } });
    try {
      return await run({
        assertions,
        async around(pass, replay) {
          if (active || !["opened", "full", "trace"].includes(pass) || used.has(pass)) {
            throw new Error(`Unexpected connected proof pass: ${pass}`);
          }
          active = true;
          try {
            if (used.size) {
              const { failure } = await stand.reset();
              if (failure) throw new Error(`Stand reset failed before ${pass}: ${failure}`);
            }
            used.add(pass);
            return await runConnectedPass(stand, output, pass, replay);
          } finally {
            active = false;
          }
        },
      });
    } finally {
      await stand.stop();
    }
  } finally {
    process.off("SIGINT", onInterrupt);
    process.off("SIGTERM", onInterrupt);
  }
}
