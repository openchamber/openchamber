import { cleanup, Scroll, signal, Text, View } from "nsh";

import { getSharedTrustConfirmationSnapshot, settleSharedTrustConfirmation, subscribeSharedTrustConfirmation } from "@/lib/sharedTrustConfirmation";
import type { SharedTrustChoice } from "@/lib/sharedTrustConfirmation";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";

export type SharedTrustRequest = {
  sharedPath: string;
  runsIn: "machine" | "space";
  dismissChoice: Exclude<SharedTrustChoice, "trust">;
  setupCommands: readonly string[];
  teardownCommands: readonly string[];
  actions: readonly { id: string; name: string; command: string }[];
};

export type SharedTrustConfirmDialogProps = {
  request?: SharedTrustRequest | null;
  settleSharedTrustConfirmation?: (choice: SharedTrustChoice) => void;
  sheet?: boolean;
  testID?: string;
};

export function SharedTrustConfirmHost(props: { sheet?: boolean }) {
  const request = signal(getSharedTrustConfirmationSnapshot());
  cleanup(subscribeSharedTrustConfirmation(() => request.set(getSharedTrustConfirmationSnapshot())));
  return <SharedTrustConfirmDialog request={request()} settleSharedTrustConfirmation={settleSharedTrustConfirmation} sheet={props.sheet} />;
}

const LIST = "rounded-lg bg-surface-muted px-3 py-2 text-surface-foreground";
const LINE = "text-[13px] leading-[21px] break-all";
const CAPTION = "text-[12.5px] leading-[18px] text-muted-foreground";

function CommandList(props: { commands: readonly string[]; label: string; testID?: string }) {
  return (
    <View class="gap-1">
      <Text testID={props.testID ? `${props.testID}-caption` : undefined} class={CAPTION}>{props.label}</Text>
      <View testID={props.testID} class={LIST}>
        {props.commands.map((command, index) => (
          <Text
            testID={props.testID ? `${props.testID}-${index}` : undefined}
            class={`${LINE} font-mono text-start`}
            style={{ direction: "ltr", writingDirection: "ltr", textAlign: "left" }}
          >
            {command}
          </Text>
        ))}
      </View>
    </View>
  );
}

export function SharedTrustConfirmDialog(props: SharedTrustConfirmDialogProps = {}) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const settle = (choice: SharedTrustChoice) => {
    if (props.request) props.settleSharedTrustConfirmation?.(choice);
  };
  const description = () => t(
    props.request?.runsIn === "space" ? "spaces.sharedTrust.description" : "projects.sharedTrust.description",
    { path: props.request?.sharedPath ?? "" },
  );

  return (
    <Dialog
      open={Boolean(props.request)}
      onOpenChange={(open) => {
        if (!open) settle(props.request?.dismissChoice ?? "skip");
      }}
    >
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        layerClass="z-[70]"
        backdropClass="z-[70] bg-surface-overlay/60"
        layerStyle={{ direction: direction() }}
        sheet={props.sheet}
      >
        <DialogHeader>
          <DialogTitle testID={id("title")}>{t("projects.sharedTrust.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>{description()}</DialogDescription>
        </DialogHeader>
        <Scroll class="min-h-0 shrink" contentClass="gap-3" focusable={false}>
          {props.request?.setupCommands.length ? (
            <CommandList
              testID={id("setup")}
              label={t("projects.sharedTrust.setupCommands")}
              commands={props.request.setupCommands}
            />
          ) : null}
          {props.request?.teardownCommands.length ? (
            <CommandList
              testID={id("teardown")}
              label={t("projects.sharedTrust.teardownCommands")}
              commands={props.request.teardownCommands}
            />
          ) : null}
          {props.request?.actions.length ? (
            <View class="gap-1">
              <Text testID={id("actions-caption")} class={CAPTION}>{t("projects.sharedTrust.actions")}</Text>
              <View testID={id("actions")} class={LIST}>
                {props.request.actions.map((action, index) => (
                  <Text testID={id(`actions-${index}`)} class={LINE}>
                    {action.name}<Text class="text-muted-foreground">{" — "}</Text><Text class="font-mono">{action.command}</Text>
                  </Text>
                ))}
              </View>
            </View>
          ) : null}
        </Scroll>
        <DialogFooter>
          <Button testID={id("skip")} variant="ghost" autoFocus onPress={() => settle("skip")} label={t("projects.sharedTrust.skip")} />
          <Button testID={id("trust")} onPress={() => settle("trust")} label={t("projects.sharedTrust.trust")} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
