import { effect, host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { SelectionApprovalButton } from "../../src/ui/selection-approval-button";
import {
  APPROVAL_DIRECTORY,
  APPROVAL_LOCALE,
  APPROVAL_PADDING,
  selectionApprovalButtonStates,
  type SelectionApprovalButtonState,
} from "../../src/ui/selection-approval-button.states";
import { toasterOf } from "../../src/ui/toast";
import { probe } from "../probe";

function ApprovalExample({ state }: { state: SelectionApprovalButtonState }) {
  const { id, width, direction, mobile, sessionKey, selection, approvalText, failure } = state;
  const done = signal(false);
  let attempts = 0;
  return (
    <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
      {done() ? null : (
        <SelectionApprovalButton
          testID={id}
          mobile={mobile}
          getSelection={() => {
            probe(`${id}:getSelection`)();
            useUIStore.setState({ selectionApprovalText: approvalText });
            return done() ? null : selection;
          }}
          getScope={() => {
            probe(`${id}:getScope`)();
            if (failure === "missing-scope") return null;
            return {
              directory: APPROVAL_DIRECTORY,
              sessionKey,
              runtimeKey: failure === "stale-scope" ? "another-runtime" : getRuntimeKey(),
            };
          }}
          addDraft={(target, draft) => {
            attempts += 1;
            probe(`${id}:addDraft`)();
            probe(`${id}:draft:${JSON.stringify({ target, draft })}`)();
            return failure === "full" && attempts === 1 ? null : `${id}-draft`;
          }}
          onSuccess={() => {
            probe(`${id}:onSuccess`)();
            done.set(true);
          }}
          focusInput={probe(`${id}:focusInput`)}
        />
      )}
    </View>
  );
}

export function SelectionApprovalButtonFixture() {
  const ready = signal(false);
  void showLocale(APPROVAL_LOCALE).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const toaster = toasterOf();
  const reported = new Set<string>();
  effect(() => {
    for (const { id, kind, title } of Object.values(toaster.contents())) {
      if (reported.has(id)) continue;
      reported.add(id);
      probe(`toast:${kind}:${title}`)();
    }
  });

  return () => ready() ? (
    <View
      testID="fixture"
      class="self-start items-start gap-3 bg-background text-foreground antialiased"
      style={{ paddingHorizontal: APPROVAL_PADDING.horizontal, paddingVertical: APPROVAL_PADDING.vertical }}
    >
      {selectionApprovalButtonStates.map((state) => <ApprovalExample state={state} />)}
    </View>
  ) : null;
}
