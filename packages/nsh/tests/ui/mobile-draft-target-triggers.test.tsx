import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { mobileDraftTargetCases } from "../../src/ui/mobile-draft-target-triggers.states";
import reactDark from "../../units/mobile-draft-target-triggers/react.dark.layout.json";
import reactLight from "../../units/mobile-draft-target-triggers/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-draft-target-triggers";
const branch = t("chat.chatInput.branch");
const dirty = t("chat.draftDirtyNotice.shortLabel");
const computer = t("chat.chatInput.machines.thisComputer");
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (name: string) => openUnit(unit, {}, { case: `${unit}-${name}` });

type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("mobile draft target triggers", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the labelled row and controls in React ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id, props } of mobileDraftTargetCases()) {
        const parts = [id, `${id}-project`, ...(props.machineOptions?.length ? [`${id}-machine`] : []), ...(props.showBranchSelector ? [`${id}-branch`] : [])];
        for (const part of parts) {
          const row: ReferenceRow | undefined = reference.nodes.find((node: ReferenceRow) => node.testID === part);
          expect(row).toBeDefined();
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height }, { id: part, height: row?.bounds.height });
          expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, { id: part, fill: row?.background });
        }
      }
      const kind = t("chat.draftKind.lead");
      expect(app.texts()).toContain(kind);
      expect(reference.nodes.some((node: ReferenceRow) => node.text?.includes(kind))).toBe(true);
    });
  }

  test("machine, project and branch are separately named keyboard buttons", async () => {
    const app = await openCase("remote");
    for (const [part, name] of [["machine", "Workshop"], ["project", "Writer"], ["branch", "main"]] as const) {
      const button = app.accessibility(target(`remote-${part}`));
      expect(button?.role).toBe("button");
      expect(button?.name).toBe(name);
      expect(button?.disabled).toBe(false);
      await app.keyboard.press("tab");
      await app.keyboard.press("enter");
      expect(probeCount(app, `${unit}-remote:${part}`)).toBe(1);
    }
    await app.press(target("remote-project"));
    expect(probeCount(app, `${unit}-remote:project`)).toBe(2);
  });

  test("project-only mode and unlabelled targets retain their names", async () => {
    const app = await openUnit(unit);
    expect(app.count(target("chat-machine"))).toBe(0);
    expect(app.count(target("chat-branch"))).toBe(0);
    expect(app.accessibility(target("chat-project"))?.name).toBe(t("chat.chatInput.chooseProject"));
    expect(app.accessibility(target("path-label-project"))?.name).toBe("writer");
    expect(app.accessibility(target("machine-unlisted-machine"))?.name).toBe(computer);
    expect(app.accessibility(target("branch-unlabelled-branch"))?.name).toBe(branch);
    expect(app.accessibility(target("dirty-unlabelled-branch"))?.name).toBe(`${branch} · ${dirty}`);
    expect(app.accessibility(target("dirty-branch"))?.name).toBe(`main · ${dirty}`);
  });

  test("warnings do not disable their pickers", async () => {
    const app = await openUnit(unit);
    await app.press(target("remote-unavailable-machine"));
    await app.press(target("dirty-branch"));
    expect(probeCount(app, `${unit}-remote-unavailable:machine`)).toBe(1);
    expect(probeCount(app, `${unit}-dirty:branch`)).toBe(1);
  });

  test("folder destination and saved draft controls are composed alongside the kind toggle", async () => {
    const folder = await openCase("folder");
    expect(folder.texts()).toContain(t("sessions.sidebar.folderItem.draftDestination", { folderName: "Release notes" }));
    const one = await openCase("one-draft");
    expect(one.accessibility(target("one-draft-drafts"))?.name).toBe(t("chat.draftTarget.drafts.triggerSingle", { count: 1 }));
    await one.press(target("one-draft-drafts"));
    expect(one.texts()).toContain(t("chat.draftTarget.drafts.heading"));
    await one.press(target("one-draft-drafts-row-draft-release"));
    expect(probeCount(one, `${unit}-one-draft-draft:draft-release`)).toBe(1);
    const two = await openCase("two-drafts-lead");
    expect(two.accessibility(target("two-drafts-lead-drafts"))?.name).toBe(t("chat.draftTarget.drafts.triggerPlural", { count: 2 }));
    expect(two.accessibility(target("two-drafts-lead-kind-lead"))?.pressed).toBe("true");
    await two.press(target("two-drafts-lead-kind-session"));
    expect(two.accessibility(target("two-drafts-lead-kind-session"))?.pressed).toBe("true");
    expect(probeCount(two, `${unit}-two-drafts-lead-lead:false`)).toBe(1);
  });

  test("labels fold machine first, then branch, then project, and keep their names", async () => {
    const shown = (app: Awaited<ReturnType<typeof openCase>>, name: string) =>
      ["machine", "branch", "project"].filter((part) => app.count(target(`${name}-${part}-label`)) > 0);
    const roomy = await openCase("main");
    expect(shown(roomy, "main")).toEqual(["branch", "project"]);
    const tight = await openCase("remote");
    await tight.waitUntil(() => tight.count(target("remote-machine-label")) === 0);
    expect(shown(tight, "remote")).toEqual(["branch", "project"]);
    const narrow = await openCase("narrow");
    await narrow.waitUntil(() => narrow.count(target("narrow-project-label")) === 0);
    expect(shown(narrow, "narrow")).toEqual([]);
    expect(narrow.accessibility(target("narrow-project"))?.name).toBe("Архів матеріалів для наступного випуску");
  });

  test("a long name is cut at 32% of the row", async () => {
    const app = await openCase("path-long");
    await app.waitUntil(() => (app.layout(target("path-long-branch-label"))?.width ?? 0) > 0);
    expect(Math.abs((app.layout(target("path-long-branch-label"))?.width ?? 0) - (600 - 4) * 0.32)).toBeLessThan(1);
    expect(app.accessibility(target("path-long-branch"))?.name).toBe("feature/keep-every-label-readable-on-a-phone-and-a-foldable");
  });
});
