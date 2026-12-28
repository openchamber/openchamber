import { Text, View, type JSX } from "nsh";
import { Input as NativeInput } from "nsh/base";

import type { I18nKey } from "@/lib/i18n";
import {
  catalogComponentName,
  catalogMcpComponent,
  interpolateCatalogTokens,
  type CatalogComponent,
  type CatalogEntry,
  type CatalogMcpComponent,
} from "@/lib/integrations-catalog/registry";

import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges, Input } from "./input/input";
import {
  BrandTile,
  catalogComponentHref,
  catalogComponentKey,
  CATEGORY_LABEL_KEY,
  COMPONENT_ICON,
  LinkText,
  part,
  REQUIRES_KEY,
  SectionHeading,
  STATUS_TEXT,
  type CardStatus,
  type IntegrationsCatalogViewProps,
} from "./integrations-catalog-model";
import type { IntegrationsCatalog } from "./integrations-catalog-state";
import { McpOAuthSignIn } from "./mcp-o-auth-sign-in";

export function createCatalogDetail(catalog: IntegrationsCatalog, props: IntegrationsCatalogViewProps) {
  const {
    readInput, setInputValue, readToken, setTokenValue, runtimeOf, mcp, mcpSignInActive, directory, pendingSignInId,
    isComponentInstalled, inputsOf, configureComponent, isEntryInstalled, busyId, confirm, installEntry, canInstallEntry,
    requestInstall, openInSettings, statusOf, isMcpInstalled, showEntry, componentKindLabelKey,
  } = catalog;

  const field = (label: string, control: JSX.Element, extra?: JSX.Element) => (
    <View class="flex-row flex-wrap items-center gap-x-4 gap-y-1.5">
      <Text class="w-36 shrink-0 text-[14px] leading-[20px] text-muted-foreground">{label}</Text>
      <View class="w-full max-w-xs">{control}</View>
      {extra}
    </View>
  );

  const setup = (entry: CatalogEntry, component: CatalogMcpComponent) => {
    const needsToken = component.auth === "token" && Boolean(component.remote);
    const notes = [
      ...(component.local
        ? [...(component.local.requires ?? []).map((requirement) => t(REQUIRES_KEY[requirement])), t("integrationsCatalog.local.note"), t("integrationsCatalog.requires.prefix")]
        : []),
      ...(component.auth === "oauth" && component.remote ? [t("integrationsCatalog.oauth.note")] : []),
    ];
    if (!needsToken && !entry.inputs && notes.length === 0) return null;
    return (
      <View testID={part(props.testID, "setup")} class="flex-col gap-3">
        <SectionHeading title={t("integrationsCatalog.detail.setup")} />
        {entry.inputs?.map((input) =>
          field(
            translate(input.labelKey),
            <Input
              testID={part(props.testID, `input-${input.id}`)}
              value={readInput(entry, input.id)}
              onChange={(next) => setInputValue(entry.id, input.id, next)}
              placeholder={input.placeholder}
              label={translate(input.labelKey)}
            />,
          ),
        )}
        {needsToken
          ? field(
              t("integrationsCatalog.token.label"),
              <View class={cx(FIELD_SURFACE, "h-8 w-full min-w-0 flex-row items-center px-2.5")}>
                <FieldEdges radius={7} />
                <NativeInput
                  testID={part(props.testID, "token")}
                  value={readToken(entry)}
                  onChange={({ value }) => setTokenValue(entry.id, value)}
                  placeholder={t("integrationsCatalog.token.placeholder")}
                  accessibilityLabel={t("integrationsCatalog.token.label")}
                  autoComplete="off"
                  autoCorrect={false}
                  autoCapitalize="none"
                  masked
                  submitBehavior="submit" class="h-[1.3125rem] flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground"
                />
              </View>,
              component.tokenHelpUrl ? <LinkText testID={part(props.testID, "token-help")} href={component.tokenHelpUrl} label={t("integrationsCatalog.token.getToken")} class="text-muted-foreground" /> : undefined,
            )
          : null}
        {needsToken && component.remote?.tokenOptional ? <Text class="text-[14px] leading-[20px] text-muted-foreground">{t("integrationsCatalog.token.optional")}</Text> : null}
        {notes.length > 0 ? <Text class="text-[14px] leading-[20px] text-muted-foreground">{notes.join(" ")}</Text> : null}
      </View>
    );
  };

  const connection = (entry: CatalogEntry, component: CatalogMcpComponent) => {
    const runtime = runtimeOf(entry);
    const disabled = mcp().servers.find((candidate) => candidate.name === entry.id)?.disabled === true;
    const offersSignIn = !disabled && (mcpSignInActive() || runtime === "needs_auth" || (component.auth === "oauth" && (runtime === "failed" || runtime === "connected")));
    const state: CardStatus = disabled
      ? { label: t("integrationsCatalog.status.disabled"), tone: "neutral" }
      : runtime === "connected"
        ? { label: t("integrationsCatalog.connection.connected"), tone: "success" }
        : runtime === "needs_auth"
          ? { label: t("integrationsCatalog.status.needsAuth"), tone: "warning" }
          : runtime === "failed"
            ? { label: t("integrationsCatalog.status.failed"), tone: "warning" }
            : { label: t("integrationsCatalog.connection.idle"), tone: "neutral" };
    return (
      <View testID={part(props.testID, "connection")} class="flex-col gap-3">
        <SectionHeading title={t("integrationsCatalog.detail.connection")} />
        <View class="rounded-xl border border-interactive-border bg-surface-elevated p-4">
          <View class="flex-row items-center gap-3">
            <BrandTile entry={entry} size="sm" vendorLogo={props.vendorLogo} />
            <Text class="min-w-0 flex-1 truncate text-[14px] leading-[20px] text-foreground">{entry.name}</Text>
            <View testID={part(props.testID, "connection-state")} class={cx("shrink-0 flex-row items-center gap-1.5", STATUS_TEXT[state.tone])}>
              <View accessibilityElementsHidden class="size-1.5 rounded-full bg-current" />
              <Text class="text-[14px] leading-[20px]">{state.label}</Text>
            </View>
          </View>
          {offersSignIn ? (
            <View class="mt-4 border-t border-interactive-border pt-4">
              {runtime === "needs_auth" ? <Text class="mb-3 text-[14px] leading-[20px] text-muted-foreground">{t("integrationsCatalog.oauth.waiting")}</Text> : null}
              <McpOAuthSignIn
                serverName={entry.id}
                directory={directory()}
                autoStart={runtime === "needs_auth" && pendingSignInId() === entry.id}
                connectLabel={runtime === "failed" ? t("settings.mcp.page.actions.signInAgain") : runtime === "connected" ? t("settings.mcp.page.actions.authorize") : undefined}
                onConnected={() => props.mcp?.connect?.(entry.id, directory())}
                onActiveChange={(active: boolean) => mcpSignInActive.set(active)}
              />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  const componentRow = (entry: CatalogEntry, component: CatalogComponent) => {
    const installed = isComponentInstalled(entry, component);
    const href = catalogComponentHref(component);
    const rowID = part(props.testID, `component-${catalogComponentKey(component)}`);
    const detail =
      component.kind === "mcp"
        ? component.remote
          ? interpolateCatalogTokens(component.remote.url, inputsOf(entry))
          : component.local?.command.join(" ") ?? null
        : component.kind === "skill"
          ? `${component.source} · ${component.subpath}`
          : component.kind === "plugin"
            ? [component.spec, component.license].filter(Boolean).join(" · ")
            : component.gitUrl;
    return (
      <View testID={rowID} class="flex-row items-center gap-3 py-3">
        <View class="size-9 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-muted-foreground">
          <Icon name={COMPONENT_ICON[component.kind]} class="size-4" />
        </View>
        <View class="min-w-0 flex-1">
          <Text class="truncate text-[14px] leading-[20px] text-foreground">{catalogComponentName(entry, component)}</Text>
          {detail ? <Text class="truncate font-mono text-[12px] leading-[16px] text-muted-foreground" style={{ direction: "ltr" }}>{detail}</Text> : null}
          {component.kind === "skill" && component.termsUrl ? <LinkText href={component.termsUrl} label={t("integrationsCatalog.component.terms")} class="mt-0.5 self-start text-muted-foreground" /> : null}
        </View>
        <View class="shrink-0 flex-row items-center gap-0.5">
          {installed ? (
            <>
              <View class="me-1 flex-row items-center gap-1 text-status-success">
                <Icon name="check" class="size-3.5" />
                <Text class="text-[12px] leading-[17px]">{t("integrationsCatalog.status.installed")}</Text>
              </View>
              <Button
                testID={part(rowID, "configure")}
                variant="ghost"
                size="icon"
                class="size-7 text-muted-foreground hover:text-foreground"
                accessibilityLabel={t("integrationsCatalog.action.configure")}
                onPress={() => configureComponent(entry, component)}
              >
                <Icon name="settings-3" class="size-4" />
              </Button>
            </>
          ) : isEntryInstalled(entry) ? (
            <Button
              testID={part(rowID, "install")}
              variant="outline"
              size="xs"
              class="me-1"
              disabled={busyId() === entry.id}
              onPress={() => {
                if (component.kind === "plugin") confirm.set({ kind: "plugin-install", entry, component });
                else void installEntry(entry, component);
              }}
              label={t("integrationsCatalog.action.install")}
            />
          ) : null}
          {href ? (
            <View testID={part(rowID, "source")} role="link" class="size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-btn-ghost-bg-hover hover:text-foreground" accessibilityLabel={t("integrationsCatalog.info.source")} onPress={() => void openUrl(href)}>
              <Icon name="external-link" class="size-4" />
            </View>
          ) : null}
        </View>
      </View>
    );
  };

  const componentGroup = (entry: CatalogEntry, kind: CatalogComponent["kind"], titleKey: I18nKey) => {
    const components = entry.components.filter((component) => component.kind === kind);
    if (components.length === 0) return null;
    return (
      <View>
        <SectionHeading title={translate(titleKey)} count={kind === "mcp" ? undefined : components.length} />
        {components.map((component, index) => (
          <View>
            {index > 0 ? <View class="h-px bg-interactive-border" /> : null}
            {componentRow(entry, component)}
          </View>
        ))}
      </View>
    );
  };

  const headerActions = (entry: CatalogEntry) => {
    const isBusy = busyId() === entry.id;
    if (!isEntryInstalled(entry)) {
      return (
        <Button testID={part(props.testID, "detail-install")} size="lg" disabled={isBusy || !canInstallEntry(entry)} onPress={() => requestInstall(entry)}>
          <Icon name={isBusy ? "loader-4" : "add"} class={cx("size-4", isBusy && "animate-spin")} />
          <Text>{isBusy ? t("integrationsCatalog.action.installing") : t("integrationsCatalog.action.install")}</Text>
        </Button>
      );
    }
    return (
      <View class="flex-row items-center gap-1.5">
        <DropdownMenu
          align="end"
          trigger={
            <Button testID={part(props.testID, "detail-more")} variant="ghost" size="icon" class="size-9 text-muted-foreground hover:text-foreground" disabled={isBusy} accessibilityLabel={t("integrationsCatalog.action.more")}>
              <Icon name="more" class="size-4" />
            </Button>
          }
        >
          <DropdownMenuItem testID={part(props.testID, "detail-uninstall")} variant="destructive" icon="delete-bin" onSelect={() => confirm.set({ kind: "uninstall", entry })} label={t("integrationsCatalog.action.uninstall")} />
        </DropdownMenu>
        <Button testID={part(props.testID, "detail-manage")} variant="outline" size="lg" onPress={() => openInSettings(entry)}>
          <Icon name="settings-3" class="size-4" />
          <Text>{t("integrationsCatalog.action.manage")}</Text>
        </Button>
      </View>
    );
  };

  const infoRow = (label: string, value: JSX.Element) => (
    <View class="flex-row gap-x-8">
      <Text class="w-32 shrink-0 text-[14px] leading-[20px] text-muted-foreground">{label}</Text>
      <View class="min-w-0 flex-1">{value}</View>
    </View>
  );

  const detail = (entry: CatalogEntry) => {
    const status = statusOf(entry);
    const component = catalogMcpComponent(entry);
    const installed = isEntryInstalled(entry);
    const mcpInstalled = Boolean(component) && isMcpInstalled(entry);
    const sources = [...new Set(entry.components.flatMap((candidate) => (candidate.kind === "skill" ? [candidate.source] : [])))];
    return (
      <View testID={part(props.testID, "detail")} class="w-full max-w-3xl self-center px-8 pb-12 pt-4">
        <View role="navigation" accessibilityLabel={t("integrationsCatalog.page.title")} class="flex-row items-center gap-1">
          <View testID={part(props.testID, "detail-back")} role="button" onPress={() => showEntry(null)} class="rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Text class="text-[14px] leading-[20px]">{t("integrationsCatalog.page.title")}</Text>
          </View>
          <Icon name="arrow-right-s" class="size-4 text-muted-foreground" />
          <Text class="truncate text-[14px] leading-[20px] text-foreground">{entry.name}</Text>
        </View>
        <View class="mt-8">
          <BrandTile entry={entry} size="lg" vendorLogo={props.vendorLogo} />
          <View class="mt-4 flex-row flex-wrap items-start justify-between gap-4">
            <View class="min-w-0 flex-1">
              <Text role="header" class="text-[24px] leading-[32px] font-semibold text-foreground">{entry.name}</Text>
              <Text class="mt-1 text-[14px] leading-[20px] text-muted-foreground">{translate(entry.descriptionKey)}</Text>
              <View class="mt-2 flex-row flex-wrap items-center gap-x-3 gap-y-1">
                <View class="flex-row items-center gap-1">
                  <Text class="text-[14px] leading-[20px] text-muted-foreground">{entry.publisher}</Text>
                  {entry.verified ? (
                    <View role="image" accessibilityLabel={t("integrationsCatalog.detail.official")}>
                      <Icon name="verified-badge" class="size-4 text-status-info" />
                    </View>
                  ) : null}
                </View>
                {installed || entry.status === "beta" ? (
                  <View testID={part(props.testID, "detail-status")} class={cx("flex-row items-center gap-1.5", installed ? STATUS_TEXT[status.tone] : "text-muted-foreground")}>
                    <View accessibilityElementsHidden class="size-1.5 rounded-full bg-current" />
                    <Text class="text-[14px] leading-[20px]">{installed ? status.label : t("integrationsCatalog.status.beta")}</Text>
                  </View>
                ) : null}
              </View>
            </View>
            <View class="shrink-0 flex-row items-center">{headerActions(entry)}</View>
          </View>
        </View>
        <View class="mt-10 flex-col gap-10">
          {component && !mcpInstalled ? setup(entry, component) : null}
          {component && mcpInstalled ? connection(entry, component) : null}
          <View class="flex-col gap-3">
            <SectionHeading title={t("integrationsCatalog.detail.about")} />
            <Text class="text-[14px] leading-[22.75px] text-foreground">{translate(entry.detailsKey)}</Text>
          </View>
          {componentGroup(entry, "mcp", "integrationsCatalog.group.mcp")}
          {componentGroup(entry, "skill", "integrationsCatalog.group.skills")}
          {componentGroup(entry, "plugin", "integrationsCatalog.group.plugin")}
          {componentGroup(entry, "extension", "integrationsCatalog.group.extension")}
          <View class="flex-col gap-3">
            <SectionHeading title={t("integrationsCatalog.detail.info")} />
            <View class="flex-col gap-y-2.5">
              {infoRow(t("integrationsCatalog.info.developer"), <Text class="text-[14px] leading-[20px] text-foreground">{entry.publisher}</Text>)}
              {infoRow(t("integrationsCatalog.info.category"), <Text class="text-[14px] leading-[20px] text-foreground">{entry.categories.map((target) => translate(CATEGORY_LABEL_KEY[target])).join(", ")}</Text>)}
              {component ? infoRow(t("integrationsCatalog.info.auth"), <Text class="text-[14px] leading-[20px] text-foreground">{translate(componentKindLabelKey(component))}</Text>) : null}
              {infoRow(t("integrationsCatalog.info.website"), <LinkText testID={part(props.testID, "detail-website")} href={entry.homepage} label={entry.homepage.replace(/^https?:\/\//, "")} class="text-[14px]" />)}
              {sources.map((source) => infoRow(t("integrationsCatalog.info.source"), <LinkText href={`https://github.com/${source}`} label={source} mono />))}
            </View>
          </View>
          <Text class="text-[12px] leading-[19.5px] text-muted-foreground">{t("integrationsCatalog.detail.dataNote")}</Text>
        </View>
      </View>
    );
  };

  return { detail };
}

export type CatalogDetail = ReturnType<typeof createCatalogDetail>;
