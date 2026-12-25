import { signal } from "nsh";

import type { FormRequest } from "@/lib/opencode/model";

export const openForms = signal<{ sessionId: string; forms: readonly FormRequest[] } | null>(null);
