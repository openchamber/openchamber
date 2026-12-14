import type { SignInMethod } from "@/components/sections/providers/providerAuth";

export const OAUTH_INTEGRATION = "claude-code";

export const ATTEMPT_TIME = { created: 1_760_000_000_000, expires: 1_760_000_600_000 };

export const autoAttempt = {
  attemptID: "att-auto",
  url: "https://auth.example.com/device?client_id=openchamber",
  instructions: "Enter code ABCD-1234 at auth.example.com/device",
  mode: "auto" as const,
  paste: true as const,
  time: ATTEMPT_TIME,
};

export const failingAttempt = { ...autoAttempt, attemptID: "att-fail" };

export const codeAttempt = {
  attemptID: "att-code",
  url: "https://auth.example.com/authorize?response_type=code&client_id=openchamber",
  instructions: "",
  mode: "code" as const,
  time: ATTEMPT_TIME,
};

export const FAILED_MESSAGE = "The provider declined the sign-in.";

export type ProviderOAuthBehaviour = "pending" | "auto" | "code" | "fail";

const oauthMethod = (id: ProviderOAuthBehaviour, label: string, form?: SignInMethod["form"]): SignInMethod => ({ id, type: "oauth", label, form });

export type ProviderOAuthMethodsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  methods: SignInMethod[];
  autoStart: boolean;
  showMethodLabels: boolean;
  showStartButton: boolean;
  cancellable: boolean;
  connectLabel?: string;
};

const browser = oauthMethod("auto", "Sign in with a browser");

export const providerOAuthMethodsStates: readonly ProviderOAuthMethodsState[] = [
  {
    id: "provider-o-auth-methods-idle",
    width: 480,
    direction: "ltr",
    methods: [browser, oauthMethod("code", "Paste an authorization code"), { id: "external", type: "external", label: "Use the signed-in CLI" }],
    autoStart: false,
    showMethodLabels: true,
    showStartButton: true,
    cancellable: false,
  },
  {
    id: "provider-o-auth-methods-prompting",
    width: 480,
    direction: "ltr",
    methods: [oauthMethod("pending", "Sign in to your workspace", [{ key: "workspace", title: "Workspace", type: "string", required: true }])],
    autoStart: true,
    showMethodLabels: true,
    showStartButton: true,
    cancellable: true,
  },
  { id: "provider-o-auth-methods-connecting", width: 480, direction: "ltr", methods: [oauthMethod("pending", "Sign in")], autoStart: true, showMethodLabels: false, showStartButton: false, cancellable: true },
  { id: "provider-o-auth-methods-external", width: 480, direction: "ltr", methods: [{ id: "external", type: "external", label: "Use the signed-in CLI" }], autoStart: true, showMethodLabels: true, showStartButton: true, cancellable: false },
  { id: "provider-o-auth-methods-waiting", width: 480, direction: "ltr", methods: [browser], autoStart: true, showMethodLabels: true, showStartButton: true, cancellable: true },
  { id: "provider-o-auth-methods-code", width: 480, direction: "ltr", methods: [oauthMethod("code", "Paste an authorization code")], autoStart: true, showMethodLabels: true, showStartButton: true, cancellable: true },
  { id: "provider-o-auth-methods-failed", width: 480, direction: "ltr", methods: [oauthMethod("fail", "Sign in")], autoStart: true, showMethodLabels: true, showStartButton: true, cancellable: true },
  {
    id: "provider-o-auth-methods-narrow",
    width: 280,
    direction: "ltr",
    methods: [oauthMethod("auto", "Sign in with a browser on this machine, then come back here")],
    autoStart: true,
    showMethodLabels: true,
    showStartButton: true,
    cancellable: true,
    connectLabel: "Connect account",
  },
  { id: "provider-o-auth-methods-rtl", width: 480, direction: "rtl", methods: [browser], autoStart: true, showMethodLabels: true, showStartButton: true, cancellable: true },
];
