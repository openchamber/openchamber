import { useLayoutEffect, useState } from "react";

import { SkillsPage } from "@/components/sections/skills/SkillsPage";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { SettingsDirectoryContext } from "@/hooks/useSettingsDirectory";
import { useI18n } from "@/lib/i18n";
import { useSkillsStore } from "@/stores/useSkillsStore";

import { builtInSkill, loadingSkill, makeSkill, secondSkill, selectionFor, skillDraftFixture, skillFileContents, skillReference, skillsPageStates } from "../../../src/ui/skills-page.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const frame = skillsPageStates.find(({ id }) => id === params.get("state")) ?? skillsPageStates[0];
const { id, options } = frame;
const first = makeSkill(options);
const entries = [first, secondSkill, builtInSkill, loadingSkill].filter((entry, index, list) => list.findIndex((candidate) => candidate.name === entry.name) === index);
const directory = options.noCheckout ? null : "/repo";
const directoryKey = directory ?? "__default__";

function Frame() {
  const { t } = useI18n();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [controls] = useState<{ finishSave?: () => void; finishLoad?: () => void }>({});
  const refresh = () => useSkillsStore.setState({ skillsByDirectory: { [directoryKey]: entries.map((entry) => ({ ...entry })) } });
  useLayoutEffect(() => {
    let persisted = "initial";
    let contents = skillFileContents(options);
    let files = options.files ? [skillReference] : [];
    const originalFetch = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request.toString(), location.href).pathname;
      if (path.startsWith("/api/")) return Promise.resolve(Response.json({}, { status: 503 }));
      return originalFetch(request, init);
    };
    useSkillsStore.setState({
      selectedSkillName: selectionFor(options),
      skillDraft: options.kind === "draft" ? skillDraftFixture(options) : null,
      skillsByDirectory: options.kind === "unread" ? {} : { [directoryKey]: options.kind === "stale" ? [] : entries },
      getSkillByName: (name) => useSkillsStore.getState().skillsByDirectory[directoryKey]?.find((entry) => entry.name === name),
      policiesByDirectory: { [directoryKey]: [] },
      getSkillDetail: async (name) => {
        if (name === "loading") return new Promise((resolve) => { controls.finishLoad = () => resolve(null); });
        return { name, sources: { md: { exists: true, path: first.path, dir: "/repo", fields: ["description"], supportingFiles: files, description: name, instructions: name === "one" ? persisted : "second text" } } };
      },
      createSkill: async (input) => {
        if (options.create === "pending") return new Promise(() => undefined);
        if (options.create === "fail") return false;
        useSkillsStore.setState({ skillsByDirectory: { [directoryKey]: [...entries, { ...first, id: input.name, name: input.name, path: `/repo/${input.name}/SKILL.md` }] } });
        return true;
      },
      updateSkill: async (_name, input) => {
        if (options.save === "fail") return false;
        if (options.save !== "pending") return true;
        return new Promise((resolve) => {
          controls.finishSave = () => {
            persisted = `${input.instructions ?? ""}\n`;
            refresh();
            resolve(true);
          };
        });
      },
      readSupportingFile: async () => {
        if (options.file === "failure") throw new Error("Host unavailable");
        if (options.file === "pending") return new Promise(() => undefined);
        return contents;
      },
      writeSupportingFile: async (_name, path, content) => {
        contents = content;
        if (!files.some((file) => file.path === path)) files = [...files, { name: path, path, fullPath: `/repo/one/${path}` }];
        return true;
      },
      deleteSupportingFile: async (_name, path) => {
        if (options.remove === "pending") return new Promise(() => undefined);
        if (options.remove === "fail") return false;
        files = files.filter((file) => file.path !== path);
        return true;
      },
    });
    setReady(true);
    return () => { window.fetch = originalFetch; };
  }, [controls]);
  return (
    <div className="flex flex-col items-start bg-background p-4 text-foreground">
      <div className="flex gap-1">
        <Button data-testid={`${id}-refresh`} size="xs" onClick={refresh}>Refresh fixture</Button>
        <Button data-testid={`${id}-gone`} size="xs" onClick={() => useSkillsStore.setState({ skillsByDirectory: { [directoryKey]: [] } })}>Clear skill list</Button>
        <Button data-testid={`${id}-select-two`} size="xs" onClick={() => useSkillsStore.setState({ selectedSkillName: secondSkill.name })}>Select second</Button>
        <Button data-testid={`${id}-select-loading`} size="xs" onClick={() => useSkillsStore.setState({ selectedSkillName: loadingSkill.name })}>Select loading</Button>
        <Button data-testid={`${id}-select-draft`} size="xs" onClick={() => useSkillsStore.setState({ skillDraft: skillDraftFixture(options), selectedSkillName: "new-skill" })}>Select draft</Button>
        <Button data-testid={`${id}-finish-write`} size="xs" onClick={() => controls.finishSave?.()}>Finish write</Button>
        <Button data-testid={`${id}-finish-read`} size="xs" onClick={() => controls.finishLoad?.()}>Finish read</Button>
      </div>
      <div ref={setPortal} data-testid={id} dir={frame.direction} style={{ width: frame.width, height: frame.height, position: "relative", transform: "translateZ(0)" }}>
        <Tagger apply={(root) => {
          const unit = root.querySelector(`[data-testid="${id}"]`);
          if (!unit) return;
          const tag = (node: Element | null | undefined, suffix: string) => node?.setAttribute("data-testid", `${id}-${suffix}`);
          tag(unit.querySelector('[data-settings-item="skills.basic-information"]'), "basic");
          tag(unit.querySelector('[data-settings-item="skills.instructions"]'), "instructions");
          tag(unit.querySelector('[data-settings-item="skills.supporting-files"]'), "files");
          tag(unit.querySelector(`input[placeholder="${CSS.escape(t("settings.skills.page.field.skillNamePlaceholder"))}"]`), "name");
          tag(unit.querySelector('[data-slot="select-trigger"]'), "location");
          tag(unit.querySelector("textarea"), "description");
          tag(unit.querySelector('[data-settings-item="skills.instructions"] .cm-content'), "editor");
          tag(unit.querySelector(`button[aria-label="${CSS.escape(t("documentToolbar.preview"))}"]`), "preview");
          const file = [...unit.querySelectorAll("span")].find((node) => node.textContent === skillReference.path);
          const fileRow = file?.parentElement;
          tag(fileRow, "file-0");
          tag(fileRow?.querySelector("button"), "delete-file-0");
          const dialog = unit.querySelector('[data-slot="dialog-content"]');
          const isDelete = dialog?.querySelector("h2")?.textContent === t("settings.skills.page.deleteFileDialog.title");
          tag(dialog, isDelete ? "delete-dialog" : "file-dialog");
          tag(dialog?.querySelector(".cm-content"), "file-editor");
          tag(dialog?.querySelector("input"), "file-path");
          for (const button of unit.querySelectorAll("button")) {
            const text = button.textContent?.trim();
            if (text === t("settings.skills.page.actions.addFile")) tag(button, "add-file");
            if (text === t("settings.skills.page.actions.createSkill") || text === t("settings.common.actions.saving")) tag(button, "create");
          }
          for (const button of dialog?.querySelectorAll("button") ?? []) {
            const text = button.textContent?.trim();
            if (text === t("settings.common.actions.close") && !button.querySelector("svg")) tag(button, "file-close");
            if (text === t("settings.skills.page.actions.createFile")) tag(button, "file-create");
            if (text === t("settings.common.actions.delete")) tag(button, "delete-confirm");
            if (text === t("settings.common.actions.cancel")) tag(button, isDelete ? "delete-cancel" : "file-cancel");
          }
        }} />
        {portal && ready ? (
          <OverlayContainerContext.Provider value={portal}>
            <SettingsDirectoryContext.Provider value={directory}>
              <SkillsPage view={options.kind === "catalog" ? "catalog" : "installed"} />
            </SettingsDirectoryContext.Provider>
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function SkillsPageFixture() {
  return <LogoProviders><Frame /></LogoProviders>;
}
