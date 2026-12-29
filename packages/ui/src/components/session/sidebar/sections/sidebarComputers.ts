import type { SidebarWorkFacts } from '@/lib/sidebarSections';
import type { MachineSidebar } from '../list/machineProjects';
import type { SessionSidebarBlock } from '../sessionSidebarBlocks';
import type { SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import type { SessionGroup } from '../types';
import type { SidebarWorkRef } from '../works/sidebarWorks';
import { resolveSidebarSectionMembership, resolveVisibleSidebarSections, type VisibleSidebarSection } from './sectionMembership';

type SidebarComputer = {
  nodeId: string;
  name: string;
  projectIds: ReadonlySet<string>;
  sections: readonly VisibleSidebarSection[];
};

type SidebarSectionMembership = ReturnType<typeof resolveSidebarSectionMembership>;

const idOn = (computer: Pick<SidebarComputer, 'nodeId'>, id: string): string => `${computer.nodeId}/${id}`;

export const resolveSidebarComputer = (machine: MachineSidebar, options: {
  work: boolean;
  keepWorkInPlace: boolean;
  keepPinnedInPlace: boolean;
}): SidebarComputer => ({
  nodeId: machine.nodeId,
  name: machine.name,
  projectIds: machine.projectIds,
  sections: resolveVisibleSidebarSections({
    sections: machine.sections,
    hiddenSections: machine.hiddenSections,
    draft: null,
    draftIsNew: false,
    show: { chats: true, pinned: !machine.hiddenSections.includes('pinned'), work: options.work && !machine.hiddenSections.includes('work') },
    keepWorkInPlace: options.keepWorkInPlace,
    keepPinnedInPlace: options.keepPinnedInPlace,
    customSections: true,
    pages: false,
  }).flatMap((section) => {
    if (section.kind === 'workstreams') return [];
    return [section.kind === 'custom' ? { ...section, section: { ...section.section, id: idOn(machine, section.section.id) } } : section];
  }),
});

export const resolveComputersMembership = ({ sections, computers, projectIds, candidates, isPinned, isEligible, computerOf, factsOf, now }: {
  sections: readonly VisibleSidebarSection[];
  computers: readonly SidebarComputer[];
  projectIds: ReadonlySet<string>;
  candidates: Record<'pinned' | 'work' | 'all', readonly SidebarWorkRef[]>;
  isPinned: (ref: SidebarWorkRef) => boolean;
  computerOf: (ref: SidebarWorkRef) => string | null;
  isEligible?: (ref: SidebarWorkRef, pins: readonly string[]) => boolean;
  factsOf: (ref: SidebarWorkRef) => SidebarWorkFacts;
  now: number;
}): SidebarSectionMembership => {
  const resolve = (shown: readonly VisibleSidebarSection[], ids: ReadonlySet<string>, isOwn: (ref: SidebarWorkRef) => boolean) => resolveSidebarSectionMembership({
    sections: shown,
    pinned: candidates.pinned.filter(isOwn),
    work: candidates.work.filter(isOwn),
    all: candidates.all.filter(isOwn),
    isEligible,
    isPinned,
    projectIds: ids,
    factsOf,
    now,
  });
  if (computers.length === 0) return resolve(sections, projectIds, () => true);
  const separate = new Set(computers.map((computer) => computer.nodeId));
  const machineProjectIds = new Set(computers.flatMap((computer) => [...computer.projectIds]));
  const hub = resolve(
    sections,
    new Set([...projectIds].filter((id) => !machineProjectIds.has(id))),
    (ref) => !separate.has(computerOf(ref) ?? ''),
  );
  const custom = new Map(hub.custom);
  const projectGroups = new Map(hub.projectGroups);
  const claimedKeys = new Set(hub.claimedKeys);
  for (const computer of computers) {
    const own = resolve(computer.sections, computer.projectIds, (ref) => computerOf(ref) === computer.nodeId);
    own.custom.forEach((refs, id) => custom.set(id, refs));
    own.projectGroups.forEach((ids, id) => projectGroups.set(id, ids));
    own.claimedKeys.forEach((key) => claimedKeys.add(key));
    custom.set(idOn(computer, 'pinned'), own.pinned);
    custom.set(idOn(computer, 'work'), own.work);
    projectGroups.set(idOn(computer, 'projects'), [...computer.projectIds].filter((id) => !own.claimedProjectIds.has(id)));
  }
  return { ...hub, custom, projectGroups, claimedKeys, claimedProjectIds: new Set([...hub.claimedProjectIds, ...machineProjectIds]) };
};

const listsAnything = (block: SessionSidebarBlock): boolean => {
  switch (block.kind) {
    case 'chats': return true;
    case 'pinned': return (block.machine?.entries.length ?? 0) > 0;
    case 'custom': return block.entries.length > 0;
    default: return false;
  }
};

const NO_ENTRIES: readonly SessionSidebarWorkEntry[] = [];

export const buildSidebarBlocks = ({ sections, computers, membership, chatGroups, entriesById, workstreams, pages, focusPending, names }: {
  sections: readonly VisibleSidebarSection[];
  computers: readonly SidebarComputer[];
  membership: SidebarSectionMembership;
  chatGroups: ReadonlyMap<string, SessionGroup>;
  entriesById: ReadonlyMap<string, readonly SessionSidebarWorkEntry[]>;
  workstreams?: readonly { id: string; name: string; archivedAt?: number; entries: readonly SessionSidebarWorkEntry[] }[];
  pages: readonly { id: string; open: boolean }[];
  focusPending: 'loading' | 'failed' | undefined;
  names: Record<'hub' | 'machine' | 'chats' | 'pinned' | 'work' | 'projects', string>;
}): readonly SessionSidebarBlock[] => {
  const customBlock = ({ section, preview, focus }: Extract<VisibleSidebarSection, { kind: 'custom' }>): SessionSidebarBlock => (
    section.grouping === 'project'
      ? { kind: 'project-group', id: section.id, name: section.name, projectIds: membership.projectGroups.get(section.id) ?? [], hideWhenEmpty: section.hideWhenEmpty, preview }
      : { kind: 'custom', id: section.id, name: section.name, entries: entriesById.get(section.id) ?? NO_ENTRIES, hideWhenEmpty: section.hideWhenEmpty, preview, pending: focus ? focusPending : undefined }
  );
  const activeWorkstreams = (workstreams ?? []).filter((workstream) => workstream.archivedAt === undefined);
  const archivedWorkstreams = (workstreams ?? []).filter((workstream) => workstream.archivedAt !== undefined);
  const workstreamsShown = sections.some((section) => section.kind === 'workstreams');
  const archivedWorkstreamBlock: SessionSidebarBlock[] = workstreamsShown && archivedWorkstreams.length > 0
    ? [{ kind: 'workstreams-archived', workstreams: archivedWorkstreams }]
    : [];
  const hubBlocks = sections.map((section): SessionSidebarBlock => {
    switch (section.kind) {
      case 'pages': return { kind: 'pages', pages };
      case 'projects': return { kind: 'projects', excludedProjectIds: membership.claimedProjectIds };
      case 'workstreams': return { kind: 'workstreams', workstreams: activeWorkstreams };
      case 'custom': return customBlock(section);
      default: return { kind: section.kind };
    }
  });
  if (computers.length === 0) return [...hubBlocks, ...archivedWorkstreamBlock];
  const computerBlocks = computers.flatMap((computer): SessionSidebarBlock[] => {
    const blocks = computer.sections.flatMap((section): SessionSidebarBlock[] => {
      switch (section.kind) {
        case 'custom': return [customBlock(section)];
        case 'chats': {
          const group = chatGroups.get(computer.nodeId);
          return group ? [{ kind: 'chats', machine: { id: idOn(computer, 'chats'), nodeId: computer.nodeId, name: names.chats, group } }] : [];
        }
        case 'pinned':
        case 'work': {
          const id = idOn(computer, section.kind);
          const entries = entriesById.get(id) ?? NO_ENTRIES;
          return [section.kind === 'pinned'
            ? { kind: 'pinned', machine: { id, nodeId: computer.nodeId, name: names.pinned, entries } }
            : { kind: 'custom', id, name: names.work, entries, hideWhenEmpty: true, preview: false }];
        }
        case 'projects': {
          const id = idOn(computer, 'projects');
          return [{ kind: 'project-group', id, name: names.projects, projectIds: membership.projectGroups.get(id) ?? [], hideWhenEmpty: true, preview: false }];
        }
        default: return [];
      }
    });
    return computer.projectIds.size > 0 || blocks.some(listsAnything)
      ? [{ kind: 'computer', nodeId: computer.nodeId, name: computer.name || names.machine }, ...blocks]
      : [];
  });
  if (computerBlocks.length === 0) return [...hubBlocks, ...archivedWorkstreamBlock];
  const pagesLead = sections[0]?.kind === 'pages' ? 1 : 0;
  return [
    ...hubBlocks.slice(0, pagesLead),
    { kind: 'computer', nodeId: null, name: names.hub },
    ...hubBlocks.slice(pagesLead),
    ...computerBlocks,
    ...archivedWorkstreamBlock,
  ];
};
