import { cleanup, safeAreaInsets, Scroll, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";

import type { PhoneConnectTarget } from "@/apps/mobileHubMachine";
import type { MobileSavedConnection, useMobileConnection } from "@/apps/mobileConnections";
import type { buildMobileHeaderValues, MobileHeaderDraft } from "@/apps/mobileRequestHeaders";
import type { scanConnectionQr } from "@/apps/mobileQrScan";
import { mobileConnectLinkRefusalKey } from "@/lib/connectLinkHeadersConfirm";
import { parsePairingConnectionPayload, parsePairingConnectionPayloadString } from "@/lib/connectionPayload";
import type { PairingConnectionPayload } from "@/lib/connectionPayload";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { FieldEdges, FIELD_SURFACE } from "./input/input";
import { MobileConnectionDebugPanel } from "./mobile-connection-debug-panel";
import { MobileConnectionHeaders } from "./mobile-connection-headers";
import { MobileConnectionHeartbeat } from "./mobile-connection-heartbeat";
import { MobileMachines } from "./mobile-machine-list";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileQrConnectionLoading, MobileQrScannerOverlay } from "./mobile-qr-scanner-overlay";
import { MobileSheetRow, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";
import { ScrollableOverlay } from "./scrollable-overlay";

export type MobileConnectionNotice = {
  kind: "unreachable" | "relay-limit" | "auth-expired";
  label: string;
};

type ConnectionModel = ReturnType<typeof useMobileConnection>;
type FormTarget = { kind: "add" } | { kind: "edit"; id: string };
type EditFields = { url: string; clientToken: string; headers: MobileHeaderDraft[] };

export type MobileConnectionsViewProps = (
  | { mode: "welcome"; notice?: MobileConnectionNotice | null }
  | { mode: "instances"; onActiveConnectionDeleted: () => void }
) & {
  onConnected: () => void;
  connection?: ConnectionModel;
  savedIds?: ReadonlySet<string>;
  activeConnectionId?: string | null;
  displayAddresses?: Readonly<Record<string, string>>;
  pendingAddress?: string;
  relayActive?: boolean;
  scanConnectionQr?: typeof scanConnectionQr;
  scanBlinkClass?: string;
  editFields?: (connection: MobileSavedConnection) => Promise<EditFields>;
  buildHeaderValues?: typeof buildMobileHeaderValues;
  forgetPushToken?: (connection: MobileSavedConnection) => Promise<void>;
  testID?: string;
};

const TILE = "bg-oc-tile rounded-xl";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-5 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const TITLE = "text-[14px] leading-5 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground";
const relayOnly = (connection: Pick<MobileSavedConnection, "candidates">) =>
  !connection.candidates.some((candidate) => candidate.kind === "direct");

function Field(props: {
  testID?: string;
  value: string;
  label: string;
  placeholder: string;
  hint?: string;
  kind?: "url" | "name" | "password";
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <View class="gap-1.5">
      {props.kind === "password" ? null : <Text class={`px-1 ${META} text-muted-foreground`}>{props.label}</Text>}
      <View class={`${FIELD_SURFACE} h-10 rounded-lg`}>
        <FieldEdges radius={8} />
        <Input
          testID={props.testID}
          value={props.value}
          placeholder={props.placeholder}
          accessibilityLabel={props.label}
          autoFocus={props.kind === "password"}
          masked={props.kind === "password"}
          keyboardType={props.kind === "url" ? "url" : "default"}
          autoCapitalize={props.kind === "name" ? "words" : "none"}
          autoCorrect={false}
          autoComplete="off"
          onChange={({ value }) => props.onChange(value)}
          onSubmit={props.onSubmit}
          submitBehavior="submit"
          class="h-full w-full bg-transparent px-3 text-[16px] text-foreground placeholder:text-muted-foreground"
        />
      </View>
      {props.hint ? <Text class={`px-1 ${MICRO} text-muted-foreground`}>{props.hint}</Text> : null}
    </View>
  );
}

export function MobileConnectionsView(props: MobileConnectionsViewProps) {
  const form = signal<FormTarget | null>(null);
  const url = signal("");
  const label = signal("");
  const token = signal("");
  const headers = signal<MobileHeaderDraft[]>([]);
  const saving = signal(false);
  const actionsId = signal<string | null>(null);
  const confirmingDelete = signal(false);
  const connectingId = signal<string | null>(null);
  const password = signal("");
  const scanning = signal(false);
  const completing = signal(false);
  const debugOpen = signal(false);
  let scanController: AbortController | null = null;
  let editRequest = 0;

  const insets = safeAreaInsets();
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const connections = () => props.connection?.connections ?? [];
  const busy = () => props.connection?.isBusy ?? false;
  const pending = () => props.connection?.pendingConnection;
  const error = () => props.connection?.error;
  const setError = (value: string | null) => props.connection?.setError(value);
  const actions = () => connections().find((connection) => connection.id === actionsId());
  const editing = () => {
    const target = form();
    return target?.kind === "edit" ? connections().find((connection) => connection.id === target.id) : undefined;
  };
  const editingRelay = () => {
    const connection = editing();
    return connection ? relayOnly(connection) : false;
  };
  const live = () => props.mode === "instances"
    ? connections().find((connection) => connection.id === props.activeConnectionId)
    : undefined;
  const lead = () => live() ?? connections()[0];
  const address = (connection: Pick<MobileSavedConnection, "id" | "candidates">, resolved?: string) =>
    relayOnly(connection) ? t("mobile.connect.relay.badge") : resolved ?? props.displayAddresses?.[connection.id] ?? "";
  const closeForm = () => {
    editRequest += 1;
    form.set(null);
    url.set("");
    label.set("");
    token.set("");
    headers.set([]);
    setError(null);
  };
  const openAdd = () => {
    editRequest += 1;
    setError(null);
    form.set({ kind: "add" });
  };
  const openHub = (target: PhoneConnectTarget) => {
    if (target.kind === "pairing") {
      setError(t("mobile.instances.hub.pairing"));
      return;
    }
    openAdd();
    url.set(target.url);
    label.set(target.label);
  };
  const openEdit = async (connection: MobileSavedConnection) => {
    const request = ++editRequest;
    actionsId.set(null);
    try {
      const fields = await props.editFields?.(connection);
      if (request !== editRequest) return;
      url.set(relayOnly(connection) ? "" : fields?.url ?? address(connection));
      label.set(connection.label);
      token.set(fields?.clientToken ?? connection.clientToken ?? "");
      headers.set(fields?.headers ?? []);
      form.set({ kind: "edit", id: connection.id });
      setError(null);
    } catch {
      if (request === editRequest) setError(t("mobile.connect.headers.error"));
    }
  };
  const redeem = async (pairing: PairingConnectionPayload) => {
    const refusal = mobileConnectLinkRefusalKey(pairing);
    if (refusal) setError(translate(refusal));
    else await props.connection?.redeemPairingConnection(pairing);
  };
  const changeUrl = (value: string) => {
    const trimmed = value.trim();
    if (props.mode === "welcome" && /^openchamber:\/\//i.test(trimmed)) {
      const pairing = parsePairingConnectionPayload(trimmed) ?? parsePairingConnectionPayloadString(trimmed);
      if (pairing) {
        void redeem(pairing);
        return;
      }
    }
    url.set(value);
  };
  const formConnect = () => props.mode === "welcome" && form()?.kind === "add";
  const formDisabled = () => formConnect() ? busy() || scanning() || !url().trim() : saving();
  const submitForm = async () => {
    const connection = props.connection;
    if (!connection || formDisabled()) return;
    const anyHeaders = headers().some((header) => header.name.trim() || header.value.trim());
    if (!editingRelay() && anyHeaders && !props.buildHeaderValues) {
      setError(t("mobile.connect.headers.error"));
      return;
    }
    const requestHeaders = editingRelay() ? undefined : props.buildHeaderValues?.(headers()) ?? {};
    const fields = { url: url(), label: label(), clientToken: token() };
    if (formConnect()) {
      await connection.connect({ ...fields, requestHeaders: anyHeaders ? requestHeaders : undefined });
      return;
    }
    saving.set(true);
    try {
      const saved = await connection.saveConnection({ ...fields, id: editing()?.id, requestHeaders });
      if (saved) closeForm();
    } finally {
      saving.set(false);
    }
  };
  const scan = async () => {
    const read = props.scanConnectionQr;
    if (!read || scanController || busy()) return;
    const controller = new AbortController();
    scanController = controller;
    setError(null);
    scanning.set(true);
    try {
      const result = await read({ signal: controller.signal });
      if (scanController !== controller) return;
      scanning.set(false);
      if (result.status === "ok") {
        url.set(result.url);
        if (result.label) label.set(result.label);
        if (result.clientToken) token.set(result.clientToken);
        if (props.mode === "welcome") {
          completing.set(true);
          await props.connection?.connect({ url: result.url, clientToken: result.clientToken, label: result.label });
        } else {
          form.set({ kind: "add" });
        }
      } else if (result.status === "pairing") {
        completing.set(true);
        await redeem(result.pairing);
      } else if (result.status !== "cancelled") {
        setError(t(result.status === "permission-denied" ? "mobile.connect.scan.permissionDenied" : `mobile.connect.scan.${result.status}`));
      }
    } finally {
      if (scanController === controller) {
        scanController = null;
        scanning.set(false);
        completing.set(false);
      }
    }
  };
  cleanup(() => {
    scanController?.abort();
    scanController = null;
    editRequest += 1;
  });
  const connect = async ({ id, candidates, clientToken, label }: MobileSavedConnection) => {
    if (!props.connection || busy()) return;
    connectingId.set(id);
    try {
      await props.connection.connect({ id, candidates, clientToken, label });
    } finally {
      connectingId.set(null);
    }
  };
  const closeActions = () => {
    actionsId.set(null);
    confirmingDelete.set(false);
  };
  const remove = async (target: MobileSavedConnection) => {
    editRequest += 1;
    closeActions();
    if (editing()?.id === target.id) closeForm();
    const wasLast = connections().length === 1;
    const wasActive = props.activeConnectionId === target.id;
    await props.forgetPushToken?.(target);
    const removed = await props.connection?.removeConnection(target.id);
    if (removed && props.mode === "instances" && (wasLast || wasActive)) props.onActiveConnectionDeleted();
  };
  const unlockDisabled = () => props.connection?.isPasswordBusy === true || !password().trim();
  const unlock = () => {
    if (!unlockDisabled()) void props.connection?.submitPassword(password());
  };

  const notice = () => {
    const value = props.mode === "welcome" ? props.notice : null;
    if (!value) return null;
    const key = value.kind === "auth-expired" ? "authExpired" : value.kind === "relay-limit" ? "relayLimit" : "unreachable";
    return (
      <View testID={id("notice")} accessibilityLiveRegion="polite" class="flex-row items-center gap-2.5 rounded-lg bg-status-warning-background px-3 py-2.5">
        <Icon name={value.kind === "auth-expired" ? "lock" : "cloud-off"} class="size-4 shrink-0 text-status-warning" />
        <Text class={`min-w-0 flex-1 ${META} text-foreground`}>{t(`mobile.connect.notice.${key}`, { label: value.label })}</Text>
      </View>
    );
  };
  const errorLine = () => error() ? <Text testID={id("error")} class={`px-1 ${META} text-status-error-text`}>{error()}</Text> : null;
  const logo = (size: number) => (
    <View testID={id("logo")} delayLongPress={700} onLongPress={() => debugOpen.set(true)}>
      <OpenChamberLogo width={size} height={size} />
    </View>
  );
  const manual = () => t(props.mode === "welcome" ? "mobile.connect.manual.toggle" : "mobile.instances.addManual");
  const scanDisabled = () => scanning() || busy();
  const firstRun = () => (
    <View class="min-h-0 flex-1">
      <View class="items-start gap-3 px-2" style={{ paddingTop: windowSize().height * 0.1 }}>
        {logo(44)}
        <Text role="header" class="text-balance text-3xl font-normal tracking-tight text-foreground">{t("mobile.connect.firstRun.title")}</Text>
        <Text class={`${LABEL} text-muted-foreground`}>{t("mobile.connect.firstRun.description")}</Text>
      </View>
      <View class="mt-auto gap-3 pt-6">
        {notice()}
        {!form() && error() ? <View class="items-center">{errorLine()}</View> : null}
        <View class="flex-row gap-2">
          {props.scanConnectionQr ? (
            <View role="button" testID={id("scan")} disabled={scanDisabled()} accessibilityState={{ disabled: scanDisabled() }}
              accessibilityLabel={`${t(busy() ? "mobile.connect.connecting" : "mobile.connect.scanQr")} ${t("settings.machines.devices.connectPhone")}`}
              class={`${TILE} flex-1 gap-6 p-3.5 active:bg-interactive-hover disabled:opacity-60`} onPress={() => void scan()}>
              <Icon name="scan-2" class={`size-5 text-muted-foreground ${props.scanBlinkClass ?? ""}`} />
              <View>
                <Text class={`${LABEL} font-medium`}>{t(busy() ? "mobile.connect.connecting" : "mobile.connect.scanQr")}</Text>
                <Text class={`${MICRO} text-muted-foreground`}>{t("settings.machines.devices.connectPhone")}</Text>
              </View>
            </View>
          ) : null}
          <View role="button" testID={id("manual")} accessibilityLabel={`${t("mobile.connect.manual.toggle")} ${t("mobile.connect.firstRun.addressHint")}`}
            class={`${TILE} flex-1 gap-6 p-3.5 active:bg-interactive-hover`} onPress={openAdd}>
            <Icon name="link" class="size-5 text-muted-foreground" />
            <View>
              <Text class={`${LABEL} font-medium`}>{t("mobile.connect.manual.toggle")}</Text>
              <Text class={`${MICRO} text-muted-foreground`}>{t("mobile.connect.firstRun.addressHint")}</Text>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
  const more = (connection: MobileSavedConnection, position = "") => (
    <View role="button" testID={id(`actions-${connection.id}`)} accessibilityLabel={t("mobile.instances.actionsAria", { label: connection.label })}
      class={`size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-interactive-hover ${position}`}
      onPress={() => actionsId.set(connection.id)}>
      <Icon name="more" class="size-4" />
    </View>
  );
  const leadCard = (connection: MobileSavedConnection) => (
    <View testID={id(`card-${connection.id}`)} role="region" accessibilityLabel={connection.label}
      class={`${TILE} relative shrink-0 p-4`} delayLongPress={700}
      onLongPress={props.mode === "instances" ? () => debugOpen.set(true) : undefined}>
      {more(connection, "absolute top-1.5 end-1.5 z-[1]")}
      {live() ? null : <Text class={`pb-1 ${MICRO} text-muted-foreground`}>{t("mobile.connect.lastConnected")}</Text>}
      <Text role="header" class={`${TITLE} truncate pe-8`}>{connection.label}</Text>
      <Text style={{ writingDirection: "ltr" }} class={`${META} truncate pe-8 text-muted-foreground`}>{address(connection)}</Text>
      {live() ? (
        <MobileConnectionHeartbeat status={
          <View class="min-w-0 flex-row items-center gap-2">
            <View class="size-1.5 shrink-0 rounded-full bg-status-success" accessibilityElementsHidden />
            <Text class={`${META} truncate`}>{t(props.relayActive ? "mobile.instances.status.connectedRelay" : "mobile.instances.status.connectedDirect")}</Text>
          </View>
        } />
      ) : (
        <View class="h-9 flex-row items-center pt-3">
          <Button testID={id(`connect-${connection.id}`)} disabled={busy()} onPress={() => void connect(connection)}
            accessibilityLabel={t(connectingId() === connection.id ? "mobile.connect.connecting" : "mobile.connect.connectButton")}>
            {connectingId() === connection.id ? <Icon name="loader-4" class="size-4 animate-spin" /> : null}
            <Text>{t(connectingId() === connection.id ? "mobile.connect.connecting" : "mobile.connect.connectButton")}</Text>
          </Button>
        </View>
      )}
    </View>
  );
  const otherList = (connections: MobileSavedConnection[]) => connections.length ? (
    <MobileSheetSection title={t("mobile.connect.saved.other")}>
      {connections.map((connection) => (
        <MobileSheetRow
          testID={id(`connect-${connection.id}`)}
          rowTestID={id(`row-${connection.id}`)}
          disabled={busy()}
          accessibilityLabel={connection.label}
          action={more(connection)}
          onPress={() => void connect(connection)}
          content={
            <View class="min-w-0 flex-1 flex-col py-1.5">
              <Text class="min-w-0 truncate" style={{ writingDirection: "auto" }}>{connection.label}</Text>
              <Text class="min-w-0 truncate text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-normal text-muted-foreground">
                {connectingId() === connection.id ? t("mobile.connect.connecting") : address(connection)}
              </Text>
            </View>
          }
        />
      ))}
    </MobileSheetSection>
  ) : null;
  const addActions = () => (
    <View class="shrink-0 items-center gap-1 pt-3">
      {!form() ? errorLine() : null}
      {props.scanConnectionQr ? (
        <>
          <Button variant="outline" testID={id("scan")} disabled={scanDisabled()} onPress={() => void scan()} accessibilityLabel={t("mobile.connect.scanQr")}>
            <Icon name="scan-2" class={`size-4 ${props.scanBlinkClass ?? ""}`} />
            <Text>{t("mobile.connect.scanQr")}</Text>
          </Button>
          <View role="button" testID={id("manual")} accessibilityLabel={manual()} class={`min-h-9 justify-center px-2 ${META} text-muted-foreground active:text-foreground`} onPress={openAdd}>
            <Text>{manual()}</Text>
          </View>
        </>
      ) : (
        <Button variant="outline" testID={id("manual")} onPress={openAdd} accessibilityLabel={manual()}>
          <Icon name="link" class="size-4" />
          <Text>{manual()}</Text>
        </Button>
      )}
    </View>
  );
  const passwordPrompt = (connection: NonNullable<ConnectionModel["pendingConnection"]>) => (
    <View class="w-full gap-3">
      <View class={`${TILE} p-4`}>
        <Text class={`${TITLE} truncate`}>{connection.label}</Text>
        <Text class={`${META} truncate text-muted-foreground`}>{address(connection, props.pendingAddress)}</Text>
      </View>
      <Field kind="password" testID={id("password")} value={password()} label={t("mobile.connect.password.label")}
        placeholder={t("mobile.connect.password.placeholder")} onChange={password.set} onSubmit={unlock} />
      {errorLine()}
      <View class="flex-row items-center justify-end gap-2">
        <Button testID={id("cancel-password")} variant="ghost" label={t("mobile.connect.cancelPassword")}
          onPress={() => { password.set(""); props.connection?.cancelPassword(); }} />
        <Button testID={id("unlock")} disabled={unlockDisabled()} onPress={unlock}
          label={t(props.connection?.isPasswordBusy ? "mobile.connect.connecting" : "mobile.connect.unlockButton")} />
      </View>
    </View>
  );
  const body = () => {
    const locked = pending();
    if (locked) return passwordPrompt(locked);
    const primary = lead();
    const machines = props.connection ? (
      <MobileMachines savedIds={props.savedIds ?? new Set()} connector={props.connection.connectAccountMachine}
        disabled={busy()} welcome={props.mode === "welcome"} hub={live() ? openHub : null} />
    ) : null;
    return primary ? (
      <View class="min-h-0 flex-1 gap-3">
        {notice()}
        {leadCard(primary)}
        <View class="mt-auto">{machines}{otherList(connections().filter((item) => item !== primary))}</View>
      </View>
    ) : (
      <>{firstRun()}<View class="pt-3">{machines}</View></>
    );
  };
  const editActions = () => {
    const selected = actions();
    return selected ? (
      <>
        <MobileSheetRow icon="edit" testID={id("edit")} disabled={saving()} onPress={() => void openEdit(selected)} label={t("mobile.instances.edit")} />
        <MobileSheetRow icon="delete-bin" testID={id("delete")} destructive disabled={saving()}
          onPress={() => confirmingDelete() ? void remove(selected) : confirmingDelete.set(true)}
          label={confirmingDelete() ? t("mobile.instances.confirmDeleteAria", { label: selected.label }) : t("mobile.instances.delete")} />
      </>
    ) : null;
  };
  const formBody = () => (
    <View class="gap-3 px-1 pb-1">
      {editingRelay() ? null : (
        <Field kind="url" testID={id("url")} value={url()} label={t("mobile.connect.url.label")} placeholder={t("mobile.connect.url.placeholder")}
          onChange={changeUrl} onSubmit={() => void submitForm()} />
      )}
      <Field kind="name" testID={id("label")} value={label()} label={t("mobile.instances.label.label")} placeholder={t("mobile.instances.label.placeholder")}
        onChange={label.set} onSubmit={() => void submitForm()} />
      {editingRelay() ? null : (
        <>
          <Field testID={id("token")} value={token()} label={t("mobile.connect.token.label")} placeholder={t("mobile.connect.token.placeholder")}
            hint={t("mobile.connect.token.hint")} onChange={token.set} onSubmit={() => void submitForm()} />
          <MobileConnectionHeaders value={headers()} onChange={headers.set} disabled={saving() || busy()} />
        </>
      )}
      {errorLine()}
      <View class="flex-row justify-end">
        <Button testID={id("submit")} disabled={formDisabled()} onPress={() => void submitForm()}
          label={t(formConnect() ? busy() ? "mobile.connect.connecting" : "mobile.connect.connectButton" : editing() ? "mobile.instances.saveEdit" : "mobile.instances.saveNew")} />
      </View>
    </View>
  );
  const footer = () => pending() || !lead() ? null : addActions();
  return (
    <View testID={props.testID} class="min-h-0 flex-1">
      <View class="min-h-0 flex-1" accessibilityElementsHidden={Boolean(actions() || (form() && !pending()) || debugOpen() || scanning() || completing())}>
        {props.mode === "instances" ? (
          <>
            <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="min-h-full px-3 py-3" disableHorizontal>{body()}</ScrollableOverlay>
            {pending() || !lead() ? null : <View class="px-3 pb-3">{footer()}</View>}
          </>
        ) : (
          <Scroll class="min-h-0 flex-1 bg-background" contentClass="min-h-full">
            <View class="flex-1 items-center" style={{ paddingTop: insets().top + 16, paddingBottom: insets().bottom + 16, paddingLeft: insets().left + 16, paddingRight: insets().right + 16 }}>
              <View class="w-full max-w-[380px] flex-1">
                {lead() || pending() ? <View class="flex-row items-center gap-2 px-1 pb-4 pt-2">{logo(24)}<Text class={`${LABEL} font-semibold`}>OpenChamber</Text></View> : null}
                {body()}
                {footer()}
              </View>
            </View>
          </Scroll>
        )}
      </View>
      {scanning() ? <MobileQrScannerOverlay onCancel={() => scanController?.abort()} /> : null}
      {completing() ? <MobileQrConnectionLoading /> : null}
      {debugOpen() ? <MobileConnectionDebugPanel onClose={() => debugOpen.set(false)} /> : null}
      <MobileOverlayPanel testID={id("actions-sheet")} open={actions() !== undefined} title={actions()?.label ?? ""} onClose={closeActions}>
        {editActions()}
      </MobileOverlayPanel>
      <MobileOverlayPanel testID={id("form")} open={Boolean(form() && !pending())} onClose={closeForm}
        title={t(form()?.kind === "edit" ? "mobile.instances.editTitle" : props.mode === "welcome" ? "mobile.connect.manual.toggle" : "settings.machines.add.title")}>
        {formBody()}
      </MobileOverlayPanel>
    </View>
  );
}
