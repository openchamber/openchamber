import type { SecureStore } from "openchamber-native";
import { z } from "zod";

const nativeFields = z.object({ code: z.string(), status: z.number().optional() });
type NativeFields = z.infer<typeof nativeFields>;

/** What a stand-in of a native module throws in a test. Only an error's message reaches the app. */
export const nativeError = (code: string, fields: Omit<NativeFields, "code"> = {}): Error =>
  new Error(JSON.stringify({ code, ...fields } satisfies NativeFields));

const parsed = (message: string): NativeFields | undefined => {
  try {
    return nativeFields.safeParse(JSON.parse(message)).data;
  } catch {
    return undefined;
  }
};

const rejecting = <Args extends unknown[], Result>(member: (...args: Args) => Result) => async (...args: Args) => {
  try {
    return await member(...args);
  } catch (error) {
    const fields = error instanceof Error ? parsed(error.message) : undefined;
    throw fields ? Object.assign(new Error(`stub ${fields.code}`), fields) : error;
  }
};

/** Makes the store's stand-ins reject as the native module does: an Error with its code and status. */
export function restoreNativeErrors(store: typeof SecureStore): void {
  const replace = { configurable: true, enumerable: true, writable: true };
  Object.defineProperties(store, {
    get: { ...replace, value: rejecting(store.get) },
    set: { ...replace, value: rejecting(store.set) },
    remove: { ...replace, value: rejecting(store.remove) },
    keys: { ...replace, value: rejecting(store.keys) },
  });
}
