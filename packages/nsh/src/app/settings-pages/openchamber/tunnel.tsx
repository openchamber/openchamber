import type { Accessor } from "nsh";



import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { tunnelHost, tunnelRuntimePort } from "../tunnel-host";

export function tunnelData(): Accessor<OpenChamberChildSettings> {
  return () => ({ tunnel: { host: tunnelHost, runtimePort: tunnelRuntimePort() } });
}
