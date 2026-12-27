import { effect, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import type { SpaceActionState } from "@/lib/spaces/spaces-store";
import type { GrantRequest, SpaceEntry, SpaceFailure, SpaceGrant, SpaceJournal } from "@/lib/spaces/spaces-api";
import type { BlockReason } from "@/lib/spaces/space-access";
import type * as spaceAccess from "@/lib/spaces/space-access";
import type * as spacesApi from "@/lib/spaces/spaces-api";
import type * as spaceModelKeys from "@/components/session/spaces/spaceModelKeys";
import type { HostLoginOffer, KeySourceChoice, SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";
import { currentIntlLocale, t, translate, type I18nKey } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ModelKeySource } from "./model-key-source";
import { ScrollableOverlay } from "./scrollable-overlay";

export type SpaceAccessHelpers = Pick<typeof spaceAccess, "providerAccessOf" | "blockedAttemptsOf" | "isDomainName">
  & Pick<typeof spacesApi, "providerGrantOf">
  & Pick<typeof spaceModelKeys, "usableHostLoginOf" | "defaultKeySource" | "isAccessChoiceComplete" | "modelGrantOf">;

export type SpaceJournalState = { kind: "loading" } | { kind: "ready"; journal: SpaceJournal } | { kind: "failed"; failure: SpaceFailure };

export type SpaceDomainOpener = {
  open: (domain: string) => Promise<boolean>;
  opening: string | null;
  error: { domain: string; text: string } | null;
};

export type SpaceHostLogins = { logins: ReadonlyMap<string, HostLoginOffer> | null; refresh: () => void };

export type SpaceAccessDialogProps = {
  isMobile?: boolean;
  target?: { spaceId: string; providerId: string | null } | null;
  entry?: SpaceEntry;
  onClose?: () => void;
  refreshJourney?: () => Promise<boolean>;
  failureText?: (failure: SpaceFailure, params?: { name: string }) => string;
  failureOf?: (error: Error) => SpaceFailure;
  hostLogins?: SpaceHostLogins;
  providers?: SpaceModelProviderOption[];
  journal?: { state: SpaceJournalState; refresh: () => void };
  domains?: SpaceDomainOpener;
  startAction?: SpaceActionState;
  canStart?: boolean;
  onStart?: () => void;
  grantAccess?: (spaceId: string, request: Extract<GrantRequest, { kind: "model" | "login" | "custom" }>) => Promise<SpaceGrant>;
  helpers?: SpaceAccessHelpers;
  testID?: string;
};

const REASON_TEXT = {
  not_on_list: "spaces.access.reason.notOnList",
  private_address: "spaces.access.reason.privateAddress",
  unresolved: "spaces.access.reason.unresolved",
  address_not_name: "spaces.access.reason.addressNotName",
  port: "spaces.access.reason.port",
  always_refused: "spaces.access.reason.alwaysRefused",
  too_many: "spaces.access.reason.tooMany",
  other: "spaces.access.reason.other",
} satisfies Record<BlockReason, I18nKey>;

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const LABEL = "text-[13.5px] leading-[20px]";

const formatJournalTime = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const today = new Date().toDateString() === date.toDateString();
  return new DateTimeFormat(currentIntlLocale(), today ? { timeStyle: "short" } : { dateStyle: "medium", timeStyle: "short" }).format(date);
};

const NO_DOMAINS: SpaceDomainOpener = { open: () => Promise.resolve(false), opening: null, error: null };
const LOADING_JOURNAL = { state: { kind: "loading" as const }, refresh: () => undefined };

function Section(props: { title: string; action?: JSX.Element | null; children: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="gap-2">
      <View class="flex flex-row items-center justify-between gap-2">
        <Text class={`${LABEL} font-semibold text-foreground`}>{props.title}</Text>
        {props.action ?? null}
      </View>
      {props.children}
    </View>
  );
}

type Ctx = {
  props: SpaceAccessDialogProps;
  id: (part: string) => string | undefined;
  failureText: (failure: SpaceFailure, params?: { name: string }) => string;
};

function ModelRow(row: { ctx: Ctx; entry: SpaceEntry; provider: SpaceModelProviderOption; initiallyOpen: boolean }) {
  const { ctx } = row;
  const helpers = () => ctx.props.helpers;
  const logins = () => ctx.props.hostLogins?.logins ?? null;
  const grant = () => helpers()?.providerGrantOf(row.entry.grants, row.provider.id);
  const access = () => helpers()?.providerAccessOf(row.entry, row.provider.id) ?? "none";
  const offer = () => helpers()?.usableHostLoginOf(logins(), row.provider.id) ?? null;
  const hostLogin = () => logins()?.get(row.provider.id) ?? null;
  const loginName = () => offer()?.name ?? hostLogin()?.name ?? row.provider.name;
  const fallbackSource = (): KeySourceChoice["source"] => helpers()?.defaultKeySource(row.provider, offer()) ?? "typed";
  const open = signal(row.initiallyOpen);
  const initialGrant = untracked(grant);
  const choice = signal<KeySourceChoice>({
    source: initialGrant?.kind === "model" ? initialGrant.source.kind : untracked(fallbackSource),
    envName: initialGrant?.kind === "model" && initialGrant.source.kind === "env" ? initialGrant.source.name : row.provider.key?.envName ?? "",
    value: "",
  });
  let touched = false;
  effect(() => {
    const current = grant();
    const fallback = fallbackSource();
    if (touched || !row.provider.key) return;
    untracked(() => choice.set({ ...choice(), source: current?.kind === "model" ? current.source.kind : fallback }));
  });
  const giving = signal(false);
  const error = signal<string | null>(null);
  const rowID = (part: string) => ctx.id(`model-${row.provider.id}-${part}`);
  const noSource = () => !row.provider.key && !offer() && !row.provider.custom;

  const give = async () => {
    giving.set(true);
    error.set(null);
    try {
      const request = helpers()?.modelGrantOf(row.provider, choice());
      if (!request || !ctx.props.grantAccess) throw new Error(t("spaces.access.model.needsAgain"));
      await ctx.props.grantAccess(row.entry.id, request);
      open.set(false);
      choice.set({ ...choice(), value: "" });
    } catch (failure) {
      if (!(failure instanceof Error)) throw failure;
      const refusal = ctx.props.failureOf?.(failure) ?? { code: "space_request_failed", message: failure.message };
      if (refusal.code.startsWith("login_")) ctx.props.hostLogins?.refresh();
      error.set(ctx.failureText(refusal, { name: loginName() }));
    } finally {
      giving.set(false);
    }
  };

  const state = () => {
    const current = grant();
    if (access() === "granted") {
      if (current?.kind === "login") return { tone: "text-muted-foreground", text: t("spaces.access.model.grantedLogin", { name: loginName() }) };
      if (current?.kind === "custom") {
        return { tone: "text-muted-foreground", text: row.provider.custom?.hasKey ? t("spaces.access.model.grantedCustom") : t("spaces.access.model.granted") };
      }
      if (current?.kind === "model" && current.source.kind === "env") return { tone: "text-muted-foreground", text: t("spaces.access.model.grantedFromEnv", { name: current.source.name }) };
      if (current?.kind === "model" && current.source.kind === "stored") return { tone: "text-muted-foreground", text: t("spaces.access.model.grantedStored") };
      return { tone: "text-muted-foreground", text: t("spaces.access.model.granted") };
    }
    if (access() === "needs_again") {
      if (current?.kind !== "login") return { tone: "text-status-warning", text: t("spaces.access.model.needsAgain") };
      if (hostLogin()?.state === "expired") return { tone: "text-status-warning", text: t("spaces.access.model.loginExpired", { name: loginName() }) };
      if (logins() !== null && hostLogin() === null) return { tone: "text-status-warning", text: t("spaces.access.model.loginSignedOut", { name: loginName() }) };
      return { tone: "text-status-warning", text: t("spaces.access.model.loginNeedsAgain", { name: loginName() }) };
    }
    return { tone: "text-muted-foreground", text: t("spaces.access.model.none") };
  };

  const openLabel = () => {
    if (access() !== "granted") return t("spaces.access.model.give");
    const kind = grant()?.kind;
    return kind === "custom" ? t("spaces.access.model.renewCustom") : kind === "login" ? t("spaces.access.model.changeLogin") : t("spaces.access.model.change");
  };

  return (
    <View testID={ctx.id(`model-${row.provider.id}`)} class="gap-1.5">
      <View class="flex flex-row items-center gap-2">
        <View class="min-w-0 flex-1">
          <Text testID={rowID("name")} class={`${LABEL} text-foreground`}>{row.provider.name}</Text>
          <Text testID={rowID("state")} class={`${META} ${state().tone}`}>{state().text}</Text>
        </View>
        <If when={!open()}>
          <Button
            testID={rowID("open")}
            variant="outline"
            size="xs"
            class="shrink-0"
            onPress={() => open.set(true)}
            disabled={row.entry.state !== "running" || noSource() || Boolean(row.provider.custom?.blocked)}
            label={openLabel()}
          />
        </If>
      </View>
      <If when={open() || Boolean(row.provider.custom?.blocked)}>
        <View testID={rowID("form")} class="gap-2 ps-3">
          <ModelKeySource
            provider={row.provider}
            login={offer()}
            choice={choice()}
            onChange={(change: Partial<KeySourceChoice>) => {
              touched = true;
              choice.set({ ...choice(), ...change });
            }}
            machine={row.entry.machine}
          />
          <If when={error()}>
            <Text testID={rowID("error")} class={`${META} text-status-error`}>{error() ?? ""}</Text>
          </If>
          <If when={open()}>
            <View class="flex flex-row gap-2">
              <Button
                testID={rowID("submit")}
                size="xs"
                class="gap-1.5"
                onPress={() => void give()}
                disabled={giving() || noSource() || !(helpers()?.isAccessChoiceComplete(row.provider, choice()) ?? false)}
              >
                <If when={giving()}>
                  <Icon name="loader-4" class="size-4 animate-spin" />
                </If>
                <Text>{choice().source === "login" || row.provider.custom ? t("spaces.access.model.submitLogin") : t("spaces.access.model.submit")}</Text>
              </Button>
              <Button
                testID={rowID("cancel")}
                variant="ghost"
                size="xs"
                onPress={() => {
                  open.set(false);
                  error.set(null);
                }}
                disabled={giving()}
                label={t("spaces.create.cancel")}
              />
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}

function NetworkSection(section: { ctx: Ctx; entry: SpaceEntry }) {
  const { ctx } = section;
  const input = signal("");
  const invalid = signal(false);
  const domains = () => ctx.props.domains ?? NO_DOMAINS;
  const submit = async () => {
    const domain = input().trim().toLowerCase();
    if (!(ctx.props.helpers?.isDomainName(domain) ?? false)) {
      invalid.set(true);
      return;
    }
    if (await domains().open(domain)) input.set("");
  };
  const network = () => section.entry.network;
  const running = () => section.entry.state === "running";

  return (
    <>
      <If when={network() === null}>
        <Text testID={ctx.id("network-unknown")} class={`${META} text-muted-foreground`}>{t("spaces.access.network.unknown")}</Text>
      </If>
      <If when={network()?.mode === "open"}>
        <Text testID={ctx.id("network-open")} class={`${META} text-muted-foreground`}>{t("spaces.access.network.openMode")}</Text>
      </If>
      <If when={network()?.mode === "allowlist" ? network() : null}>
        {(allowlist) => (
          <View testID={ctx.id("network")} class="gap-1.5">
            <If
              when={allowlist().domains.length > 0}
              else={<Text testID={ctx.id("network-none")} class={`${META} text-muted-foreground`}>{t("spaces.access.network.none")}</Text>}
            >
              <View class="flex flex-row flex-wrap gap-1">
                <Each of={allowlist().domains}>
                  {(domain) => (
                    <Text testID={ctx.id(`domain-${domain()}`)} class={`items-center rounded-md bg-surface-muted px-1.5 py-0.5 font-mono ${META} text-foreground break-all`}>
                      {domain()}
                    </Text>
                  )}
                </Each>
              </View>
            </If>
            <View class="flex max-w-sm flex-row items-center gap-2">
              <Input
                testID={ctx.id("domain-input")}
                value={input()}
                onChange={(value) => {
                  input.set(value);
                  invalid.set(false);
                }}
                onSubmit={() => void submit()}
                placeholder={t("spaces.create.network.domainPlaceholder")}
                label={t("spaces.create.network.domainPlaceholder")}
                size="compact"
                class="flex-1"
                disabled={!running()}
              />
              <Button
                testID={ctx.id("domain-open")}
                variant="outline"
                size="sm"
                onPress={() => void submit()}
                disabled={!running() || input().trim() === "" || domains().opening !== null}
                label={t("spaces.access.openDomain")}
              />
            </View>
            <If when={invalid()}>
              <Text testID={ctx.id("domain-invalid")} class={`${META} text-status-error`}>{t("spaces.create.network.domainInvalid")}</Text>
            </If>
            <If when={domains().error && domains().error?.domain === input().trim().toLowerCase() ? domains().error : null}>
              {(failure) => <Text testID={ctx.id("domain-error")} class={`${META} text-status-error`}>{failure().text}</Text>}
            </If>
          </View>
        )}
      </If>
    </>
  );
}

function BlockedSection(section: { ctx: Ctx; entry: SpaceEntry }) {
  const { ctx } = section;
  const journal = () => ctx.props.journal ?? LOADING_JOURNAL;
  const domains = () => ctx.props.domains ?? NO_DOMAINS;
  const ready = () => {
    const state = journal().state;
    return section.entry.state === "running" && state.kind === "ready" ? state.journal : null;
  };
  const failed = () => {
    const state = journal().state;
    return section.entry.state === "running" && state.kind === "failed" ? state.failure : null;
  };
  const allowlist = () => (section.entry.network?.mode === "allowlist" ? section.entry.network.domains : null);

  return (
    <>
      <If when={section.entry.state !== "running"}>
        <Text testID={ctx.id("blocked-stopped")} class={`${META} text-muted-foreground`}>{t("spaces.access.blocked.stopped")}</Text>
      </If>
      <If when={section.entry.state === "running" && journal().state.kind === "loading"}>
        <Text testID={ctx.id("blocked-loading")} class={`${META} text-muted-foreground`}>{t("spaces.access.blocked.loading")}</Text>
      </If>
      <If when={failed()}>
        {(failure) => <Text testID={ctx.id("blocked-failed")} class={`${META} text-status-error`}>{ctx.failureText(failure())}</Text>}
      </If>
      <If when={ready()}>
        {(read) => {
          const attempts = () => ctx.props.helpers?.blockedAttemptsOf(read().records) ?? [];
          const start = () => formatJournalTime(read().since);
          const dropped = () => read().dropped;
          const summary = () => {
            const head = attempts().length === 0 && dropped() === 0
              ? t("spaces.access.blocked.empty", { time: start() })
              : t("spaces.access.blocked.since", { time: start() });
            const tail = dropped() === 1
              ? ` ${t("spaces.access.blocked.droppedSingle")}`
              : dropped() > 1 ? ` ${translate("spaces.access.blocked.droppedPlural", { count: dropped() })}` : "";
            return `${head}${tail}`;
          };
          return (
            <View testID={ctx.id("blocked")} class="gap-2">
              <Text testID={ctx.id("blocked-summary")} class={`${META} text-muted-foreground`}>{summary()}</Text>
              <If when={attempts().length > 0}>
                <View class="gap-2">
                  <Each of={attempts()} key={(attempt) => `${attempt.reason}:${attempt.host}:${attempt.port}`}>
                    {(attempt) => {
                      const key = () => `${attempt().reason}-${attempt().host || "unreadable"}-${attempt().port}`;
                      const opened = () => allowlist()?.includes(attempt().host) ?? false;
                      const canOpen = () => attempt().reason === "not_on_list" && allowlist() !== null && (ctx.props.helpers?.isDomainName(attempt().host) ?? false);
                      return (
                        <View testID={ctx.id(`attempt-${key()}`)} class="flex flex-row items-start gap-2">
                          <View class="min-w-0 flex-1">
                            <If
                              when={attempt().host === ""}
                              else={
                                <Text testID={ctx.id(`attempt-${key()}-host`)} class={`font-mono ${META} text-foreground break-all`}>
                                  {attempt().reason === "port" ? `${attempt().host}:${attempt().port}` : attempt().host}
                                </Text>
                              }
                            >
                              <Text testID={ctx.id(`attempt-${key()}-host`)} class={`${META} text-foreground`}>{t("spaces.access.blocked.unreadableHost")}</Text>
                            </If>
                            <Text testID={ctx.id(`attempt-${key()}-detail`)} class={`${MICRO} text-muted-foreground`}>
                              {`${translate(REASON_TEXT[attempt().reason], { port: attempt().port })} · ${attempt().count === 1
                                ? t("spaces.access.blocked.countSingle", { time: formatJournalTime(attempt().last) })
                                : t("spaces.access.blocked.countPlural", { count: attempt().count, time: formatJournalTime(attempt().last) })}`}
                            </Text>
                            <If when={domains().error?.domain === attempt().host ? domains().error : null}>
                              {(failure) => <Text class={`${MICRO} text-status-error`}>{failure().text}</Text>}
                            </If>
                          </View>
                          <If when={canOpen() && opened()}>
                            <Text testID={ctx.id(`attempt-${key()}-opened`)} class={`shrink-0 ${MICRO} text-muted-foreground`}>{t("spaces.access.blocked.opened")}</Text>
                          </If>
                          <If when={canOpen() && !opened()}>
                            <Button
                              testID={ctx.id(`attempt-${key()}-open`)}
                              variant="outline"
                              size="xs"
                              class="shrink-0 gap-1"
                              disabled={domains().opening !== null}
                              onPress={() => void domains().open(attempt().host)}
                            >
                              <If when={domains().opening === attempt().host}>
                                <Icon name="loader-4" class="size-4 animate-spin" />
                              </If>
                              <Text>{t("spaces.access.openDomain")}</Text>
                            </Button>
                          </If>
                        </View>
                      );
                    }}
                  </Each>
                </View>
              </If>
            </View>
          );
        }}
      </If>
    </>
  );
}

function StoppedNotice(notice: { ctx: Ctx }) {
  const { ctx } = notice;
  const action = () => ctx.props.startAction;
  const starting = () => action()?.kind === "running";
  const startFailure = () => {
    const current = action();
    return current?.kind === "failed" && current.action === "start" ? current.failure : null;
  };
  return (
    <View testID={ctx.id("stopped")} class="flex flex-col gap-1.5">
      <View class="flex flex-row items-center justify-between gap-3">
        <Text testID={ctx.id("stopped-text")} class={`${META} text-status-warning`}>{t("spaces.access.notRunning")}</Text>
        <If when={ctx.props.canStart}>
          <Button
            testID={ctx.id("start")}
            variant="outline"
            size="xs"
            class="shrink-0"
            disabled={starting()}
            onPress={() => ctx.props.onStart?.()}
            label={starting() ? t("spaces.group.busy.start") : t("spaces.actions.start")}
          />
        </If>
      </View>
      <If when={startFailure()}>
        {(failure) => (
          <Text testID={ctx.id("start-failed")} class={`${META} text-status-error`}>
            {t("spaces.group.actionFailed.start", { reason: ctx.failureText(failure()) })}
          </Text>
        )}
      </If>
    </View>
  );
}

function SpaceAccessBody(body: { ctx: Ctx; entry: SpaceEntry; focusProviderId: string | null }) {
  const { ctx } = body;
  const running = () => body.entry.state === "running";
  const providers = () => ctx.props.providers ?? [];
  const journal = () => ctx.props.journal ?? LOADING_JOURNAL;
  return (
    <View testID={ctx.id("body")} class="gap-5 pe-3">
      <Text testID={ctx.id("intro")} class={`${META} text-muted-foreground`}>{t("spaces.access.intro")}</Text>
      <If when={!running()}>
        <StoppedNotice ctx={ctx} />
      </If>
      <Section testID={ctx.id("models")} title={t("spaces.access.models.label")}>
        <If
          when={providers().length > 0}
          else={<Text testID={ctx.id("models-none")} class={`${META} text-muted-foreground`}>{t("spaces.create.access.noneAvailable")}</Text>}
        >
          <View class="gap-3">
            <Each of={providers()} key={(provider) => provider.id}>
              {(provider) => (
                <ModelRow ctx={ctx} entry={body.entry} provider={provider()} initiallyOpen={running() && provider().id === body.focusProviderId} />
              )}
            </Each>
          </View>
        </If>
      </Section>
      <Section testID={ctx.id("network-section")} title={t("spaces.access.network.label")}>
        <NetworkSection ctx={ctx} entry={body.entry} />
      </Section>
      <Section
        testID={ctx.id("blocked-section")}
        title={t("spaces.access.blocked.label")}
        action={running() ? (
          <Button
            testID={ctx.id("blocked-refresh")}
            variant="ghost"
            size="xs"
            class="gap-1"
            onPress={() => journal().refresh()}
            disabled={journal().state.kind === "loading"}
          >
            <Icon name="refresh" class="size-4" />
            <Text>{t("spaces.access.blocked.refresh")}</Text>
          </Button>
        ) : null}
      >
        <BlockedSection ctx={ctx} entry={body.entry} />
      </Section>
    </View>
  );
}

export function SpaceAccessDialog(props: SpaceAccessDialogProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const failureText = (failure: SpaceFailure, params?: { name: string }) => props.failureText?.(failure, params) ?? failure.message;
  const ctx: Ctx = { props, id, failureText };
  const target = () => props.target ?? null;
  const entry = () => (target() ? props.entry : undefined);
  const close = () => props.onClose?.();
  const open = () => target() !== null;
  const readError = signal<string | null>(null);
  const missing = () => target() !== null && entry() === undefined;

  effect(() => {
    if (!missing()) return;
    const refresh = props.refreshJourney;
    untracked(() => {
      readError.set(null);
      if (!refresh) return;
      refresh().then(
        (found) => {
          if (!found) readError.set(t("spaces.access.gone"));
        },
        (error: Error) => readError.set(failureText(props.failureOf?.(error) ?? { code: "space_request_failed", message: error.message })),
      );
    });
  });

  const title = () => {
    const current = entry();
    return current ? t("spaces.access.title", { name: current.name }) : t("spaces.group.access.give");
  };

  const body = () => (
    <If when={target()}>
      {(current) => (
        <If
          when={entry()}
          else={(
            <Text testID={id("loading")} class={cx(META, readError() ? "text-status-error" : "text-muted-foreground")}>
              {readError() ?? t("spaces.access.loading")}
            </Text>
          )}
        >
          {(shown) => (
            <Each of={[`${current().spaceId}:${current().providerId ?? ""}`]}>
              {() => <SpaceAccessBody ctx={ctx} entry={shown()} focusProviderId={current().providerId} />}
            </Each>
          )}
        </If>
      )}
    </If>
  );

  const footer = () => (
    <View class="flex w-full flex-row justify-end">
      <Button testID={id("close")} variant="outline" size="sm" onPress={close} label={t("spaces.access.close")} />
    </View>
  );

  return (
    <If
      when={props.isMobile}
      else={(
        <Dialog
          open={open()}
          onOpenChange={(next) => {
            if (!next) close();
          }}
        >
          <DialogContent ownScroll testID={props.testID} class={`flex max-w-lg flex-col max-h-[${Math.round(windowSize().height * 0.8)}px]`}>
            <DialogHeader>
              <DialogTitle testID={id("title")} icon="key" class="min-w-0 truncate">{title()}</DialogTitle>
            </DialogHeader>
            <ScrollableOverlay outerClass="mt-2 flex-1" disableHorizontal fillContainer={false}>{body()}</ScrollableOverlay>
            <DialogFooter class="mt-1">{footer()}</DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    >
      <MobileOverlayPanel testID={props.testID} open={open()} title={title()} onClose={close} footer={footer()}>
        <View class="px-3 pb-4 pt-1">{body()}</View>
      </MobileOverlayPanel>
    </If>
  );
}
