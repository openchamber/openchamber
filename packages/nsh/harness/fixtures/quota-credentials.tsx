import { cleanup, host, platform, signal, View } from "nsh";

import { direction, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { QuotaCredentials } from "../../src/ui/quota-credentials";
import type { QuotaCredentialsRequest } from "../../src/ui/quota-credentials";
import { quotaCredentialsFixtureReply, quotaCredentialsFixtureWidth, quotaCredentialsStates } from "../../src/ui/quota-credentials.states";
import type { QuotaCredentialsState } from "../../src/ui/quota-credentials.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function Frame({ state }: { state: QuotaCredentialsState }) {
  const runtimeFetch: QuotaCredentialsRequest = async (path, init) => {
    const method = init?.method ?? "GET";
    if (init) probe(`${state.id}:${method}:${path}`)();
    const { body, status } = await quotaCredentialsFixtureReply(state, method, path);
    return { ok: status < 400, json: async () => body };
  };
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <QuotaCredentials testID={state.id} {...state.props} runtimeFetch={runtimeFetch} />
    </View>
  );
}

type Reply = { index: number; body: { configured: boolean; secretMasked?: string } };

function RaceFixture() {
  const provider = signal<"cursor" | "exe-dev">("cursor");
  const pending: ((body: Reply["body"]) => void)[] = [];
  cleanup(host.on<Reply>("quota-credentials:reply", ({ index, body }) => pending[index]?.(body)));
  const runtimeFetch: QuotaCredentialsRequest = async (path, init) => {
    const reply = new Promise<Reply["body"]>((done) => pending.push(done));
    probe(`request:${JSON.stringify({ path, init })}`)();
    const body = await reply;
    return { ok: true, json: async () => body };
  };
  return (
    <View testID="fixture" class="self-start w-[350px] bg-background p-4">
      <View class="flex-row gap-2">
        <Button testID="show-cursor" label="Cursor" onPress={() => provider.set("cursor")} />
        <Button testID="show-exe" label="exe.dev" onPress={() => provider.set("exe-dev")} />
      </View>
      <QuotaCredentials testID="quota-credentials-race" providerId={provider()} providerName={provider()} runtimeFetch={runtimeFetch} />
      <Toaster />
    </View>
  );
}

export function QuotaCredentialsFixture() {
  if (host.params.race === "true") return <RaceFixture />;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(host.params.locale === "en");
  if (!ready()) void showLocale("ar").then((loaded) => ready.set(loaded));
  const selected = quotaCredentialsStates.find(({ id }) => id === host.params.state);
  const states = selected ? [selected] : quotaCredentialsStates;
  return () => ready() ? (
    <View testID="fixture" style={{ width: selected ? selected.width + 32 : quotaCredentialsFixtureWidth, direction: "ltr" }} class="self-start bg-background p-4">
      <View testID="quota-credentials-ready" class="flex-row flex-wrap items-start gap-3">
        {states.map((state) => <Frame state={state} />)}
      </View>
      <Toaster rtl={direction() === "rtl"} />
    </View>
  ) : null;
}
