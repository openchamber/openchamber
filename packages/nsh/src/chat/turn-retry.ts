import type { MessageShell } from "openchamber-native";
import { z } from "zod";

const retrySchema = z.object({
  attempt: z.number(),
  at: z.number(),
  error: z.object({
    type: z.string(),
    message: z.string(),
    response: z.object({ body: z.string() }).nullish().transform((response) => response ?? undefined),
  }),
});

export function turnRetry(message: Pick<MessageShell, "retry"> | null | undefined): z.infer<typeof retrySchema> | null {
  if (!message?.retry) return null;
  try {
    return retrySchema.safeParse(JSON.parse(message.retry)).data ?? null;
  } catch {
    return null;
  }
}
