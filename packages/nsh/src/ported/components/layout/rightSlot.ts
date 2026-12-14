import { signal } from "nsh";
import type { Accessor, JSX } from "nsh";
import { create } from "zustand";

type WorkStatusContent = () => JSX.Element;

export type WorkStatusHost = {
  content: Accessor<WorkStatusContent | null>;
  mount: (render: WorkStatusContent) => () => void;
};

/** The height the docked card's host measures, its cap read in points because a percentage
 *  max-height does not resolve against the zone's absolute row. */
export const workStatusHostHeight = signal<number | null>(null);

type RightSlotState = {
  workStatusHost: WorkStatusHost | null;
  workStatusReserved: boolean;
  workStatusBesidePanel: boolean;
  chatCovered: boolean;
};

export const useRightSlotStore = create<RightSlotState>(() => ({
  workStatusHost: null,
  workStatusReserved: false,
  workStatusBesidePanel: false,
  chatCovered: false,
}));
let hostRevision = 0;

export function createWorkStatusHost(): WorkStatusHost {
  const content = signal<WorkStatusContent | null>(null);
  let revision = 0;
  return {
    content,
    mount(render) {
      const ticket = ++revision;
      content.set(render);
      return () => {
        if (revision === ticket) content.set(null);
      };
    },
  };
}

function publishHost(host: WorkStatusHost | null): number {
  const ticket = ++hostRevision;
  if (useRightSlotStore.getState().workStatusHost !== host) useRightSlotStore.setState({ workStatusHost: host });
  return ticket;
}

export function setWorkStatusHost(host: WorkStatusHost | null): void {
  if (useRightSlotStore.getState().workStatusHost !== host) publishHost(host);
}

export function registerWorkStatusHost(host: WorkStatusHost): () => void {
  const ticket = publishHost(host);
  return () => {
    if (ticket === hostRevision && useRightSlotStore.getState().workStatusHost === host) setWorkStatusHost(null);
  };
}

export function setChatCovered(covered: boolean): void {
  if (useRightSlotStore.getState().chatCovered !== covered) useRightSlotStore.setState({ chatCovered: covered });
}

export function setWorkStatusColumn(reserved: boolean, besidePanel: boolean): void {
  const state = useRightSlotStore.getState();
  if (state.workStatusReserved !== reserved || state.workStatusBesidePanel !== besidePanel) {
    useRightSlotStore.setState({ workStatusReserved: reserved, workStatusBesidePanel: besidePanel });
  }
}
