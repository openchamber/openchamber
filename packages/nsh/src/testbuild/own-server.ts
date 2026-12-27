import { platform, signal, Storage } from "nsh";
import { Application } from "nsh/desktop";
import { Data } from "openchamber-native";

import { localServerSupported, startLocalServer } from "../desktop";

const OWN_SERVER_KEY = "openchamber.nsh.testbuild.ownServer";
const REAL_OPENCODE_KEY = "openchamber.nsh.testbuild.realOpencodeData";

export const ownServer = signal(false);
export const realOpencodeData = signal(false);

export const runsOnOwnServer = (): boolean => platform.os === "macos" || (platform.os === "windows" && localServerSupported());

export async function connectOwnServer(): Promise<boolean> {
  if (runsOnOwnServer()) {
    // Test builds never opt into a different app's server or OpenCode home.
    const started = startLocalServer({ realOpencodeData: false });
    if (!started) return false;
    const { url } = await started;
    Data.connectSidecar(url);
    ownServer.set(true);
    return true;
  }
  if ((await Storage.getItem(OWN_SERVER_KEY)) !== "on") return false;
  const real = (await Storage.getItem(REAL_OPENCODE_KEY)) === "on";
  realOpencodeData.set(real);
  const started = Data.hasConfiguredServer() ? null : startLocalServer({ realOpencodeData: real });
  if (!started) {
    console.warn("[test build] the app's own server is not available in this build; connecting as usual");
    return false;
  }
  try {
    const { url } = await started;
    Data.connectSidecar(url);
    ownServer.set(true);
    return true;
  } catch (error) {
    console.warn(`[test build] the app's own server did not start, connecting as usual: ${String(error)}`);
    await Storage.removeItem(OWN_SERVER_KEY);
    ownServer.set(false);
    return false;
  }
}

export async function setRealOpencodeData(on: boolean): Promise<void> {
  if (on) await Storage.setItem(REAL_OPENCODE_KEY, "on");
  else await Storage.removeItem(REAL_OPENCODE_KEY);
  Application.restart();
}

export async function setOwnServer(on: boolean): Promise<void> {
  if (on) await Storage.setItem(OWN_SERVER_KEY, "on");
  else await Storage.removeItem(OWN_SERVER_KEY);
  Application.restart();
}
