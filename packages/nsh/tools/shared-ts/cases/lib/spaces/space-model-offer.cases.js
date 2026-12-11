import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/lib/spaces/space-model-offer";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};
const SPACE = "0123456789ab";
const DIR = `/spaces/${SPACE}/repo`;
const entry = (over) => ({
  id: SPACE, name: "space", placeId: "docker", machine: null, projectDirectory: "/work/repo", directory: DIR,
  projectFolder: { path: null, found: null }, state: "running", stoppedIdle: false, step: null, failure: null,
  network: { mode: "open" }, grants: [], access: "granted", needsAccess: [], accessFailures: [], damage: null, setup: null,
  ...over,
});
const grant = (provider, id, source = { kind: "env", name: "KEY" }) => ({ kind: "model", id, provider, upstream: "https://up.invalid", source, url: "http://g.invalid" });
const restoring = (store, keys, run) => {
  const saved = Object.fromEntries(keys.map((key) => [key, store.getState()[key]]));
  try {
    return run();
  } finally {
    store.setState(saved);
  }
};
const offerFor = (spaceEntry) => restoring(useSpacesStore, ["journey"], () => {
  useSpacesStore.setState({ journey: spaceEntry ? new Map([[SPACE, spaceEntry]]) : new Map() });
  return m.spaceModelOffer({ requestId: null, directory: DIR });
});

describe("lib/spaces/space-model-offer", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("hooks before any store write", () => {
    expect([render(() => m.useSpaceModelOffer(null)), render(() => m.useSpaceModelOffer({ requestId: null, directory: "/work/repo" })), render(() => m.useSpaceModelOffer({ requestId: null, directory: DIR }))]);
    expect(Object.keys(render(() => m.useActiveSpaceTarget())).sort());
  });
  test("targets resolve to a space by request or directory", () => {
    m.noteSpaceModelAccess({ requestId: "req-1", directory: DIR }, ["anthropic", "google"]);
    const noted = [
      m.spaceOfTarget({ requestId: null, directory: "/work/repo" }),
      m.spaceOfTarget({ requestId: null, directory: DIR }),
      m.spaceOfTarget({ requestId: "req-1", directory: null }),
      m.spaceOfTarget({ requestId: "req-unknown", directory: null }),
      [...(m.chosenModelAccess(DIR) ?? [])],
      m.chosenModelAccess("/other"),
    ];
    m.resetSpaceModelAccess();
    expect([noted, m.chosenModelAccess(DIR), m.spaceOfTarget({ requestId: "req-1", directory: null })]);
  });
  test("offers per space state", () => {
    expect([
      m.spaceModelOffer(null),
      offerFor(null),
      offerFor(entry({ state: "preparing" })),
      offerFor(entry({ state: "failed" })),
      offerFor(entry({ access: "unknown" })),
      offerFor(entry({ network: null, damage: "gatekeeper_gone" })),
      offerFor(entry({ grants: [grant("google", "g1"), grant("openai", "g2"), { kind: "domain", id: "d", upstream: "u", url: "x" }], needsAccess: ["g2"] })),
      offerFor(entry({ state: "exited", grants: [grant("google", "g1", { kind: "typed" }), grant("groq", "g3")] })),
    ]);
  });
  test("chosen providers stand in until the space reports grants", () => {
    m.noteSpaceModelAccess({ requestId: "req-2", directory: DIR }, ["anthropic"]);
    try {
      expect([offerFor(entry({ state: "preparing" })), offerFor(entry({})), offerFor(entry({ accessFailures: [{ provider: "x", code: "c", message: "m" }] }))]);
    } finally {
      m.resetSpaceModelAccess();
    }
  });
  test("what an offer allows", () => {
    const offer = { spaceId: SPACE, held: ["anthropic"], needsAgain: [], give: "now" };
    const open = { ...offer, held: null };
    const providers = [{ id: "anthropic" }, { id: "opencode" }, { id: "google" }];
    expect([
      ["anthropic", "opencode", "google"].map((id) => [m.spaceOfferAllows(null, id), m.spaceOfferAllows(offer, id), m.spaceOfferAllows(open, id)]),
      m.providersOfSpaceOffer(null, providers), m.providersOfSpaceOffer(offer, providers), m.providersOfSpaceOffer(open, providers),
    ]);
  });
  test("a model among held providers prefers recent and skips hidden", () => {
    const catalog = [{ id: "anthropic", models: [{ modelID: "a1" }, { modelID: "a2" }] }, { id: "google", models: [{ modelID: "g1" }] }];
    const offer = (held) => ({ spaceId: SPACE, held, needsAgain: [], give: "now" });
    expect(restoring(useUIStore, ["recentModels", "hiddenModels"], () => {
      useUIStore.setState({ recentModels: [], hiddenModels: [] });
      const out = [m.modelForSpaceOffer(null, catalog), m.modelForSpaceOffer(offer(null), catalog), m.modelForSpaceOffer(offer(["groq", "google"]), catalog)];
      useUIStore.setState({ recentModels: [{ providerID: "anthropic", modelID: "a2" }], hiddenModels: [{ providerID: "anthropic", modelID: "a1" }] });
      out.push(m.modelForSpaceOffer(offer(["anthropic"]), catalog));
      useUIStore.setState({ recentModels: [], hiddenModels: [{ providerID: "anthropic", modelID: "a1" }, { providerID: "anthropic", modelID: "a2" }] });
      out.push(m.modelForSpaceOffer(offer(["anthropic", "google"]), catalog), m.modelForSpaceOffer(offer(["anthropic"]), catalog));
      return out;
    }));
    expect(m.composerModelForSpaceAccess([]));
  });
  test("the active target follows the new-session draft", () => {
    expect(restoring(useSessionUIStore, ["currentSessionId", "newSessionDraft"], () => {
      const base = useSessionUIStore.getState().newSessionDraft;
      useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...base, open: true, directoryOverride: DIR, pendingWorktreeRequestId: "req-3" } });
      const open = m.activeSpaceTarget();
      useSessionUIStore.setState({ newSessionDraft: { ...base, open: false, directoryOverride: DIR, pendingWorktreeRequestId: "req-3" } });
      return [open, m.activeSpaceTarget()];
    }));
  });
});
