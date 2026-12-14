import * as React from "react";

import { ProviderIcon } from "@/components/sourceControl/ProviderIcon";
import {
  acmeDescriptor,
  githubLikeDescriptor,
  gitlabLikeDescriptor,
} from "@/lib/source-control/providers/descriptor.fixture";
import {
  unknownProviderDescriptor,
  type SourceControlProviderDescriptor,
} from "@/lib/source-control/providers/descriptor";

import { providerIconStates } from "../../../src/ui/provider-icon.states";
import type {
  ProviderIconState,
  ProviderIconTint,
  ProviderIconVariant,
} from "../../../src/ui/provider-icon.states";

const TINT_CLASS: Record<ProviderIconTint, string> = {
  foreground: "text-foreground",
  muted: "text-muted-foreground",
};

const descriptorFor = (state: ProviderIconState): SourceControlProviderDescriptor => {
  const base = state.provider === "github"
    ? githubLikeDescriptor()
    : state.provider === "gitlab"
      ? gitlabLikeDescriptor()
      : state.provider === "sourcehut"
        ? unknownProviderDescriptor("sourcehut")
        : acmeDescriptor();
  return { ...base, icon: state.icon };
};

const markOf = (svg: Element): string => {
  const sprite = svg.querySelector("use")?.getAttribute("href");
  if (sprite) return sprite;
  const path = svg.querySelector("path")?.getAttribute("d");
  return path ? `path:${path}` : "none";
};

const CONTROL_STYLE: React.CSSProperties = {
  padding: "2px 6px",
  border: "1px solid var(--border)",
  borderRadius: 4,
  background: "transparent",
  cursor: "pointer",
};

function ProviderIconRow({ state }: { state: ProviderIconState }) {
  const [variant, setVariant] = React.useState<ProviderIconVariant>(state.variant);
  const [tint, setTint] = React.useState<ProviderIconTint>(state.tint);
  const [mark, setMark] = React.useState("");
  const icon = React.useRef<HTMLSpanElement>(null);
  const descriptor = React.useMemo(() => descriptorFor(state), [state]);

  React.useLayoutEffect(() => {
    const svg = icon.current?.firstElementChild;
    if (!svg) {
      setMark("none");
      return;
    }
    svg.setAttribute("data-testid", `${state.id}-icon`);
    setMark(markOf(svg));
  }, [state.id, variant, tint]);

  return (
    <div
      data-testid={`${state.id}-row`}
      data-mark={mark}
      style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}
    >
      <span ref={icon} style={{ display: "contents" }}>
        <ProviderIcon
          descriptor={descriptor}
          variant={variant}
          className={`${state.size} ${TINT_CLASS[tint]}`}
        />
      </span>
      <span
        data-testid={`${state.id}-label`}
        className="typography-ui-label text-foreground"
        style={{ width: 220 }}
      >
        {state.label}
      </span>
      <span
        data-testid={`${state.id}-mark`}
        className="typography-meta text-muted-foreground"
        style={{ width: 260, overflowWrap: "anywhere" }}
      >
        {mark}
      </span>
      <button
        type="button"
        data-testid={`${state.id}-variant-toggle`}
        aria-label={`${state.label} fill variant`}
        aria-pressed={variant === "fill"}
        onClick={() => setVariant((current) => (current === "line" ? "fill" : "line"))}
        className="typography-meta text-muted-foreground"
        style={CONTROL_STYLE}
      >
        Fill
      </button>
      {state.tintToggle ? (
        <button
          type="button"
          data-testid={`${state.id}-tint-toggle`}
          aria-label={`${state.label} tint`}
          aria-pressed={tint === "muted"}
          onClick={() => setTint((current) => (current === "muted" ? "foreground" : "muted"))}
          className="typography-meta text-muted-foreground"
          style={CONTROL_STYLE}
        >
          Muted
        </button>
      ) : null}
    </div>
  );
}

export function ProviderIconFixture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
      {providerIconStates.map((state) => (
        <ProviderIconRow key={state.id} state={state} />
      ))}
    </div>
  );
}
