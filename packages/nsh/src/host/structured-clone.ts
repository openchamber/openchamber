import { clone, revive } from "./indexeddb/clone";
import type { Cloneable } from "./indexeddb/clone";

// SAFETY: clone throws a DataCloneError for what cannot be cloned, and revive gives back a value of the same shape.
const structuredCloneOnHost = <T>(value: T): T => revive(clone(value as Cloneable)) as T;

if (!("structuredClone" in globalThis)) Object.defineProperty(globalThis, "structuredClone", { value: structuredCloneOnHost, writable: true, configurable: true });
