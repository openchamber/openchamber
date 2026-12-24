import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { REVIEW, snippetsPageStates } from "../../src/ui/snippets-page.states";
import interactions from "../../units/snippets-page/interactions.json";
import reactDark from "../../units/snippets-page/react.dark.layout.json";
import reactLight from "../../units/snippets-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { withoutTriggerSheen } from "../helpers/react-box";
import { expectReferenceBoxes } from "../helpers/react-reference";

type Step = { press?: string; hover?: string; key?: string; type?: string; text?: string; waitFor?: string; focus?: string };

const EDIT = "snippets-page-edit";
const selector = (id: string, part: string) => `id:${id}-${part}`;
const openState = async (state = EDIT) => {
  const app = await openUnit("snippets-page", {}, { state });
  await app.waitFor(selector(state, "frame"));
  return app;
};
const count = (app: App, id: string, action: string, ...args: unknown[]) => probeCount(app, `${id}:${action}:${JSON.stringify(args)}`);
const tabs = (total: number) => async (app: App) => {
  for (let i = 0; i < total; i += 1) await app.keyboard.press("tab");
};

async function play(id: string, focus?: (app: App, target: string) => Promise<void>) {
  const interaction = interactions.find((entry) => entry.id === id);
  if (!interaction) throw new Error(`Missing scenario: ${id}`);
  const app = await openState(interaction.from);
  const steps: readonly Step[] = interaction.steps;
  for (const step of steps) {
    if (step.type !== undefined) await app.type(`id:${step.type}`, step.text ?? "");
    if (step.press !== undefined) await app.press(`id:${step.press}`);
    if (step.hover !== undefined) await app.hover(`id:${step.hover}`);
    if (step.key !== undefined) await app.keyboard.press(step.key.toLowerCase().replace("control+", "ctrl+"));
    if (step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
    if (step.focus !== undefined) {
      if (!focus) throw new Error(`Scenario needs a keyboard route to ${step.focus}`);
      await focus(app, step.focus);
    }
  }
  return { app, id: interaction.from };
}

const field = (part: string, name: string) => `${selector(EDIT, part)} >> label:${name}`;

describe("SnippetsPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the mounted editor matches React's boxes and text in ${scheme}`, async () => {
      const app = await openUnit("snippets-page", { colorScheme: scheme });
      for (const part of ["frame", "name", "description-input", "scope", "text", "save"]) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${EDIT}-${part}`)).toBe(true);
        expect(app.count(selector(EDIT, part))).toBe(1);
      }
      expectReferenceBoxes(app, withScopeAsReported(react));
      const referenceText = react.nodes.map((node: { text?: string }) => node.text ?? "").join("");
      for (const label of [
        "#review", REVIEW.filePath, "#rv", "#check", t("snippets.field.name"),
        t("settings.common.scope.global"), t("settings.common.field.description"), t("settings.snippets.page.field.aliases"),
        t("settings.snippets.page.field.content"), t("settings.snippets.page.content.edit"),
        t("settings.snippets.page.content.preview"), t("settings.common.actions.saveChanges"),
      ]) {
        expect(referenceText).toContain(label);
        expect(app.texts()).toContain(label);
      }
    });
  }

  for (const state of snippetsPageStates) {
    test(`${state.id} shows its selected snippet, draft or empty state`, async () => {
      const app = await openState(state.id);
      expect(app.layout(selector(state.id, "frame"))?.width).toBe(state.width);
      const snippet = state.snippets.find((item) => item.name === state.selected || item.aliases.some((alias) => alias === state.selected));
      const draft = state.draft?.name === state.selected ? state.draft : undefined;
      if (!snippet && !draft) {
        expect(app.count(selector(state.id, "empty"))).toBe(1);
        expect(app.texts()).toContain(t("settings.snippets.page.empty.title"));
        expect(app.count(selector(state.id, "save"))).toBe(0);
        return;
      }
      expect(app.value(selector(state.id, "name"))).toBe(state.editorDraft?.name ?? snippet?.name ?? draft?.name);
      expect(app.value(selector(state.id, "text-field"))).toBe(state.editorDraft?.content ?? snippet?.content ?? draft?.content ?? "");
      expect(app.enabled(selector(state.id, "save"))).toBe(Boolean(draft || state.editorDraft));
      if (snippet) expect(app.texts()).toContain(`#${snippet.name}`);
      if (state.locale === "ar") {
        expect(app.accessibility(selector(state.id, "scope"))?.name).toBe("نطاق المقتطف");
      }
    });
  }

  test("the unchanged editor exposes each control and skips the disabled save button", async () => {
    const { app } = await play("name-focused");
    expect(app.count(field("name", t("snippets.field.name")))).toBe(1);
    await app.keyboard.press("x");
    expect(app.value(selector(EDIT, "name"))).toBe("reviewx");
    const unchanged = await openState();
    expect(unchanged.accessibility(selector(EDIT, "scope"))).toMatchObject({ role: "combobox", name: t("snippets.field.scopeAria"), disabled: false });
    expect(unchanged.count(field("aliases", t("settings.snippets.page.field.aliases")))).toBe(1);
    expect(unchanged.accessibility(selector(EDIT, "aliases-remove-rv"))).toMatchObject({
      role: "button", name: t("settings.snippets.page.field.aliasRemove", { alias: "rv" }),
    });
    expect(unchanged.accessibility(selector(EDIT, "save"))).toMatchObject({
      role: "button", name: t("settings.common.actions.saveChanges"), disabled: true,
    });
    expect(unchanged.count(field("description-input", t("settings.snippets.page.field.descriptionPlaceholder")))).toBe(1);
    expect(unchanged.accessibility(selector(EDIT, "text-field"))).toMatchObject({
      name: t("settings.snippets.page.field.contentPlaceholder"), disabled: false,
    });
    expect(unchanged.value(selector(EDIT, "description-input"))).toBe(REVIEW.description);
    const step: Step | undefined = interactions.find((entry) => entry.id === "disabled-save")?.steps[0];
    expect(step?.press).toBe(`${EDIT}-save`);
    await expect(unchanged.press(`id:${step?.press}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(unchanged.storage().__probe__?.includes(`${EDIT}:update:`) ?? false).toBe(false);
  });

  test("typing preserves the draft and sends only the changed name on rename", async () => {
    const typed = await play("description-typed");
    expect(typed.app.value(selector(EDIT, "description-input"))).toBe(`${REVIEW.description} now`);
    expect(typed.app.enabled(selector(EDIT, "save"))).toBe(true);
    expect(count(typed.app, EDIT, "draft", {
      name: REVIEW.name, scope: REVIEW.source, description: `${REVIEW.description} now`, aliases: REVIEW.aliases, content: REVIEW.content,
    })).toBe(1);
    expect(count(typed.app, EDIT, "unsaved", true)).toBe(1);

    const { app } = await play("renamed");
    expect(count(app, EDIT, "update", REVIEW.name, {
      content: REVIEW.content, aliases: REVIEW.aliases, description: REVIEW.description, name: "review-full",
    })).toBe(1);
    expect(app.texts()).toContain("#review-full");
    expect(app.enabled(selector(EDIT, "save"))).toBe(false);
  });

  test("scope opens by keyboard, Escape restores trigger focus, and navigation chooses Project", async () => {
    const closed = await play("scope-closed");
    expect(closed.app.accessibility(selector(closed.id, "scope"))?.expanded).toBe(false);
    await closed.app.keyboard.press("arrowdown");
    expect(closed.app.accessibility(selector(closed.id, "scope"))?.expanded).toBe(true);
    const project = await play("project-chosen");
    expect(project.app.accessibility(selector(project.id, "scope"))?.expanded).toBe(false);
    expect(count(project.app, project.id, "draft", {
      name: REVIEW.name, scope: "project", description: REVIEW.description, aliases: REVIEW.aliases, content: REVIEW.content,
    })).toBe(1);
    const globalOnly = await play("global-only-open");
    expect(globalOnly.app.shows(selector(globalOnly.id, "scope-item-project"))).toBe(false);
  });

  test("Control+N and Control+P navigate the same scope items as the arrows", async () => {
    const next = await play("scope-next");
    expect(count(next.app, next.id, "draft", {
      name: REVIEW.name, scope: "project", description: REVIEW.description, aliases: REVIEW.aliases, content: REVIEW.content,
    })).toBe(1);
    const previous = await play("scope-previous");
    expect(previous.app.accessibility(selector(previous.id, "scope"))?.expanded).toBe(false);
    expect(previous.app.enabled(selector(previous.id, "save"))).toBe(false);
  });

  test("the normalized draft name is displayed and the raw draft is kept while typing", async () => {
    const { app, id } = await play("name-preview-hover");
    expect(app.texts()).toContain(t("snippets.name.savedAs", { name: "release-notes" }));
    expect(app.value(selector(id, "name"))).toBe("release notes");
    const content = await play("content-typed");
    expect(count(content.app, content.id, "draft", {
      name: "release notes", scope: "global", description: "", aliases: [], content: "List the changes. All of them.",
    })).toBe(1);
  });

  test("the preview shows expansion, empty, error and pending results and keeps the source when returning to Edit", async () => {
    const ready = await play("preview-ready");
    expect(count(ready.app, EDIT, "preview", REVIEW.content)).toBe(1);
    expect(ready.app.texts()).toContain(REVIEW.content.replace("{{branch}}", "feature/snippets"));
    expect(ready.app.accessibility(selector(EDIT, "preview-mode"))).toMatchObject({
      role: "button", name: t("settings.snippets.page.content.preview"), pressed: "true",
    });
    expect(ready.app.accessibility(selector(EDIT, "edit-mode"))?.pressed).toBe("false");
    expect(ready.app.accessibility(selector(EDIT, "mode"))).toMatchObject({ role: "group", name: t("settings.snippets.page.content.modeAria") });
    for (const [scenario, result] of [["preview-empty", "empty"], ["preview-error", "failed"]] as const) {
      const { app, id } = await play(scenario);
      expect(count(app, id, "preview", REVIEW.content)).toBe(1);
      expect(app.texts()).toContain(t(`settings.snippets.page.preview.${result}`));
    }
    const loading = await play("preview-loading");
    expect(count(loading.app, loading.id, "preview", REVIEW.content)).toBe(1);
    expect(loading.app.shows(selector(loading.id, "preview-ready"))).toBe(false);
    expect(loading.app.shows(selector(loading.id, "preview-empty"))).toBe(false);
    expect(loading.app.shows(selector(loading.id, "preview-failed"))).toBe(false);
    const edit = await play("edit-again");
    expect(edit.app.value(selector(EDIT, "text-field"))).toBe(REVIEW.content);
    expect(edit.app.accessibility(selector(EDIT, "edit-mode"))?.pressed).toBe("true");
    const keyboard = await play("preview-keyboard", tabs(9));
    expect(keyboard.app.accessibility(selector(EDIT, "preview-mode"))?.pressed).toBe("true");
  });

  test("the info hint has a named button and opens by hover or keyboard", async () => {
    const hover = await play("hint-open");
    await hover.app.waitFor(`text:${t("settings.snippets.page.contentHint")}`);
    const keyboard = await play("hint-keyboard", tabs(7));
    expect(keyboard.app.accessibility(selector(EDIT, "hint"))).toMatchObject({ role: "button", name: t("settings.common.infoAria") });
    await keyboard.app.waitFor(`text:${t("settings.snippets.page.contentHint")}`);
    await keyboard.app.keyboard.press("escape");
    expect(keyboard.app.texts()).not.toContain(t("settings.snippets.page.contentHint"));
  });

  test("Enter and blur add an alias, Backspace removes the last and the remove button removes only its alias", async () => {
    for (const [scenario, aliases] of [
      ["alias-added", ["rv", "check", "lint"]],
      ["alias-blur", ["rv", "check", "lint"]],
      ["alias-removed", ["check"]],
      ["alias-backspace", ["rv"]],
    ] as const) {
      const { app } = await play(scenario, tabs(6));
      expect(count(app, EDIT, "draft", {
        name: REVIEW.name, scope: REVIEW.source, description: REVIEW.description, aliases, content: REVIEW.content,
      })).toBe(1);
    }
  });

  test("creating a draft passes the normalized name and all the form fields and selects the saved snippet", async () => {
    const { app, id } = await play("created", tabs(9));
    expect(count(app, id, "create", "release-notes", "List the changes.", {
      content: "List the changes.", aliases: [], description: "", scope: "global",
    })).toBe(1);
    expect(count(app, id, "select", "release-notes")).toBe(1);
    expect(app.texts()).toContain("#release-notes");
    expect(app.enabled(selector(id, "save"))).toBe(false);
  });

  test("each validation or write failure reports its own message and leaves the draft open", async () => {
    for (const [scenario, message, wrote] of [
      ["missing-content", t("settings.snippets.page.toast.contentRequired"), false],
      ["missing-name", t("settings.snippets.page.toast.nameRequired"), false],
      ["invalid-name", t("snippets.name.invalid"), false],
      ["taken-name", t("snippets.name.taken", { name: "RV" }), false],
      ["save-conflict", t("snippets.name.taken", { name: "release-notes" }), true],
      ["save-error", t("settings.snippets.page.toast.saveFailed"), true],
    ] as const) {
      const { app, id } = await play(scenario);
      await app.waitFor(`text:${message}`);
      expect(app.storage().__probe__?.includes(`${id}:create:`) ?? false).toBe(wrote);
      expect(app.texts()).toContain(t("settings.snippets.page.title.new"));
      expect(app.enabled(selector(id, "save"))).toBe(true);
    }
  });

  test("while saving no field or action can be used and the save request runs only once", async () => {
    const { app, id } = await play("save-pending");
    expect(app.texts()).toContain(t("settings.common.actions.saving"));
    for (const control of ["name", "scope", "description-input", "aliases-input", "hint", "edit-mode", "preview-mode", "text-field", "save"]) {
      expect(app.count(selector(id, control))).toBe(1);
      expect(app.enabled(selector(id, control))).toBe(false);
    }
    await expect(app.press(selector(id, "save"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(count(app, id, "create", "release-notes", "List the changes.", {
      content: "List the changes.", aliases: [], description: "", scope: "global",
    })).toBe(1);
  });
});

/** Only the scope's trigger has the sheen the test host does not report. The pressed mode button has the same fill without one. */
function withScopeAsReported<R extends { nodes: readonly { testID: string; background: string | null }[] }>(react: R): R {
  const plain = withoutTriggerSheen(react);
  return { ...react, nodes: react.nodes.map((node, index) => node.testID === `${EDIT}-scope` ? plain.nodes[index] : node) };
}
