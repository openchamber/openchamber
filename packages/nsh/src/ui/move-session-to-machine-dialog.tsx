import { cleanup, computed, resource, signal, Text, untracked, View } from "nsh";

import type { moveSessionToMachine, planSessionMove, SessionMovePlan } from "@/lib/locations/machine-work-api";

import { direction, t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Radio } from "./radio";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { TooltipContent } from "./tooltip";

type MoveError = { code?: string; messageKey?: I18nKey; message?: string };
type MoveResult<T> = { ok: true; value: T } | { ok: false; error: MoveError };
type MovedSession = Awaited<ReturnType<typeof moveSessionToMachine>>;

export type MoveSessionToMachineDialogProps = {
  sessionId: string;
  title: string;
  machineId: string;
  source: string | null;
  onClose: () => void;
  machineName?: string;
  planSessionMove?: (...args: Parameters<typeof planSessionMove>) => Promise<MoveResult<SessionMovePlan>>;
  moveSessionToMachine?: (...args: Parameters<typeof moveSessionToMachine>) => Promise<MoveResult<MovedSession>>;
  setCurrentSession?: (sessionId: string, key: string, options: { confirmedDirectory: true }) => void | Promise<void>;
  sheet?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const LABEL = "text-[13.5px] leading-[20px]";
const MUTED = `${META} text-muted-foreground`;
const WARNING = `${META} text-status-warning-text`;
const CHOICE_ROW = "min-w-0 flex-row items-center gap-2 py-1";
const PATH = { writingDirection: "ltr", textAlign: "left" } as const;

function pathTooltip(path: string) {
  return <TooltipContent><Text style={PATH}>{path}</Text></TooltipContent>;
}

export function MoveSessionToMachineDialog(props: MoveSessionToMachineDialogProps) {
  const machine = () => props.machineId === "local" ? t("settings.machines.thisComputer") : props.machineName;
  const heading = () => {
    const name = machine();
    return name ? t("machineWork.move.titleTo", { machine: name }) : t("machineWork.move.title");
  };
  const target = computed(() => ({ machineId: props.machineId, sessionId: props.sessionId, source: props.source }));
  const request = resource(
    () => props.planSessionMove ? target() : null,
    async ({ machineId, sessionId, source }, { signal: abortSignal }) => untracked(() => props.planSessionMove?.(machineId, sessionId, source, abortSignal)),
  );
  const current = () => props.planSessionMove && !request.loading() && request.state() === "ready" ? request() : undefined;
  const plan = () => {
    const result = current();
    return result?.ok ? result.value : undefined;
  };
  const choice = signal<{ owner: ReturnType<typeof current>; checkout?: string; push?: boolean }>({ owner: undefined });
  const checkout = () => (choice().owner === current() ? choice().checkout : undefined) ?? plan()?.checkouts[0]?.directory;
  const push = () => choice().owner === current() && choice().push === true;
  const busy = signal(false);
  let mounted = true;
  cleanup(() => { mounted = false; });
  const moveError = signal<{ owner: ReturnType<typeof current>; failure: MoveError } | null>(null);
  const changeCheckout = (directory: string) => {
    if (!busy() && checkout() !== directory) choice.set({ owner: current(), checkout: directory, push: push() });
  };
  const changePush = (value: boolean) => {
    if (!busy()) choice.set({ owner: current(), checkout: checkout(), push: value });
  };
  const blocked = () => {
    const next = plan();
    return !props.moveSessionToMachine || !next || !checkout() || (next.needsPush && (!next.canPush || !push()));
  };
  const close = () => {
    if (!busy()) props.onClose();
  };

  async function move() {
    const projectDirectory = checkout();
    const submit = props.moveSessionToMachine;
    if (!submit || !machine() || !projectDirectory || blocked() || busy()) return;
    const { machineId, sessionId, source } = target();
    const owner = current();
    const isCurrentRuntime = captureRuntimeInstance();
    const isCurrent = () => mounted && isCurrentRuntime()
      && props.machineId === machineId && props.sessionId === sessionId && props.source === source;
    busy.set(true);
    moveError.set(null);
    try {
      const result = await submit(machineId, sessionId, source, { projectDirectory, push: push() });
      if (!isCurrent()) return;
      if (result.ok) {
        props.onClose();
        await props.setCurrentSession?.(result.value.sessionId, result.value.key, { confirmedDirectory: true });
      } else {
        moveError.set({ owner, failure: result.error });
      }
    } catch {
      if (isCurrent()) moveError.set({ owner, failure: {} });
    } finally {
      if (mounted) busy.set(false);
    }
  }

  const failureText = computed(() => {
    const failedMove = moveError();
    const result = current();
    const error = failedMove && failedMove.owner === result ? failedMove.failure : result && !result.ok ? result.error : null;
    if (error?.code === "insecure_route") return t("machineWork.move.insecureRoute");
    if (error?.messageKey) return translate(error.messageKey);
    return error?.message ?? (error || request.state() === "errored" ? t("machineWork.failed") : null);
  });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const pushLabel = () => t("machineWork.move.push", { branch: plan()?.branch ?? "" });

  const details = (next: SessionMovePlan, name: string) => (
    <View class="gap-3">
      {next.checkouts.length === 0 ? (
        <Text class={WARNING}>{t("machineWork.move.noCheckout", { machine: name, repository: next.identity })}</Text>
      ) : next.checkouts.length > 1 ? (
        <View class="gap-1">
          <Text role="header" class={MUTED}>{t("machineWork.move.checkout")}</Text>
          {next.checkouts.map(({ directory }, index) => (
            <View testID={id(`checkout-row-${index + 1}`)} class={CHOICE_ROW} focusable={false} onPress={() => changeCheckout(directory)}>
              <Radio
                testID={id(`checkout-${index + 1}`)}
                checked={checkout() === directory}
                onChange={() => changeCheckout(directory)}
                disabled={busy()}
                accessibilityLabel={directory}
              />
              <Text class={`min-w-0 shrink truncate ${LABEL}`} style={PATH} tooltip={pathTooltip(directory)}>{directory}</Text>
            </View>
          ))}
        </View>
      ) : null}
      <View role="list" class="gap-1.5">
        <View testID={id("branch")} class={`min-w-0 flex-row items-center gap-2 ${MUTED}`}>
          <Icon name="git-branch" />
          <Text class="min-w-0 shrink truncate" style={PATH}>{next.branch ?? next.commit.slice(0, 8)}</Text>
        </View>
        {next.uncommitted ? <Text testID={id("uncommitted")} class={MUTED}>{t("machineWork.move.uncommitted")}</Text> : null}
      </View>
      {next.newFiles.length > 0 ? (
        <View class="gap-1">
          <Text role="header" class={MUTED}>{t("machineWork.move.newFiles", { machine: name })}</Text>
          <View style={{ height: Math.min(128, next.newFiles.length * 24) }}>
            <ScrollableOverlay testID={id("files")} outerClass="h-full" class="flex-col" disableHorizontal>
              {next.newFiles.map((file, index) => (
                <Text testID={id(`file-${index + 1}`)} class={`min-w-0 shrink-0 truncate py-0.5 ${LABEL}`} style={PATH} tooltip={pathTooltip(file)}>{file}</Text>
              ))}
            </ScrollableOverlay>
          </View>
        </View>
      ) : null}
      {next.needsPush && next.canPush ? (
        <View testID={id("push-row")} class={CHOICE_ROW} focusable={false} onPress={() => changePush(!push())}>
          <Checkbox testID={id("push")} checked={push()} onChange={changePush} disabled={busy()} ariaLabel={pushLabel()} />
          <Text class={`min-w-0 shrink ${LABEL}`}>{pushLabel()}</Text>
        </View>
      ) : null}
      {next.needsPush && !next.canPush ? <Text class={WARNING}>{t("machineWork.move.detached")}</Text> : null}
    </View>
  );
  const body = () => {
    const next = plan();
    const name = machine();
    return next && name ? details(next, name) : (
      <View testID={id("waiting")} class="min-h-24 items-center justify-center">
        {failureText() ? null : <Spinner testID={id("loading")} accessibilityLabel={t("machineWork.loading")} />}
      </View>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        testID={props.testID}
        class="sm:max-w-md"
        layerStyle={{ direction: direction() }}
        sheet={props.sheet}
        showCloseButton={!busy()}
        closeOnEscape={!busy()}
        closeOnBackdropPress={!busy()}
      >
        <DialogHeader>
          <DialogTitle testID={id("title")}>{heading()}</DialogTitle>
          <DialogDescription testID={id("description")} class="truncate">{props.title}</DialogDescription>
        </DialogHeader>
        {body()}
        <View testID={id("status")} accessibilityLiveRegion="polite" accessibilityLabel={failureText() ?? undefined} class={`min-h-[1.125rem] ${META} text-destructive`}>
          {failureText() ? <Text testID={id("failure")} style={{ writingDirection: "auto" }}>{failureText()}</Text> : null}
        </View>
        <DialogFooter>
          <Button testID={id("close")} variant="outline" disabled={busy()} onPress={close} label={t("machineWork.close")} />
          {machine() ? (
            <Button
              testID={id("submit")}
              onPress={() => void move()}
              disabled={busy() || blocked()}
              accessibilityLabel={t("machineWork.move.submit")}
              class={busy() ? "px-2.5" : undefined}
            >
              {busy() ? <Spinner testID={id("moving")} /> : null}
              <Text>{t("machineWork.move.submit")}</Text>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
