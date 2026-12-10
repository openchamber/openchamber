import { describe, expect, test } from "bun:test";
import { settingsPageTitleKey } from "@/lib/settings/pageTitle";
const slugs = [
  "home",
  "general",
  "projects",
  "remote-instances",
  "providers",
  "web-search",
  "usage",
  "agents",
  "behavior",
  "commands",
  "mcp",
  "plugins",
  "skills.installed",
  "skills.catalog",
  "git",
  "integrations",
  "extensions",
  "appearance",
  "chat",
  "shortcuts",
  "sessions",
  "routing",
  "magic-prompts",
  "snippets",
  "notifications",
  "voice",
  "tunnel",
  "isolated-spaces",
  "about",
  "account"
];

describe("settingsPageTitleKey", () => {
  test("every slug", () => {
    expect(slugs.map((slug) => [slug, settingsPageTitleKey(slug)]));
  });
  test("unknown slug", () => {
    expect(settingsPageTitleKey("nope"));
  });
});
