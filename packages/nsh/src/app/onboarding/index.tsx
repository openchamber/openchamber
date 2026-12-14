import { Application } from "nsh/desktop";
import { Data } from "openchamber-native";

import { redactSensitiveUrl } from "@/lib/desktopHosts";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import { status } from "../../sources/desktop-data";
import { select } from "../../state/bind";
import { forgetConnection } from "../../testbuild/TestBuild";
import { OnboardingHost } from "./onboarding-host";
import type { OnboardingConnection } from "./onboarding-host";

export type OnboardingProps = {
  onConnected: () => void;
  testID?: string;
};

const connection = (): OnboardingConnection => ({
  status,
  discoverLocal: () => Data.discoverLocal(),
  connect: (server, project, token) => Data.connect(server, project, token),
  pinnedBinary: select(useEnterprisePolicyStore, (state) => state.opencodeBinary),
  reloadConfig: async () => {
    await runtimeFetch("/api/config/reload", { method: "POST" });
  },
  retry: () => Application.restart(),
  useLocal: () => void forgetConnection(),
  redact: redactSensitiveUrl,
});

export function Onboarding(props: OnboardingProps) {
  const wired = connection();
  return <OnboardingHost onConnected={props.onConnected} connection={wired} testID={props.testID ?? "onboarding"} />;
}
