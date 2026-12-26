import { context } from "nsh";

import type { EngineNode, PageElement } from "./dom";

export const PageHost = context<EngineNode | null>(null);
export const pageRoots = new WeakMap<EngineNode, PageElement>();

export const InFrame = context(false);
