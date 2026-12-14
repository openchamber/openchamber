import { signal, View } from "nsh";
import { compileGuestToolRules } from "@/lib/guests/tool-presentation";
import { useUIStore } from "@/stores/useUIStore";

import { label, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ToolPartContent } from "../../src/ui/tool-part-content";
import { toolFixtureDirectory, toolFixtureGuest, toolPatchFiles, toolRowParts, toolRowStates } from "../../src/ui/tool-part-content.states";
import { probe } from "../probe";

const [presentation] = compileGuestToolRules([toolFixtureGuest]);

function Sample(props: { sample: (typeof toolRowStates)[number] }) {
  const { id, key, width, dir } = props.sample;
  const expanded = signal(false);
  const stopped = signal(false);
  const part = () => toolRowParts[key === "background" && stopped() ? "stopped" : key];
  const summary = () => key === "edit" ? { description: "src/change.ts", descriptionPath: "src/change.ts", diffStats: { added: 1, removed: 1 } }
    : key === "write" ? { description: "src/new.ts", descriptionPath: "src/new.ts", writeLineCount: 2 } : undefined;
  const editor = key === "edit" || key === "write";
  return (
    <View testID={`${id}-frame`} style={{ width, direction: dir }}>
      <ToolPartContent testID={id} part={part()} isExpanded={expanded()} isMobile={key === "read"} animateTailText={false}
        currentDirectory={toolFixtureDirectory} summary={summary()} presentation={key === "guest" ? presentation : undefined}
        onToggle={(toolId) => { const next = !expanded(); probe(`toggle:${toolId}:${next}`)(); expanded.set(next); }}
        onExpandIntent={() => probe(`expand-intent:${key}`)()}
        failureReason={key === "error" ? "Could not read the input" : undefined}
        header={key === "background" && !stopped() ? {
          label: "background", durationUnknown: true, stop: {
            ariaLabel: t("chat.backgroundShells.stopAria", { command: "printf" }),
            onStop: () => { probe("stop:background")(); stopped.set(true); },
          },
        } : key === "stopped" || stopped() ? { label: "stopped" } : undefined}
        openMainTarget={editor ? () => probe(`main:${key}`)() : undefined}
        openQuickTarget={editor ? () => probe(`quick:${key}`)() : undefined}
        openApplyPatchFile={key === "patch" ? (file) => probe(`patch:${file.file}`)() : undefined}
        patchFileEntries={key === "patch" ? toolPatchFiles.map((file) => ({
          file, path: file.file.replace("/workspace/", ""), name: file.file.slice(file.file.lastIndexOf("/") + 1),
          added: file.additions, removed: file.deletions,
        })) : undefined}
        subagentSessionId={key === "task" ? "fixture-subtask" : undefined}
        completion={key === "missing" ? { status: "failed", retry: () => probe("retry:missing")() } : undefined}
      />
    </View>
  );
}

export function ToolPartContentFixture() {
  useUIStore.setState({ showToolFileIcons: true });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row gap-2">
        <Button testID="tool-locale" label={label("he")} onPress={() => void showLocale("he")} />
        <Button testID="tool-icons" label="Toggle file icons"
          onPress={() => useUIStore.setState((state) => ({ showToolFileIcons: !state.showToolFileIcons }))} />
      </View>
      {toolRowStates.map((sample) => <Sample sample={sample} />)}
    </View>
  );
}
