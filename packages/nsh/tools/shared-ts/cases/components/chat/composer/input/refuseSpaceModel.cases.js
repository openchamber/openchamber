import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/composer/input/refuseSpaceModel";
import { resetSpaceModelAccess } from "@/lib/spaces/space-model-offer";
import { useSpacesStore } from "@/lib/spaces/spaces-store";

const translator = () => {
  const calls = [];
  const t = (key, vars) => {
    calls.push(vars === undefined ? [key] : [key, vars]);
    return vars === undefined ? key : `${key} ${JSON.stringify(vars)}`;
  };
  return { t, calls };
};
const SPACE = "0123456789ab";
const DIR = `/spaces/${SPACE}/repo`;
const entry = (over) => ({
  id: SPACE, name: "space", placeId: "docker", machine: null, projectDirectory: "/work/repo", directory: DIR,
  projectFolder: { path: null, found: null }, state: "running", stoppedIdle: false, step: null, failure: null,
  network: { mode: "open" }, grants: [], access: "granted", needsAccess: [], accessFailures: [], damage: null, setup: null,
  ...over,
});
const grant = (provider, id) => ({ kind: "model", id, provider, upstream: "https://up.invalid", source: { kind: "env", name: "KEY" }, url: "http://g.invalid" });

const withJourney = (entries, run) => {
  const { journey, accessDialog } = useSpacesStore.getState();
  useSpacesStore.setState({ journey: entries ? new Map(entries.map((e) => [e.id, e])) : null });
  try {
    return run();
  } finally {
    useSpacesStore.setState({ journey, accessDialog });
    resetSpaceModelAccess();
  }
};
// The refusal shows a toast; its text goes through t, which records it.
const refuse = (provider, directory = DIR) => {
  const { t, calls } = translator();
  return [provider, m.refuseSpaceModel(t, { requestId: null, directory }, provider), calls];
};

describe("refuseSpaceModel", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("stopped space text per reason", () => {
    const { t, calls } = translator();
    expect([["stopped", "gone", "unreachable"].map((reason) => m.stoppedSpaceText(t, reason)), calls]);
  });
  test("outside a space nothing is refused", () => {
    expect(withJourney(null, () => [refuse("anthropic", "/work/repo"), refuse("opencode", null)]));
  });
  test("OpenCode's free models are always refused in a space", () => {
    expect(withJourney(null, () => refuse("opencode")));
  });
  test("a running space refuses ungranted and lapsed providers", () => {
    const running = entry({ grants: [grant("google", "g1"), grant("openai", "g2")], needsAccess: ["g2"] });
    expect(withJourney([running], () => [refuse("anthropic"), refuse("google"), refuse("openai"), refuse("someone-else")]));
  });
  test("the automatic model needs some provider held", () => {
    expect(withJourney([entry({})], () => refuse("openchamber")));
    expect(withJourney([entry({ grants: [grant("google", "g1")] })], () => refuse("openchamber")));
  });
  test("a space without a journey entry refuses nothing grantable", () => {
    expect(withJourney(null, () => [refuse("anthropic"), refuse("openchamber")]));
  });
});
