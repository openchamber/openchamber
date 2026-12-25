import { platform } from "nsh";

import { saveBytes } from "../desktop/save-download";
import { downloadBrowserFile } from "./download";

export const canSaveImages = platform.os !== "ios" && platform.os !== "android";

export async function saveImageFile(filename: string, blob: Blob): Promise<void> {
  if (platform.os === "web") downloadBrowserFile(filename, blob);
  else await saveBytes(filename, new Uint8Array(await blob.arrayBuffer()));
}
