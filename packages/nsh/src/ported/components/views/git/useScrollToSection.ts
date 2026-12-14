import type { ViewRef } from "nsh";
import { useCallback, useLayoutEffect, useRef } from "react";

type SectionRef = Pick<ViewRef, "reveal">;
type Hold = { key: string; node: SectionRef; moved: () => void; stop: () => void };

const SETTLE_QUIET_MS = 10_000;
const SETTLE_MAX_MS = 20_000;

export function useScrollToSection() {
  const sections = useRef(new Map<string, SectionRef>());
  const pending = useRef<string | null>(null);
  const held = useRef<Hold | null>(null);

  const holdAt = useCallback((key: string, node: SectionRef) => {
    held.current?.stop();
    let frame: number | undefined;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (quiet !== undefined) clearTimeout(quiet);
      if (deadline !== undefined) clearTimeout(deadline);
      if (held.current?.stop === stop) held.current = null;
    };
    const align = () => {
      frame = undefined;
      if (held.current?.stop !== stop) return;
      if (sections.current.get(key) !== node) { stop(); return; }
      node.reveal({ vertical: "start", horizontal: "nearest", animated: false });
      if (quiet !== undefined) clearTimeout(quiet);
      quiet = setTimeout(stop, SETTLE_QUIET_MS);
    };
    const moved = () => {
      if (frame === undefined) frame = requestAnimationFrame(align);
    };
    held.current = { key, node, moved, stop };
    deadline = setTimeout(stop, SETTLE_MAX_MS);
    align();
  }, []);

  const scrollTo = useCallback((key: string) => {
    held.current?.stop();
    const node = sections.current.get(key);
    pending.current = node ? null : key;
    if (node) holdAt(key, node);
  }, [holdAt]);

  const registerSectionRef = useCallback((key: string, node: SectionRef | null) => {
    if (!node) {
      sections.current.delete(key);
      if (held.current?.key === key) held.current.stop();
      return;
    }
    sections.current.set(key, node);
    if (pending.current === key || held.current?.key === key && held.current.node !== node) {
      pending.current = null;
      holdAt(key, node);
    }
  }, [holdAt]);

  const onLayoutChange = useCallback(() => held.current?.moved(), []);
  const onReaderInput = useCallback(() => held.current?.stop(), []);
  const cancel = useCallback(() => {
    held.current?.stop();
    pending.current = null;
  }, []);
  useLayoutEffect(() => cancel, [cancel]);

  return { registerSectionRef, scrollTo, cancel, onLayoutChange, onReaderInput };
}
