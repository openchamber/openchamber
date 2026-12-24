import { context } from "nsh";
import type { ViewRef } from "nsh";

export const DialogCollisionBoundary = context<(() => ViewRef | null) | null>(null);
