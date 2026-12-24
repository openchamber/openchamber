import { host, signal, View } from "nsh";

import { useSkillsStore } from "@/stores/useSkillsStore";

import { Button } from "../../src/ui/button";
import { SkillsPage } from "../../src/ui/skills-page";
import type { SkillsPageProps } from "../../src/ui/skills-page";
import { builtInSkill, loadingSkill, makeSkill, secondSkill, selectionFor, skillDraftFixture, skillFileContents, skillReference, skillsPageStates } from "../../src/ui/skills-page.states";
import { probe } from "../probe";

type Draft = SkillsPageProps["skillDraft"];
const labels = {
  find: "Find in file", next: "Next match", previous: "Previous match", replace: "Replace", replaceAll: "Replace all",
  close: "Close", caseSensitive: "Match case", wholeWord: "Match whole word", regex: "Regular expression",
};

export function SkillsPageFixture() {
  const frame = skillsPageStates.find(({ id }) => id === host.params.state) ?? skillsPageStates[0];
  const { id, options } = frame;
  useSkillsStore.setState({ policiesByDirectory: { [options.noCheckout ? "__default__" : "/repo"]: [] } });
  const first = makeSkill(options);
  const entries = [first, secondSkill, builtInSkill, loadingSkill].filter((entry, index, list) => list.findIndex((candidate) => candidate.name === entry.name) === index);
  const skills = signal(options.kind === "unread" || options.kind === "stale" ? [] : entries);
  const selected = signal(selectionFor(options));
  const loaded = signal(options.kind !== "unread");
  const draft = signal<Draft>(options.kind === "draft" ? skillDraftFixture(options) : null);
  const files = signal(options.files ? [skillReference] : []);
  const text = signal(skillFileContents(options));
  let persisted = "initial";
  let finishSave: (() => void) | undefined;
  let finishLoad: (() => void) | undefined;

  return (
    <View testID="fixture" class="items-start bg-background p-4 text-foreground">
      <View class="flex-row gap-1">
        <Button testID={`${id}-refresh`} size="xs" label="Refresh fixture" onPress={() => { skills.set(entries.map((entry) => ({ ...entry }))); loaded.set(true); }} />
        <Button testID={`${id}-gone`} size="xs" label="Clear skill list" onPress={() => { skills.set([]); loaded.set(true); }} />
        <Button testID={`${id}-select-two`} size="xs" label="Select second" onPress={() => selected.set(secondSkill.name)} />
        <Button testID={`${id}-select-loading`} size="xs" label="Select loading" onPress={() => selected.set(loadingSkill.name)} />
        <Button testID={`${id}-select-draft`} size="xs" label="Select draft" onPress={() => { draft.set(skillDraftFixture(options)); selected.set("new-skill"); }} />
        <Button testID={`${id}-finish-write`} size="xs" label="Finish write" onPress={() => finishSave?.()} />
        <Button testID={`${id}-finish-read`} size="xs" label="Finish read" onPress={() => finishLoad?.()} />
      </View>
      <View testID={id} style={{ width: frame.width, height: frame.height, direction: frame.direction }} class="flex-col">
        <SkillsPage testID={id} view={options.kind === "catalog" ? "catalog" : "installed"}
          skills={skills()} skillsLoaded={loaded()} selectedSkillName={selected()} skillDraft={draft()}
          settingsDirectory={options.noCheckout ? null : "/repo"} hasSettingsCheckout={!options.noCheckout} editorSearchLabels={labels}
          setSelectedSkill={(name) => { selected.set(name); probe(`${id}:selected:${name}`)(); }}
          setSkillDraft={draft.set}
          getSkillDetail={async (name) => {
            if (name === "loading") return new Promise((resolve) => { finishLoad = () => resolve(null); });
            return { name, sources: { md: { exists: true, path: first.path, dir: "/repo", fields: ["description"], supportingFiles: files(), description: name, instructions: name === "one" ? persisted : "second text" } } };
          }}
          createSkill={async (input, directory) => {
            probe(`${id}:create:${directory}:${JSON.stringify(input)}`)();
            if (options.create === "pending") return new Promise(() => undefined);
            if (options.create === "fail") return false;
            skills.set([...skills(), { ...first, id: input.name, name: input.name, path: `/repo/${input.name}/SKILL.md` }]);
            return true;
          }}
          updateSkill={async (name, input, directory) => {
            probe(`${id}:save:${name}:${directory}:${input.description}:${input.instructions ?? ""}`)();
            if (options.save === "fail") return false;
            if (options.save !== "pending") return true;
            return new Promise((resolve) => {
              finishSave = () => {
                persisted = `${input.instructions ?? ""}\n`;
                skills.set(skills().map((entry) => ({ ...entry })));
                resolve(true);
              };
            });
          }}
          readSupportingFile={async (name, path, directory) => {
            probe(`${id}:read:${name}:${directory}:${path}`)();
            if (options.file === "failure") throw new Error("Host unavailable");
            if (options.file === "pending") return new Promise(() => undefined);
            return text();
          }}
          writeSupportingFile={async (name, path, content, directory) => {
            probe(`${id}:file:${name}:${directory}:${path}:${JSON.stringify(content)}`)();
            text.set(content);
            if (!files().some((file) => file.path === path)) files.set([...files(), { name: path, path, fullPath: `/repo/one/${path}` }]);
            return true;
          }}
          deleteSupportingFile={async (name, path, directory) => {
            probe(`${id}:delete:${name}:${directory}:${path}`)();
            if (options.remove === "pending") return new Promise(() => undefined);
            if (options.remove === "fail") return false;
            files.set(files().filter((file) => file.path !== path));
            return true;
          }} />
      </View>
    </View>
  );
}
