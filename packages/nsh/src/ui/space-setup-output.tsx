import { computed, Text, View, windowSize } from "nsh";

import type { SpaceEntry, SpaceSetupOutput } from "@/lib/spaces/spaces-api";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ScrollableOverlay } from "./scrollable-overlay";

type OutputRead = { kind: "reading" } | { kind: "read"; answer: SpaceSetupOutput } | { kind: "failed"; reason: string };

type DomainAccess = {
  opening: string | null;
  error: { domain: string; text: string } | null;
  open: (domain: string) => void | Promise<boolean>;
};

export type SpaceSetupOutputDialogProps = {
  isMobile?: boolean;
  spaceId?: string | null;
  entry?: Pick<SpaceEntry, "name" | "state" | "setup" | "network">;
  outputRead?: OutputRead;
  blockedDomains?: readonly string[];
  domainAccess?: DomainAccess;
  closeSetupOutputDialog?: () => void;
  runSpaceAction?: (spaceId: string, action: "setup") => void | Promise<void>;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const READING: OutputRead = { kind: "reading" };

function SetupBlockedDomains(props: {
  domains: readonly string[];
  allowed: readonly string[];
  access?: DomainAccess;
  testID?: string;
}) {
  return (
    <View testID={props.testID} class="gap-1.5 rounded-md border border-oc-edge px-2.5 py-2">
      <Text class={`${META} text-muted-foreground`}>{t("spaces.setup.output.blocked")}</Text>
      <View role="list" class="gap-1.5">
        {props.domains.map((domain) => {
          const id = props.testID ? `${props.testID}-${domain}` : undefined;
          const opening = () => props.access?.opening === domain;
          const error = () => props.access?.error?.domain === domain ? props.access.error.text : undefined;
          const disabled = () => props.access?.opening != null;
          return (
            <View testID={id} class="flex-row items-start gap-2">
              <View class="min-w-0 flex-1">
                <Text class={`${META} font-mono text-foreground break-all`}>{domain}</Text>
                {error() ? <Text testID={id && `${id}-error`} class={`${MICRO} text-status-error`}>{error()}</Text> : null}
              </View>
              {props.allowed.includes(domain) ? (
                <Text testID={id && `${id}-allowed`} class={`shrink-0 ${MICRO} text-muted-foreground`}>{t("spaces.access.blocked.opened")}</Text>
              ) : (
                <Button
                  testID={id && `${id}-allow`}
                  variant="outline"
                  size="xs"
                  class="shrink-0 gap-1"
                  disabled={disabled()}
                  accessibilityLabel={t("spaces.access.openDomain")}
                  onPress={() => { if (!disabled()) void props.access?.open(domain); }}
                >
                  {opening() ? <Icon name="loader-4" testID={id && `${id}-spinner`} class="size-4 animate-spin" /> : null}
                  <Text>{t("spaces.access.openDomain")}</Text>
                </Button>
              )}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function missingProgramOf(output: string): string | null {
  const match = /(?:^|\n)(?:\S+: )?(?:line \d+: )?([^\s:]+): command not found/.exec(output);
  return match?.[1] ?? null;
}

export function SpaceSetupOutputDialog(props: SpaceSetupOutputDialogProps) {
  const mobile = computed(() => props.isMobile ?? useUIStore((state) => state.isMobile));
  const open = () => props.spaceId != null;
  const read = () => props.outputRead ?? READING;
  const answer = () => {
    const current = read();
    return current.kind === "read" ? current.answer : null;
  };
  const failedSetup = () => {
    const setup = answer()?.setup;
    return setup?.state === "failed" ? setup : null;
  };
  const output = () => answer()?.output;
  const program = () => failedSetup()?.exitCode === 127 ? missingProgramOf(output() ?? "") : null;
  const title = () => t("spaces.setup.output.title");
  const name = () => props.entry?.name ?? "";
  const description = () => t("spaces.setup.output.description", { name: name() });
  const retryDisabled = () => props.entry?.state !== "running" || props.entry.setup?.state === "running";
  const close = () => props.closeSetupOutputDialog?.();
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const body = () => {
    const setup = failedSetup();
    const missing = program();
    const current = read();
    const network = props.entry?.network;
    const blocked = props.blockedDomains;
    return (
      <View class="min-w-0 gap-3">
        <Text testID={id("description")} class={`${META} text-muted-foreground`}>
          {missing ? t("spaces.setup.output.notFound", { name: name(), program: missing }) : description()}
        </Text>
        {setup ? (
          <View class="min-w-0 gap-1">
            {setup.total > 1 ? (
              <Text testID={id("command")} class={`${MICRO} text-muted-foreground`}>
                {t("spaces.setup.output.command", { current: setup.index + 1, total: setup.total })}
              </Text>
            ) : null}
            <View class="min-w-0" style={{ direction: "ltr" }}>
              <ScrollableOverlay
                testID={id("output-scroll")}
                frameTestID={id("output")}
                outerClass="rounded-md bg-surface-muted"
                class={`max-h-[${windowSize().height / 2}px]`}
                contentClass="p-2.5"
                fillContainer={false}
                disableHorizontal
              >
                <View selectable>
                  <Text
                    style={{ writingDirection: "ltr" }}
                    class="whitespace-pre-wrap break-all font-mono text-[11px] leading-[15px] text-muted-foreground"
                  >
                    {"$ "}<Text class="text-foreground">{setup.command}{output() ? `\n${output()}` : null}</Text>
                  </Text>
                </View>
              </ScrollableOverlay>
            </View>
            {!output() ? <Text testID={id("empty")} class={`${META} text-muted-foreground`}>{t("spaces.setup.output.empty")}</Text> : null}
            {setup.timedOut ? <Text testID={id("timeout")} class={`${META} text-muted-foreground`}>{t("spaces.setup.output.timedOut")}</Text> : null}
          </View>
        ) : null}
        {network?.mode === "allowlist" && props.entry?.state === "running" && setup && blocked?.length ? (
          <SetupBlockedDomains testID={id("blocked")} domains={blocked} allowed={network.domains} access={props.domainAccess} />
        ) : null}
        {current.kind === "reading" ? <Text testID={id("reading")} class={`${META} text-muted-foreground`}>{t("spaces.setup.output.reading")}</Text> : null}
        {current.kind === "failed" ? (
          <Text testID={id("read-error")} class={`${META} text-status-error`}>
            {t("spaces.setup.output.readFailed", { reason: current.reason })}
          </Text>
        ) : null}
      </View>
    );
  };

  const buttons = () => (
    <View class="w-full flex-row justify-end gap-2">
      <Button
        testID={id("retry")}
        variant="outline"
        size="sm"
        disabled={retryDisabled()}
        label={t("spaces.actions.setup")}
        onPress={() => {
          const spaceId = props.spaceId;
          if (!spaceId || retryDisabled()) return;
          close();
          void props.runSpaceAction?.(spaceId, "setup");
        }}
      />
      <Button testID={id("close")} size="sm" label={t("spaces.setup.output.close")} onPress={close} />
    </View>
  );

  return () => mobile() ? (
    <MobileOverlayPanel
      open={open()}
      title={title()}
      closeLabel={t("dialog.common.actions.close")}
      onClose={close}
      footer={buttons()}
    >
      <View class="px-3 pb-4 pt-1">{body()}</View>
    </MobileOverlayPanel>
  ) : (
    <Dialog open={open()} onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent testID={props.testID} backdropTestID={id("backdrop")} class="max-w-2xl" accessibilityDescription={description()}>
        <DialogHeader>
          <DialogTitle testID={id("title")}>{title()}</DialogTitle>
        </DialogHeader>
        {body()}
        <DialogFooter>{buttons()}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
