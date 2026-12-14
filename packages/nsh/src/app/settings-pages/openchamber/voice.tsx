import type { Accessor } from "nsh";



import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { voiceSettingsData } from "../voice-data";

export function voiceData(): Accessor<OpenChamberChildSettings> {
  const voice = voiceSettingsData();
  return () => ({ voice: voice() });
}
