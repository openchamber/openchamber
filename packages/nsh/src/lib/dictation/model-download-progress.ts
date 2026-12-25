import { useEffect, useState } from "react";
import { z } from "zod";

import { runtimeFetch } from "@/lib/runtime-fetch";
import { useConfigStore } from "@/stores/useConfigStore";

const POLL_MS = 2000;
const statusSchema = z.object({
  activeModel: z.string().nullish(),
  models: z.array(z.object({ id: z.string(), installed: z.boolean().nullish(), downloadProgress: z.number().nullish() })).nullish(),
});

type ModelDownload = { percent: number | null; arrived: boolean };

const UNKNOWN: ModelDownload = { percent: null, arrived: false };

export function useModelDownload(active: boolean): ModelDownload {
  const localModel = useConfigStore((state) => state.sttLocalModel);
  const [download, setDownload] = useState(UNKNOWN);

  useEffect(() => {
    if (!active) {
      setDownload(UNKNOWN);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      const response = await runtimeFetch("/api/dictation/status", { query: { provider: "local", localModel } });
      if (!response.ok) return;
      const { activeModel, models } = statusSchema.parse(await response.json());
      const model = models?.find(({ id }) => id === (activeModel ?? localModel));
      if (!cancelled) setDownload({ percent: model?.downloadProgress ?? null, arrived: Boolean(model?.installed) });
    };
    const refresh = () => void poll().catch(() => undefined);
    refresh();
    const interval = setInterval(refresh, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [active, localModel]);

  return active ? download : UNKNOWN;
}
