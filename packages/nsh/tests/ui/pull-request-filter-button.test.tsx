import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import type { PullRequestFilter } from "@/components/views/git/pullRequestFilter";

import { pullRequestFilterFrames } from "../../src/ui/pull-request-filter-button.states";
import interactions from "../../units/pull-request-filter-button/interactions.json";
import reactDark from "../../units/pull-request-filter-button/react.dark.layout.json";
import reactLight from "../../units/pull-request-filter-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "pull-request-filter-button";
const base = `${unit}-base`;
const network = `${unit}-network`;
const mobile = `${unit}-mobile`;
const stale = `${unit}-stale`;
const taken = `${unit}-both-taken`;
const limit = `${unit}-limit`;
const searchLabels = "Search labels";
const partNames: readonly (readonly [RegExp, string])[] = [
  [/^.*-mobile-close$/, "id:panel-close"],
  [/^(.*-mobile)-panel$/, "id:$1-sheet"],
  [/^.*-panel$/, "role:menu"],
  [/^(.*)-labels$/, "id:$1-labels-toggle"],
  [/^(.*)-labels-search$/, `id:$1-labels-root >> label:${searchLabels}`],
  [/^.*-label-([^-]+)$/, "role:option[$1]"],
  [/^.*-labels-clear$/, "role:option[Clear]"],
];
const id = (value: string) => {
  const renamed = partNames.find(([name]) => name.test(value));
  return renamed ? value.replace(renamed[0], renamed[1]) : `id:${value}`;
};
const openFrame = (state: string) => openUnit(unit, {}, { state });
const node = (app: App, value: string) => app.accessibility(id(value));

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  text: string | null;
  background: string | null;
  states: { hover: { background: string | null } };
};
const lightNodes: readonly ReferenceNode[] = reactLight.nodes;
const darkNodes: readonly ReferenceNode[] = reactDark.nodes;

const defaultFilter: PullRequestFilter = { status: "open", people: "any", repository: "", author: "", labels: [] };
async function expectChange(app: App, frame: string, changes: Partial<PullRequestFilter>) {
  await app.waitUntil(() => probeCount(app, frame) === 1);
  expect(probeCount(app, `${frame}:${JSON.stringify({ ...defaultFilter, ...changes })}`)).toBe(1);
}

function expectChoices(app: App, frame: string, groups: readonly (readonly string[])[], role: string) {
  groups.forEach((labels, group) => {
    labels.forEach((name, option) => {
      expect(node(app, `${frame}-group-${group}-option-${option}`)).toMatchObject({ role, name });
    });
  });
}

const statusNames = ["All", "Open", "Draft", "Merged", "Closed"];
const peopleNames = ["Anyone", "Assigned to me", "Created by me", "Review requested"];

describe("PullRequestFilterButton", () => {
  for (const [scheme, nodes] of [["light", lightNodes], ["dark", darkNodes]] as const) {
    test(`every closed trigger matches React's height and fill in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id: frame } of pullRequestFilterFrames(undefined)) {
        const expected = nodes.find((entry) => entry.testID === frame);
        expect(expected).toBeDefined();
        expect(app.count(id(frame))).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(id(frame))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id: frame, fill: app.viewStyle(id(frame))?.backgroundColor ?? null }, { id: frame, fill: expected?.background });
      }
    });
  }

  test("matches tagged React text and names every icon-only trigger", async () => {
    const app = await openUnit(unit);
    for (const entry of lightNodes) {
      if (entry.text) expect(app.texts()).toContain(entry.text);
    }
    for (const { id: frame } of pullRequestFilterFrames(undefined)) {
      expect(node(app, frame)).toMatchObject({ role: "button", disabled: false });
    }
    expect(node(app, base)).toMatchObject({ name: "Filter", pressed: "false" });
    expect(node(app, stale)).toMatchObject({ name: "Filter: fork/project · octocat · retired", pressed: "true" });
    expect(node(app, taken)).toMatchObject({ name: "Filter: is:merged · author:octocat", pressed: "true" });
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openFrame(scenario.from);
      await app.waitFor(id(scenario.from));
      for (const step of scenario.steps) {
        if ("press" in step && step.press !== undefined) await app.press(id(step.press));
        if ("hover" in step) await app.hover(id(step.hover));
        if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase().replace(/^arrow/, ""));
        if ("type" in step && step.type !== undefined) await app.type(id(step.type), step.text);
        if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(id(step.waitFor));
      }

      switch (scenario.id) {
        case "desktop-open":
          expect(node(app, base)?.expanded).toBe(true);
          expect(node(app, `${base}-panel`)?.role).toBe("menu");
          expectChoices(app, base, [statusNames, peopleNames], "menuitemradio");
          expect(node(app, `${base}-group-0-option-1`)?.checked).toBe("true");
          expect(node(app, `${base}-group-1-option-0`)?.checked).toBe("true");
          expect(app.shows(id(`${base}-labels`))).toBe(false);
          expect(app.shows(id(`${base}-clear-all`))).toBe(false);
          break;
        case "hover-trigger":
          expectReactBox({ id: base, hover: app.viewStyle(id(base))?.backgroundColor ?? null }, {
            id: base, hover: lightNodes.find((entry) => entry.testID === base)?.states.hover.background,
          });
          expect(probeCount(app, base)).toBe(0);
          break;
        case "escape-returns-focus":
          await app.waitUntil(() => !app.shows(id(`${base}-panel`)));
          expect(probeCount(app, base)).toBe(0);
          await app.keyboard.press("enter");
          await app.waitFor(id(`${base}-panel`));
          break;
        case "focus-trigger":
          await app.keyboard.press("enter");
          await app.waitFor(id(`${base}-panel`));
          expect(probeCount(app, base)).toBe(0);
          break;
        case "keyboard-status":
          await expectChange(app, base, { status: "draft" });
          expect(node(app, base)?.name).toBe("Filter: Draft");
          break;
        case "people-choice":
          await expectChange(app, base, { people: "reviewRequested" });
          expect(node(app, base)?.name).toBe("Filter: Review requested");
          break;
        case "taken-groups":
          for (const [group, names] of [statusNames, peopleNames].entries()) {
            for (const option of names.keys()) {
              const row = `${taken}-group-${group}-option-${option}`;
              expect(node(app, row)).toMatchObject({ disabled: true, checked: "false" });
              await expect(app.press(id(row))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
            }
          }
          expect(probeCount(app, taken)).toBe(0);
          expect(app.texts()).toContain("Status · is:merged");
          expect(app.texts()).toContain("People · author:octocat");
          expect(node(app, `${taken}-clear-all`)).toMatchObject({ role: "menuitem", name: "Clear filters" });
          break;
        case "clear-taken-groups":
          await expectChange(app, taken, {});
          expect(node(app, taken)?.name).toBe("Filter: is:merged · author:octocat");
          break;
        case "repository-choice":
          await expectChange(app, network, { repository: "fork/project" });
          expect(node(app, network)?.name).toBe("Filter: fork/project");
          break;
        case "author-choice":
          await expectChange(app, network, { author: "octocat" });
          expect(node(app, network)?.name).toBe("Filter: octocat");
          break;
        case "labels-expanded":
          expectChoices(app, network, [statusNames, peopleNames, ["All", "upstream/project", "fork/project"], ["All", "nebula", "octocat"]], "menuitemradio");
          expect(node(app, `${network}-labels`)).toMatchObject({ role: "menuitem", name: "Labels", expanded: true });
          expect(app.count(id(`${network}-labels-search`))).toBeGreaterThan(0);
          expect(node(app, `${network}-label-bug`)).toMatchObject({ role: "option", name: "bug" });
          expect(node(app, `${network}-label-docs`)).toMatchObject({ role: "option", name: "docs" });
          expect(app.layout(id(`${network}-label-bug`))?.y).toBeLessThan(app.layout(id(`${network}-label-docs`))?.y ?? 0);
          expect(app.count(id(`${network}-label-bug`))).toBe(1);
          break;
        case "label-keyboard-choice":
          await expectChange(app, network, { labels: ["bug"] });
          expect(node(app, network)?.name).toBe("Filter: bug");
          expect(node(app, `${network}-labels-clear`)).toMatchObject({ role: "option", name: "Clear" });
          break;
        case "label-no-results":
          expect(app.texts()).toContain("No labels");
          expect(app.shows(id(`${network}-label-bug`))).toBe(false);
          expect(probeCount(app, network)).toBe(0);
          break;
        case "stale-label-clear":
          await expectChange(app, stale, { repository: "fork/project", author: "octocat" });
          expectChoices(app, stale, [statusNames, peopleNames, ["All", "fork/project"], ["All", "octocat"]], "menuitemradio");
          expect(node(app, stale)?.name).toBe("Filter: fork/project · octocat");
          expect(app.shows(id(`${stale}-labels`))).toBe(false);
          break;
        case "label-limit":
          expect(node(app, `${limit}-label-blocked`)).toMatchObject({ role: "option", name: "blocked", disabled: true });
          await expect(app.press(id(`${limit}-label-blocked`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, limit)).toBe(0);
          expect(app.texts()).toContain("Up to 20 labels");
          break;
        case "narrow-open":
          expect(node(app, `${scenario.from}-panel`)?.role).toBe("menu");
          expect(node(app, scenario.from)?.name).toContain("تحسين طريقة عرض طلبات السحب");
          break;
        case "rtl-open":
          expect(node(app, `${scenario.from}-panel`)?.role).toBe("menu");
          expect(node(app, `${scenario.from}-group-0-option-0`)?.name).toBe("الكل");
          expect(node(app, scenario.from)?.name).toContain("تحسين طريقة عرض طلبات السحب");
          break;
        case "mobile-open":
          expect(node(app, `${mobile}-panel`)).toMatchObject({ role: "dialog", name: "Filter" });
          expect(node(app, `${mobile}-close`)).toMatchObject({ role: "button", name: "Close" });
          expectChoices(app, mobile, [statusNames, peopleNames], "button");
          break;
        case "mobile-select-and-close":
          await expectChange(app, mobile, { status: "merged" });
          expect(node(app, mobile)?.name).toBe("Filter: Merged");
          await app.waitUntil(() => !app.shows(id(`${mobile}-panel`)));
          break;
        default:
          throw new Error(`Missing assertion for ${scenario.id}`);
      }
    });
  }
});
