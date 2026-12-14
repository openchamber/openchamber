import { host, platform, signal, View, windowSize } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SpaceSetupOutputDialog } from "../../src/ui/space-setup-output";
import {
  BLOCKED_DOMAINS,
  DOMAIN_ERROR,
  FIRST_DOMAIN,
  READ_ERROR,
  SECOND_DOMAIN,
  setupFixtureAliases,
  setupFixtureState,
  SPACE_ID,
} from "../../src/ui/space-setup-output.states";
import { probe } from "../probe";

export function SpaceSetupOutputDialogFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = setupFixtureState(String(host.params.case ?? host.params.state ?? host.params.unit));
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const open = signal(!state.closed);
  const entry = signal(state.entry);
  const opening = signal<string | null>(state.domainState === "opening" ? FIRST_DOMAIN : null);
  const error = signal<string | null>(state.domainState === "failed" ? FIRST_DOMAIN : null);
  const failureText = (message: string) => t("spaces.failure.unexpected", { message });
  const close = () => {
    probe("close")();
    open.set(false);
  };
  const openDomain = async (domain: string) => {
    probe(`allow:${domain}`)();
    opening.set(domain);
    error.set(null);
    await Promise.resolve();
    const current = entry();
    if (domain === SECOND_DOMAIN) {
      error.set(domain);
    } else if (current?.network) {
      entry.set({ ...current, network: { ...current.network, domains: [...current.network.domains, domain] } });
    }
    opening.set(null);
    return domain !== SECOND_DOMAIN;
  };
  const reopen = () => {
    entry.set(state.entry);
    open.set(true);
    probe("open")();
  };
  const outputRead = () => {
    if (state.response === "failed") return { kind: "failed", reason: failureText(READ_ERROR) } as const;
    if (state.response) return { kind: "read", answer: state.response } as const;
    return undefined;
  };

  return (
    <View testID="fixture" class="items-start bg-background text-foreground antialiased" style={{ ...windowSize(), direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {ready() ? (
        <View testID={`${state.id}-frame`} class="size-full items-start p-4">
          {open() ? null : <Button testID={`${state.id}-trigger`} size="sm" variant="outline" label="Show setup output" onPress={reopen} />}
          <SpaceSetupOutputDialog
            testID={state.id}
            isMobile={state.mobile === true}
            spaceId={open() ? SPACE_ID : null}
            entry={entry()}
            outputRead={outputRead()}
            blockedDomains={state.journal === "ready" ? BLOCKED_DOMAINS : undefined}
            domainAccess={{
              opening: opening(),
              error: error() ? { domain: error() ?? "", text: failureText(DOMAIN_ERROR) } : null,
              open: openDomain,
            }}
            closeSetupOutputDialog={close}
            runSpaceAction={(spaceId, action) => probe(`retry:${spaceId}:${action}`)()}
          />
        </View>
      ) : null}
    </View>
  );
}

export const spaceSetupOutputFixtures = setupFixtureAliases.map((id) => [id, SpaceSetupOutputDialogFixture] as const);
