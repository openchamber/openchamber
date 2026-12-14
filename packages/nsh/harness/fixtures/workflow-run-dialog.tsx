import { host, platform, signal, View, windowSize } from "nsh";

import type { WorkflowArgs } from "@/lib/workflows/args";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { WorkflowRunDialog } from "../../src/ui/workflow-run-dialog";
import type { WorkflowRunRequest } from "../../src/ui/workflow-run-dialog";
import { WORKFLOW_RUN_FAILURE, workflowRunDialogState } from "../../src/ui/workflow-run-dialog.states";
import { probe } from "../probe";

export function WorkflowRunDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = workflowRunDialogState(String(host.params.unit ?? ""));
  const language = state.locale ?? "en";
  void showLocale(language);
  const request: WorkflowRunRequest = {
    title: state.title,
    notes: state.notes,
    spec: state.spec,
    from: state.from,
    run: (args: WorkflowArgs | undefined) => {
      probe(`${state.id}:run:${args === undefined ? "undefined" : JSON.stringify(args)}`)();
      if (state.run === "pending") return new Promise<void>(() => undefined);
      if (state.run === "reject") return Promise.reject(new Error(WORKFLOW_RUN_FAILURE));
      return Promise.resolve();
    },
  };
  const current = signal<WorkflowRunRequest | null>(request);
  return (
    <View
      testID="fixture"
      class="items-start bg-background text-foreground"
      style={{ width: windowSize().width, height: windowSize().height, direction: state.direction }}
    >
      {locale() === language ? (
        <>
          <WorkflowRunDialog
            testID={state.id}
            request={current()}
            onClose={() => {
              probe(`${state.id}:onClose`)();
              current.set(null);
            }}
          />
          {current() === null ? (
            <Button
              testID={`${state.id}-reopen`}
              label={t("workflows.panel.saved.confirmAction")}
              onPress={() => current.set({ ...request })}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}
