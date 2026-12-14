import { Picker } from "nsh";

const THEME_PACKAGE_MAX_BYTES = 48 * 1024 * 1024;
const THEME_TEXT_MAX_BYTES = 512 * 1024;

export type PickedThemeFile = {
  name: string;
  size: number;
  text?: string;
  bytes?: Uint8Array;
};

export async function pickThemeFile(): Promise<PickedThemeFile | null> {
  const [picked] = await Picker.pickFiles({
    multiple: false,
    filters: [{ name: "Themes", extensions: ["json", "jsonc", "octheme"] }],
    maxSize: THEME_PACKAGE_MAX_BYTES,
  });
  if (!picked) return null;
  const { name, size, file } = picked;
  if (name.toLowerCase().endsWith(".octheme")) {
    if (!file) return { name, size };
    return { name, size, bytes: new Uint8Array(await file.arrayBuffer()) };
  }
  if (!file || size > THEME_TEXT_MAX_BYTES) return { name, size, text: "" };
  return { name, size, text: await file.text() };
}
