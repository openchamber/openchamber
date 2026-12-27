import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const PARTS = ["machine", "branch", "project"] as const;
const BRANCH = "feature/keep-labels-readable";
const GAP = 6;
const PADDING = 4;
const ROUNDING = 3;

const width = (app: App, part: string) => app.layout(`id:row-${part}`)?.width ?? 0;
const taken = (app: App) => PADDING + 3 * GAP + PARTS.reduce((sum, part) => sum + width(app, part), 0) + width(app, "kind");
const start = (params: Record<string, string>) =>
  open("./draft-target-selectors-fold-app.tsx", { platform: "macos", width: 1000, height: 400, host: { params } });

const cases = [
  { name: "a project", params: {}, project: "app" },
  { name: "Chat", params: { chat: "true" }, project: t("chat.chatInput.chooseProject") },
  { name: "a space, a project picture, an unavailable machine and uncommitted changes", params: { space: "true", picture: "true", warnings: "true" }, project: "app" },
];

describe("the names on a desktop draft's buttons", () => {
  for (const { name, params, project } of cases) {
    test(`fold machine first, then branch, then project, only when they no longer fit, and come back: ${name}`, async () => {
      const app = await start(params);
      const labels = { machine: "Build server", branch: BRANCH, project };
      const shown = () => PARTS.filter((part) => app.count(`id:row-${part} >> text:${labels[part]}`) > 0);
      const resize = async (to: number, expected: readonly string[]) => {
        await app.setViewport(to, 400);
        await app.waitUntil(() => shown().join() === expected.join());
        expect(taken(app)).toBeLessThan(to + 1);
      };
      await app.waitUntil(() => width(app, "kind") > 0);
      expect(shown()).toEqual([...PARTS]);
      expect(app.count(`id:row-branch >> label:${t("sessions.sidebar.group.space")}`)).toBe("space" in params ? 1 : 0);

      const all = taken(app) + ROUNDING;
      await resize(all, PARTS);
      await resize(all - 2 * ROUNDING, ["branch", "project"]);
      const two = taken(app) + ROUNDING;
      await resize(two, ["branch", "project"]);
      await resize(two - 2 * ROUNDING, ["project"]);
      const one = taken(app) + ROUNDING;
      await resize(one, ["project"]);
      await resize(one - 2 * ROUNDING, []);

      expect(PARTS.map((part) => app.accessibility(`id:row-${part}`)?.name)).toEqual([labels.machine, labels.branch, labels.project]);
      await resize(two, ["branch", "project"]);
      await resize(all, PARTS);
    });
  }
});
