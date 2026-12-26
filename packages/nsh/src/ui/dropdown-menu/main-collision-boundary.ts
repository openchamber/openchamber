import { context } from "nsh";
import type { ViewRef } from "nsh";

export const MainCollisionBoundary = context<(() => ViewRef | null) | null>(null);
