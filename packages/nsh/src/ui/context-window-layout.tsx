import type { ContextZone } from "@/lib/workspace/zones";

import { ContextPanel } from "./context-panel";
import { ContextSurfacePanes } from "./context-surface-panes";
import { ContextWindowFrame, type ContextWindowFrameProps } from "./context-window-frame";

type PanelInputs = Omit<Parameters<typeof ContextPanel>[0], "zone" | "variant">;

export type ContextWindowLayoutProps = Omit<ContextWindowFrameProps, "bottomOnly" | "panes" | "renderPanel"> & {
  panels?: Partial<Record<ContextZone, PanelInputs>>;
  renderPanel?: ContextWindowFrameProps["renderPanel"];
  panes?: Parameters<typeof ContextSurfacePanes>[0];
};

export function ContextWindowLayout(props: ContextWindowLayoutProps) {
  return (
    <ContextWindowFrame
      {...props}
      bottomOnly={!props.renderPanel}
      renderPanel={(zone, variant) => props.renderPanel
        ? props.renderPanel(zone, variant)
        : <ContextPanel {...props.panels?.[zone]} zone={zone} variant={variant} />}
      panes={!props.renderPanel || props.panes ? <ContextSurfacePanes {...(props.panes ?? {})} /> : null}
    />
  );
}
