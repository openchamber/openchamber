// Map fields are recorded as entry arrays; hasHydrated is left out since it depends on whether the host defines window.
// Edit-mode calls pass an explicit default so the agent registry's defaults do not enter the record.
import { describe, expect, test } from "bun:test";
import * as m from "@/stores/contextStore";

const store = () => m.useContextStore.getState();
const nested = (map) => Array.from(map.entries()).map(([k, v]) => [k, v instanceof Map ? nested(v) : v]);

describe("stores/contextStore", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("session model and agent selections", () => {
    const s = store();
    expect([s.getSessionModelSelection("s1"), s.getSessionAgentSelection("s1"), s.getCurrentAgent("s1")]);
    s.saveSessionModelSelection("s1", "anthropic", "claude");
    s.saveSessionModelSelection("s1", "openai", "gpt");
    s.saveSessionAgentSelection("s1", "build");
    expect([store().getSessionModelSelection("s1"), store().getSessionAgentSelection("s1"), store().getCurrentAgent("s1")]);
    expect([nested(store().sessionModelSelections), nested(store().currentAgentContext)]);
  });
  test("agent model per session", () => {
    const s = store();
    expect(s.getAgentModelForSession("s2", "build"));
    s.saveAgentModelForSession("s2", "build", "p", "m1");
    s.saveAgentModelForSession("s2", "plan", "p", "m2");
    s.saveAgentModelForSession("s2", "build", "p", "m3");
    expect([store().getAgentModelForSession("s2", "build"), store().getAgentModelForSession("s2", "plan"), store().getAgentModelForSession("s2", "x")]);
    expect(nested(store().sessionAgentModelSelections));
  });
  test("variants: set, null, undefined removes and prunes", () => {
    const get = () => store().getAgentModelVariantForSession("s3", "build", "p", "m");
    expect(get());
    store().saveAgentModelVariantForSession("s3", "build", "p", "m", "high");
    store().saveAgentModelVariantForSession("s3", "build", "p", "m2", null);
    expect([get(), store().getAgentModelVariantForSession("s3", "build", "p", "m2"), store().getAgentModelVariantForSession("s3", "plan", "p", "m")]);
    store().saveAgentModelVariantForSession("s3", "build", "p", "m", undefined);
    expect([get(), nested(store().sessionAgentModelVariantSelections)]);
    store().saveAgentModelVariantForSession("s3", "build", "p", "m2", undefined);
    expect(nested(store().sessionAgentModelVariantSelections));
    store().saveAgentModelVariantForSession("s4", "a", "p", "m", undefined);
    expect(nested(store().sessionAgentModelVariantSelections));
  });
  test("edit modes with explicit defaults", () => {
    const s = store();
    expect([s.getSessionAgentEditMode("", "build", "allow"), s.getSessionAgentEditMode("s5", undefined, "full"), s.getSessionAgentEditMode("s5", "build", "ask")]);
    s.setSessionAgentEditMode("s5", "build", "full", "ask");
    s.setSessionAgentEditMode("s5", "build", "deny", "ask");
    s.setSessionAgentEditMode("s5", "plan", "allow", "deny");
    s.setSessionAgentEditMode("s5", "plan", "bogus", "ask");
    expect([store().getSessionAgentEditMode("s5", "build", "ask"), nested(store().sessionAgentEditModes)]);
    s.setSessionAgentEditMode("s5", "build", "ask", "ask");
    expect(nested(store().sessionAgentEditModes));
  });
  test("toggle cycles ask, allow, full and skips deny", () => {
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      store().toggleSessionAgentEditMode("s6", "build", "ask");
      seen.push(store().getSessionAgentEditMode("s6", "build", "ask"));
    }
    store().toggleSessionAgentEditMode("s6", "plan", "deny");
    store().toggleSessionAgentEditMode("", "build", "ask");
    seen.push(store().getSessionAgentEditMode("s6", "plan", "deny"));
    expect(seen);
  });
  test("the global override applies to sessions without their own", () => {
    store().setSessionAgentEditMode("__global__", "review", "full", "ask");
    store().setSessionAgentEditMode("s7", "review", "allow", "ask");
    expect([
      store().getSessionAgentEditMode("s8", "review", "ask"),
      store().getSessionAgentEditMode("s7", "review", "ask"),
      store().getSessionAgentEditMode("__global__", "review", "ask"),
    ]);
  });
});
