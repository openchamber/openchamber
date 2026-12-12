import { cleanup, host, signal, View } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ConflictDialog } from "../../src/ui/conflict-dialog";
import type { ConflictDialogProps } from "../../src/ui/conflict-dialog";
import { conflictDialogState, fixturePrompts, loadFixtureConflict, promptLoadError } from "../../src/ui/conflict-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function ConflictDialogFixture() {
  const state = conflictDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const { id, locale, direction, directory, operation, conflictFiles } = state;
  const open = signal(state.open);
  const ready = signal(locale === "en");
  if (!ready()) void showLocale(locale).then(() => ready.set(true));

  const report = (name: string) => probe(`${id}:${name}`)();
  const switchSession = host.params.switchSession === "during-prompts";
  const expectedPrompt = `Investigate the ${operation} conflict at ${state.details.headInfo || (operation === "merge" ? "MERGE_HEAD" : "REBASE_HEAD")}.`;
  const checkPrompt = (text: string | null | undefined, mode: string | undefined) => {
    if (text === expectedPrompt && mode === "replace") report("valid-prompt");
  };
  const checkParts = (parts: Parameters<NonNullable<ConflictDialogProps["setPendingSyntheticParts"]>>[0] | undefined) => {
    const cmd = operation === "merge" ? "git commit --no-edit" : "git rebase --continue";
    const expectedInstructions = `Inspect ${operation} in ${directory} (${state.details.headInfo || "N/A"}) before running ${cmd}.`;
    const expectedPayload = `${operation} conflict context (JSON)\n${JSON.stringify({
      directory,
      operation: state.details.operation,
      headInfo: state.details.headInfo,
      statusPorcelain: state.details.statusPorcelain,
      unmergedFiles: state.details.unmergedFiles,
      diff: state.details.diff,
    }, null, 2)}`;
    if (parts?.length === 2 && parts.every((part) => part.synthetic)
      && parts[0].text === expectedInstructions && parts[1].text === expectedPayload) report("valid-parts");
  };

  const previous = useSessionUIStore.getState();
  useSessionUIStore.setState({
    currentSessionId: state.activeSession ? "conflict-fixture-session" : null,
    openNewSessionDraft: (options) => {
      report("draft");
      if (options?.directoryOverride === directory) report("valid-draft-directory");
      checkPrompt(options?.initialPrompt, "replace");
      checkParts(options?.syntheticParts);
    },
  });
  cleanup(() => useSessionUIStore.setState({
    currentSessionId: previous.currentSessionId,
    openNewSessionDraft: previous.openNewSessionDraft,
  }));

  const getConflictDetails = () => loadFixtureConflict(state);
  const loadMagicPrompts: NonNullable<ConflictDialogProps["loadMagicPrompts"]> = async () => {
    report("prompts");
    if (switchSession) useSessionUIStore.setState({ currentSessionId: "conflict-fixture-other-session" });
    if (state.promptError) throw new Error(promptLoadError);
    return {
      render: (key, values) => {
        const template = key === "git.conflict.resolve.visible" || key === "git.conflict.resolve.instructions"
          ? fixturePrompts[key]
          : "";
        return Object.entries(values ?? {}).reduce(
          (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
          template,
        );
      },
    };
  };

  return (
    <View testID="fixture" class="w-full flex-1 items-start bg-background text-foreground" style={{ direction }}>
      {ready() && (
        <>
          {!open() && (
            <View class="p-4">
              <Button
                testID={`${id}-trigger`}
                variant="outline"
                label={t("gitView.conflict.detectedTitle", { operation: t(operation === "merge" ? "gitView.operation.merge" : "gitView.operation.rebase") })}
                onPress={() => { report("open"); open.set(true); }}
              />
            </View>
          )}
          <ConflictDialog
            testID={id}
            open={open()}
            onOpenChange={(next) => {
              report(next ? "open" : "close");
              open.set(next);
            }}
            directory={directory}
            operation={operation}
            conflictFiles={conflictFiles}
            getConflictDetails={getConflictDetails}
            loadMagicPrompts={loadMagicPrompts}
            setPendingInputText={(text, mode) => { report("input"); checkPrompt(text, mode); }}
            setPendingSyntheticParts={(parts) => { report("parts"); checkParts(parts); }}
            onAbort={probe(`${id}:abort`)}
            onClearState={probe(`${id}:clear`)}
            onNavigatedToChat={probe(`${id}:navigate`)}
          />
          {state.promptError && <Toaster testIDs={{ "toast-1": `${id}-toast` }} />}
        </>
      )}
    </View>
  );
}
