import { Clipboard } from "nsh";

export async function copyWithHost(output: string, write: typeof Clipboard.writeText): Promise<{ ok: boolean }> {
  try {
    return { ok: (await write(output)) !== "failed" };
  } catch {
    return { ok: false };
  }
}

export function copyToolOutput(output: string): Promise<{ ok: boolean }> {
  return copyWithHost(output, (value) => Clipboard.writeText(value));
}
