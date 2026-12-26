import type { PageElement } from "./dom";
import type { PageSeam } from "./seam";

const LONGEST_EXIT_MS = 2000;

export type Status = "starting" | "open" | "ending";

export type Presence = {
  mounted(): boolean;
  status(): Status;
  entered(): void;
  leaves(box: PageElement): void;
};

export function transitionsOf(box: PageElement): Promise<void> {
  const running = box.getAnimations().map((animation) => animation.finished.then(() => {}, () => {}));
  if (running.length === 0) return Promise.resolve();
  return Promise.race([Promise.all(running).then(() => {}), new Promise<void>((done) => setTimeout(done, LONGEST_EXIT_MS))]);
}

export function createPresence(seam: PageSeam, open: () => boolean, looks: { starting(): boolean; ending(): boolean }): Presence {
  const { reactive } = seam;
  const mounted = reactive.signal(false);
  const status = reactive.signal<Status>("open");
  let change = 0;
  let box: PageElement | null = null;
  const enter = () => {
    if (mounted()) {
      if (status() !== "ending") return;
      change++;
      status.set("open");
      return;
    }
    change++;
    status.set(looks.starting() ? "starting" : "open");
    mounted.set(true);
  };
  const leave = () => {
    if (!mounted() || status() === "ending") return;
    const mine = ++change;
    if (!looks.ending() || !box) {
      mounted.set(false);
      return;
    }
    status.set("ending");
    const leaving = box;
    queueMicrotask(() => {
      void transitionsOf(leaving).then(() => {
        if (mine === change) reactive.batch(() => mounted.set(false));
      });
    });
  };
  const wanted = reactive.computed(open);
  reactive.renderEffect(() => {
    const now = wanted();
    reactive.untracked(() => reactive.batch(now ? enter : leave));
  });
  reactive.cleanup(() => { change++; });
  return {
    mounted, status,
    entered: () => { if (reactive.untracked(status) === "starting") status.set("open"); },
    leaves: (element) => { box = element; },
  };
}
