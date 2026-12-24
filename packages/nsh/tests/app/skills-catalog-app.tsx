import "../../src/host/install";

import { mount, View } from "nsh";

import type { SkillsCatalogItem, SkillsCatalogResponse, SkillsCatalogSourceResponse } from "@/lib/api/types";

import { SkillsCatalogPageHost } from "../../src/app/settings-pages/skills-host";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

const json = (body: SkillsCatalogResponse | SkillsCatalogSourceResponse | Record<string, never>, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const skill = (sourceId: string, name: string, installed = false): SkillsCatalogItem => ({
  sourceId, repoSource: "example/tools", skillDir: name, skillName: name, installable: true,
  installed: installed ? { isInstalled: true, scope: "user", source: "opencode", installationId: "one" } : undefined,
});
const sources = [
  { id: "custom:first", label: "First", source: "example/first" },
  { id: "second", label: "Second", source: "example/second" },
  { id: "third", label: "Third", source: "example/third" },
];
const waiting = new Map<string, (response: Response) => void>();

globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (url.pathname.endsWith("/skills/catalog")) return json({ ok: true, sources });
  if (url.pathname.endsWith("/skills/catalog/source")) {
    const id = url.searchParams.get("sourceId") ?? "";
    if (id === "custom:first") return json({ ok: true, items: [skill(id, "fresh-skill"), skill(id, "old-skill", true)] });
    return new Promise<Response>((resolve) => waiting.set(id, resolve));
  }
  if (url.pathname.endsWith("/skills/scan")) return new Promise<Response>(() => {});
  return json({});
};

// A dialog covers any control of this test app, so a resized window releases the next answer: second loads, third fails.
const answer = () => {
  const [id, resolve] = [...waiting][0] ?? [];
  if (!id || !resolve) return;
  waiting.delete(id);
  resolve(id === "second" ? json({ ok: true, items: [skill(id, "late-skill")] }) : json({ ok: false, error: { kind: "unknown", message: "Source failed" } }, 500));
};

mount(() => (
  <View onLayout={answer} class="h-full bg-background text-foreground">
    <SkillsCatalogPageHost testID="page" />
  </View>
));
