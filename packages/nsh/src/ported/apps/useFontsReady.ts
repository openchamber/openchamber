import { useEffect, useState } from "react";

type FontReadiness = {
  uiFontReady?: Promise<void>;
  fontsReady?: Promise<void>;
  appBootReady?: Promise<void>;
};

export function useFontsReady(timeoutMs = 2500, readiness?: FontReadiness): boolean {
  const [ready, setReady] = useState(false);
  const uiFont = readiness?.uiFontReady;
  const fonts = readiness?.fontsReady;
  const boot = readiness?.appBootReady;

  useEffect(() => {
    let disposed = false;
    let settled = false;
    let frame: number | undefined;
    const settle = () => {
      if (disposed || settled) return;
      settled = true;
      clearTimeout(timeout);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          frame = undefined;
          if (!disposed) setReady(true);
        });
      });
    };
    const timeout = setTimeout(settle, timeoutMs);
    void Promise.allSettled([uiFont, fonts, boot]).then(settle);

    return () => {
      disposed = true;
      clearTimeout(timeout);
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [uiFont, fonts, boot, timeoutMs]);

  return ready;
}
