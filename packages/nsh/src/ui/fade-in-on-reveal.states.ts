type FadeInOnRevealState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  text: string | null;
  disabled?: boolean;
  outerDisabled?: boolean;
  props: {
    className?: string;
    skipAnimation?: boolean;
    forceAnimation?: boolean;
    ignoreContextDisabled?: boolean;
    respectReducedMotion?: boolean;
  };
};

const base = { width: 320, direction: "ltr", text: "A new message" } as const;
const padded = { className: "px-3 py-1" };
const forced = { ...padded, forceAnimation: true };

export const fadeInOnRevealStates: readonly FadeInOnRevealState[] = [
  { ...base, id: "fade-in-on-reveal-base", props: padded },
  { ...base, id: "fade-in-on-reveal-forced", props: forced },
  { ...base, id: "fade-in-on-reveal-skipped", props: { ...forced, skipAnimation: true, ignoreContextDisabled: true }, disabled: true },
  { ...base, id: "fade-in-on-reveal-disabled", props: forced, disabled: true },
  { ...base, id: "fade-in-on-reveal-override", props: { ...forced, ignoreContextDisabled: true }, disabled: true },
  { ...base, id: "fade-in-on-reveal-enabled-provider", props: forced, disabled: false, outerDisabled: true },
  { ...base, id: "fade-in-on-reveal-respect-motion", props: { forceAnimation: true, respectReducedMotion: true } },
  { ...base, id: "fade-in-on-reveal-empty", text: null, props: {} },
  { ...base, id: "fade-in-on-reveal-empty-forced", text: null, props: { ...forced, className: "py-3" } },
  { ...base, id: "fade-in-on-reveal-narrow", width: 160, props: forced },
  {
    ...base,
    id: "fade-in-on-reveal-long",
    width: 620,
    text: "The agent finished reviewing the project and sent a summary of the changes.",
    props: forced,
  },
  {
    ...base,
    id: "fade-in-on-reveal-rtl",
    direction: "rtl",
    text: "Un nouveau message",
    props: forced,
  },
];
