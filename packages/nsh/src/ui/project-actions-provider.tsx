import type { JSX } from "nsh";
import type { ProjectActionsRunnerOptions } from "@/components/layout/useProjectActionsRunner";
import type { ProjectActionsContext } from "@/hooks/useProjectActionsContext";
import type { DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";

export type ProjectActionsScopeProps = ProjectActionsRunnerOptions & { children: JSX.Element };

export type ProjectActionsProviderProps = {
  children: JSX.Element;
  context?: ProjectActionsContext | null;
  draftSpace?: DraftSpaceTarget | null;
  scope?: (props: ProjectActionsScopeProps) => JSX.Element;
};

export function ProjectActionsProvider(props: ProjectActionsProviderProps) {
  return () => {
    const Scope = props.scope;
    return Scope ? (
      <Scope
        projectRef={props.draftSpace?.kind === "preparing" ? null : props.context?.projectRef ?? null}
        directory={props.draftSpace?.kind === "ready" ? props.draftSpace.directory : props.context?.directory ?? ""}
      >
        {props.children}
      </Scope>
    ) : props.children;
  };
}
