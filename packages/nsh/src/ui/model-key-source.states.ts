import type { HostLoginOffer, KeySourceChoice, SpaceModelProviderOption } from "@/components/session/spaces/spaceModelKeys";

type StateProps = {
  provider: SpaceModelProviderOption;
  login: HostLoginOffer | null;
  choice: KeySourceChoice;
  machine?: string | null;
};

type StateOptions = {
  width?: number;
  direction?: "ltr" | "rtl";
  keysLocked?: boolean;
  translated?: boolean;
};

export type ModelKeySourceState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  keysLocked?: boolean;
  translated?: boolean;
  props: StateProps;
};

const keyed = (name: string, extra: Partial<SpaceModelProviderOption> = {}): SpaceModelProviderOption => ({
  id: "fixture-provider", name, key: { upstream: null, envName: "" }, storedKey: false, storedLogin: false, custom: null, ...extra,
});
const custom = (hasKey: boolean, loopback = false, blocked: "unsupported" | null = null) =>
  keyed("Local Models", { key: null, custom: { hasKey, loopback, blocked } });
const loginOnly = keyed("GitHub Copilot", { key: null });
const login: HostLoginOffer = { name: "GitHub Copilot", state: "usable", expires: null };
const expiringLogin: HostLoginOffer = { name: "ChatGPT", state: "usable", expires: "2099-01-01T00:00:00Z" };

function state(
  name: string,
  provider: SpaceModelProviderOption,
  source: KeySourceChoice["source"],
  overrides: Omit<Partial<StateProps>, "provider"> = {},
  options: StateOptions = {},
): ModelKeySourceState {
  return {
    id: `model-key-source-${name}`,
    width: 340,
    direction: "ltr",
    ...options,
    props: { provider, login: null, choice: { source, envName: "", value: "" }, ...overrides },
  };
}

export const modelKeySourceColumns = [
  [
    state("env", keyed("OpenAI"), "env"),
    state("typed", keyed("Anthropic"), "typed"),
    state("stored", keyed("OpenRouter", { storedKey: true }), "stored"),
    state("signed-in", keyed("OpenCode Go", { storedLogin: true }), "typed", {}, { keysLocked: false }),
    state("locked", keyed("OpenCode Go", { storedLogin: true }), "typed", {}, { keysLocked: true }),
  ],
  [
    state("all-options", keyed("GitHub Copilot", { storedKey: true }), "login", { login }),
    state("login-expiring", keyed("OpenAI"), "login", { login: expiringLogin }),
    state("login-only", loginOnly, "login", { login }),
    state("login-only-expiring", keyed("ChatGPT", { key: null }), "login", { login: expiringLogin }),
    state("login-unavailable", keyed("Mistral"), "login"),
    state("empty", loginOnly, "login"),
  ],
  [
    state("unsupported", custom(true, true, "unsupported"), "login", { machine: "Remote machine" }, { width: 460 }),
    state("custom-host-key", custom(true, true), "login"),
    state("custom-no-key", custom(false, false), "login", { machine: "Remote machine" }),
    state("narrow", custom(false, true), "login", {
      machine: "Integration workstation in the remote development and verification lab",
    }, { width: 168 }),
    state("rtl", keyed("مختبر النماذج", { storedKey: true }), "stored", {}, { direction: "rtl" }),
    state("translated", keyed("مختبر النماذج", { storedKey: true }), "stored", {}, { direction: "rtl", translated: true }),
  ],
] as const;

export const modelKeySourceStates = modelKeySourceColumns.flat();

export function showModelKeySourceState(state: ModelKeySourceState, keysLocked: boolean, translated: boolean) {
  return (state.keysLocked === undefined || state.keysLocked === keysLocked)
    && (state.direction !== "rtl" || Boolean(state.translated) === translated);
}

export const modelKeySourceFixtureControls = {
  policy: { id: "model-key-source-fixture-policy", label: "Lock provider settings" },
  locale: { id: "model-key-source-fixture-locale", label: "العربية" },
};
