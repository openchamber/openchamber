import { signal } from "nsh";

import type { ProjectActionsRunner } from "@/components/layout/useProjectActionsRunner";

export const shellProjectActions = signal<ProjectActionsRunner | null>(null);
