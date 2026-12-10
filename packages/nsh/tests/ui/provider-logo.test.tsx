import { describe, expect, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import { logoCandidates, providerLogoFallbackIcon, providerLogoIds, providerLogoSources } from "../../src/ui/provider-logo.sources";
import reactDark from "../../units/provider-logo/react.dark.layout.json";
import reactLight from "../../units/provider-logo/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const bundled = { anthropic: "a.svg", openai: "o.svg", "claude-code": "cc.svg", "exe-dev": "x.svg", "kimi-for-coding": "k.svg", lmstudio: "l.svg" };

describe("ProviderLogo sources", () => {
  test("an alias and a brand name resolve to the bundled logo they draw with", () => {
    expect(providerLogoSources("claude", bundled).localLogoSrc).toBe("a.svg");
    expect(providerLogoSources("codex", bundled).localLogoSrc).toBe("o.svg");
    expect(providerLogoSources("claude-agent", bundled).localLogoSrc).toBe("cc.svg");
    expect(providerLogoSources("LM Studio", bundled).localLogoSrc).toBe("l.svg");
    expect(providerLogoSources("kimi", bundled).localLogoSrc).toBe("k.svg");
  });

  test("an exe.dev machine takes the exe.dev logo, and a model path its provider's", () => {
    expect(providerLogoSources("exe-my-box", bundled).localLogoSrc).toBe("x.svg");
    expect(providerLogoSources("models.anthropic/claude-sonnet", bundled).localLogoSrc).toBe("a.svg");
  });

  test("an unknown provider falls back to models.dev, under its remote alias where it has one", () => {
    expect(providerLogoSources("acme", bundled)).toEqual({ localLogoSrc: null, remoteLogoSrc: "https://models.dev/logos/acme.svg" });
    expect(providerLogoSources("kimi-for-coding", bundled).remoteLogoSrc).toBe("https://models.dev/logos/moonshotai.svg");
  });

  test("the IDs an extension logo may be named for start with the ID itself and leave brand names out, as React lists them", () => {
    expect(providerLogoIds("glm")).toEqual(["glm", "glm"]);
    expect(providerLogoIds("claude")).toEqual(["claude", "anthropic", "claude"]);
    expect(logoCandidates("glm")).toEqual(["zhipuai-coding-plan", "glm"]);
  });

  test("Command Code's spellings take the terminal icon, others none", () => {
    for (const id of ["command-code", "commandcode", "command_code", "command code"]) expect(providerLogoFallbackIcon(id)).toBe("terminal-box");
    expect(providerLogoFallbackIcon("claude-code")).toBe(null);
  });
});

describe("ProviderLogo", () => {
  test("a logo is an image named '<provider> logo', or hidden with an empty alt", async () => {
    const app = await openUnit("provider-logo");
    expect(app.accessibility("id:logo-anthropic")?.role).toBe("image");
    expect(app.accessibility("id:logo-anthropic")?.name).toBe("anthropic logo");
    expect(app.accessibility("id:logo-small")).toBe(null);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`bundled, aliased, tinted and icon logos have the React size (${scheme})`, async () => {
      const app = await openUnit("provider-logo", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme], ["logo-tint"]);
      expect(app.layout("id:logo-tint")?.height).toBe(24);
    });
  }
});
