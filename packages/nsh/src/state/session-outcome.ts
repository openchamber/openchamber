import type { SessionOutcome } from "@/lib/opencode/model";

export const sessionOutcomeOf = (value: string | null | undefined): SessionOutcome | undefined => (
  value === "succeeded" || value === "failed" || value === "interrupted" ? value : undefined
);
