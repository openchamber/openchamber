import * as React from "react";
import { cn } from "@/lib/utils";

type SpanProps = React.ComponentProps<"span">;

function StaticText({ children, className, ...props }: SpanProps) {
  return (
    <span {...props} className={className}>
      {children}
    </span>
  );
}

function GeneratedText({ children, className, ...props }: SpanProps) {
  if (children === null || children === undefined || children === "") return null;

  return (
    <span {...props} className={cn("oc-text-generate inline-block align-baseline", className)}>
      {children}
    </span>
  );
}

export type TextProps = { variant?: "static" | "generate-effect" } & SpanProps;

export function Text({ variant = "static", ...props }: TextProps) {
  return variant === "generate-effect" ? <GeneratedText {...props} /> : <StaticText {...props} />;
}
