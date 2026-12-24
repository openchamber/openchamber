import type { Accessor } from "nsh";

import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { pickTunnelConfig, tunnelHost, tunnelRuntimePort } from "../tunnel-host";
import { tunnelQrImage } from "../tunnel-qr";

export function tunnelData(): Accessor<OpenChamberChildSettings> {
  const settings = { tunnel: { host: tunnelHost, get runtimePort() { return tunnelRuntimePort(); }, generateQr: tunnelQrImage, pickConfigPath: pickTunnelConfig } };
  return () => settings;
}
