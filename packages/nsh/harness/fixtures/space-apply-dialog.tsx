import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { SpaceApplyDialog } from "../../src/ui/space-apply-dialog";
import type { ApplyPreviewRead, ApplyResult } from "../../src/ui/space-apply-dialog";
import { applyPreview, READ_FAILURE, SPACE_APPLY_UNIT, spaceApplyDialogStates, spaceApplyState, START_FAILURE_KEY } from "../../src/ui/space-apply-dialog.states";
import { probe } from "../probe";

export function SpaceApplyDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = spaceApplyState(String(host.params.state ?? host.params.unit ?? ""));
  const { id, props } = state;
  const selected = signal(props.spaceId);
  const read = signal<ApplyPreviewRead | undefined>(props.previewRead);
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((shown) => ready.set(shown));
  let applyCount = 0;

  return (
    <View testID="fixture" class="h-full w-full bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      {ready() ? (
        <SpaceApplyDialog
          {...props}
          testID={id}
          spaceId={selected()}
          previewRead={read()?.kind === "refused" && props.previewRead?.kind === "refused" && props.previewRead.refusal.kind === "other"
            ? { kind: "refused", refusal: { kind: "other", failureText: t("spaces.failure.unexpected", { message: READ_FAILURE }) } }
            : read()}
          initialAction={props.initialAction?.kind === "start-failed" ? { kind: "start-failed", failureText: t(START_FAILURE_KEY) } : props.initialAction}
          onClose={() => { probe("close")(); selected.set(null); }}
          applySpace={async (spaceId, request) => {
            probe(`apply:${spaceId}:${JSON.stringify(request)}`)();
            applyCount += 1;
            const reply = !state.replyOnce || applyCount === 1 ? state.reply : undefined;
            if (reply === "pending") return new Promise<ApplyResult>(() => {});
            return reply ?? {
              kind: "applied",
              outcome: {
                applied: request.as === "branch" ? { status: "applied", branch: request.branch } : { status: "applied", appliedPaths: 1 },
                kept: null,
              },
            };
          }}
          startSpace={async (spaceId) => {
            probe(`start:${spaceId}`)();
            if (state.start === "pending") return new Promise<never>(() => {});
            return state.start === "failed" ? { kind: "failed", failureText: t(START_FAILURE_KEY) } : { kind: "started" };
          }}
          reloadPreview={(spaceId) => {
            probe(`reload:${spaceId}`)();
            read.set({ kind: "reading" });
            queueMicrotask(() => read.set(applyPreview()));
          }}
        />
      ) : null}
      <Toaster />
    </View>
  );
}

export const spaceApplyDialogFixtures = [
  [SPACE_APPLY_UNIT, SpaceApplyDialogFixture],
  ...spaceApplyDialogStates.map(({ id }) => [id, SpaceApplyDialogFixture] as const),
] as const;
