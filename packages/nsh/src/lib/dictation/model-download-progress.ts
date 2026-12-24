import { useEffect, useState } from "react";
import { z } from "zod";

import { runtimeFetch } from "@/lib/runtime-fetch";
import { useConfigStore } from "@/stores/useConfigStore";

const POLL_MS = 2000;
const statusSchema = z.object({
  activeModel: z.string().nullish(),
  models: z.array(z.object({ id: z.string(), downloadProgress: z.number().nullish() })).nullish(),
});

export function useModelDownloadProgress(active: boolean): number | null {
  const localModel = useConfigStore((state) => state.sttLocalModel);
  const [percent, setPercent] = useState<number | null>(null);

  useEffect(() => {
    if (!active) {
      setPercent(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      const response = await runtimeFetch("/api/dictation/status", { query: { provider: "local", localModel } });
      if (!response.ok) return;
      const { activeModel, models } = statusSchema.parse(await response.json());
      const model = models?.find(({ id }) => id === (activeModel ?? localModel));
      if (!cancelled) setPercent(model?.downloadProgress ?? null);
    };
    const refresh = () => void poll().catch(() => undefined);
    refresh();
    const interval = setInterval(refresh, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [active, localModel]);

  return active ? percent : null;
}
