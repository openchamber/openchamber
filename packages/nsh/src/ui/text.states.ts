import type { TextVariant } from "./text";

export const textStates: { id: string; variant: TextVariant; text: string }[] = [
  { id: "text-static", variant: "static", text: "src/components/ui/text.tsx" },
  { id: "text-generate", variant: "generate-effect", text: "Reading packages/ui" },
  { id: "text-shake", variant: "shake", text: "Shake" },
  { id: "text-decoration", variant: "hover-decoration", text: "Underlined on hover" },
];
