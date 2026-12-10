import { describe, expect, test } from "bun:test";
import {
  SPACE_LOGIN_NAMES,
  SPACE_LOGIN_ONLY_PROVIDERS,
  SPACE_MODEL_PROVIDERS,
  isSpaceGrantableProvider
} from "@/lib/spaces/model-access";

describe("space model access tables", () => {
  test("providers", () => {
    expect(SPACE_MODEL_PROVIDERS);
  });
  test("login names", () => {
    expect(SPACE_LOGIN_NAMES);
  });
  test("login-only providers", () => {
    expect(SPACE_LOGIN_ONLY_PROVIDERS);
  });
});

describe("isSpaceGrantableProvider", () => {
  test("api key providers", () => {
    expect(["anthropic", "google", "openai", "xai"].map(isSpaceGrantableProvider));
  });
  test("login-only provider", () => {
    expect(isSpaceGrantableProvider("github-copilot"));
  });
  test("unknown and odd ids", () => {
    expect(["", "Anthropic", "opencode", "zai-coding-plan", " openai"].map(isSpaceGrantableProvider));
  });
});
