import { useLayoutEffect, useRef } from "react";

import { LevitatingLogo } from "@/components/ui/LevitatingLogo";

import { levitatingLogoFixture as f } from "../../../src/ui/levitating-logo/levitating-logo.states";

let frozen = false;
const freezeFrames = (atMs: number) => {
  if (frozen) return;
  frozen = true;
  let fired = false;
  window.requestAnimationFrame = (callback) => {
    if (!fired) {
      fired = true;
      const now = performance.now();
      setTimeout(() => callback(now + atMs), 0);
    }
    return 1;
  };
};

export function LevitatingLogoFixture() {
  freezeFrames(f.frozenAtMs);
  const anchor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    anchor.current?.querySelector("canvas")?.setAttribute("data-testid", f.id);
  }, []);
  const color = getComputedStyle(document.documentElement).getPropertyValue("--surface-foreground").trim();
  return (
    <div style={{ padding: 80 }}>
      <div ref={anchor} style={{ position: "relative", width: f.size, height: f.size }}>
        <LevitatingLogo size={f.size} color={color} onDone={() => {}} />
      </div>
    </div>
  );
}
