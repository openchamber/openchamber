
import { listIntegrateCheckouts } from '@/lib/worktrees/integrateCheckouts';
import React from 'react';

import { isVSCodeRuntime } from '@/lib/desktop';
import { reloadGuestMarks, stopGuestMarksRetry } from '@/lib/guests/load-marks';
import { guestsNamedOn, guestsOn, subscribeGuests, watchMachineGuests } from '@/lib/guests/machine-store';
import { mayGuestShowMarks, type GuestMarkPlace } from '@/lib/guests/marks';
import { useGuestMarksStore } from '@/lib/guests/marks-store';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { isNodeUnreachable, useNodesStore } from '@/lib/locations/nodes-store';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

const knownPlaces = (): GuestMarkPlace[] => {
  const places: GuestMarkPlace[] = [];
  const projectByPath = new Map<string, string>();
  for (const project of useProjectsStore.getState().projects) {
    const path = normalizePath(project.path);
    if (!path || projectByPath.has(path)) continue;
    projectByPath.set(path, project.id);
    places.push({ path, projectId: project.id });
  }
  for (const [projectPath, worktrees] of useSessionUIStore.getState().availableWorktreesByProject) {
    const projectId = projectByPath.get(normalizePath(projectPath) ?? '');
    if (!projectId) continue;
    for (const worktree of worktrees) {
      const path = normalizePath(worktree.path);
      if (path && !projectByPath.has(path)) places.push({ path, projectId });
    }
  }
  for (const checkout of listIntegrateCheckouts()) {
    const projectId = checkout.projectPaths.flatMap((path) => projectByPath.get(path) ?? [])[0];
    if (projectId) places.push({ path: checkout.path, projectId });
  }
  for (const node of useNodesStore.getState().nodes.values()) {
    for (const project of node.projects) {
      const root = normalizePath(project.directory);
      if (root) places.push(...[root, ...project.worktrees].map((path) => ({ path, projectId: root })));
    }
  }
  return places;
};

export const useGuestMarksSync = (): void => {
  React.useEffect(() => {
    const showing = new Map<string | null, string>();
    const watches = new Map<string, () => void>();
    let listed: readonly unknown[] = [];

    const reload = (nodeId: string | null): void => {
      if (showing.has(nodeId) && (nodeId === null || watches.has(nodeId))) void reloadGuestMarks(nodeId);
    };
    const followGuests = (nodeId: string | null, guests: readonly InstalledGuest[], runtimeKey: string): void => {
      const ids = guests.filter(mayGuestShowMarks).map((guest) => guest.id);
      const next = ids.length > 0 ? JSON.stringify([runtimeKey, ids]) : undefined;
      if (next === showing.get(nodeId)) return;
      if (next === undefined) {
        showing.delete(nodeId);
        stopGuestMarksRetry(nodeId);
        return;
      }
      showing.set(nodeId, next);
      reload(nodeId);
    };
    const followCatalogs = (): void => {
      const { guests, runtimeKey } = useGuestsStore.getState();
      const nodes = [...useNodesStore.getState().nodes.values()];
      const next = [guests, runtimeKey, ...nodes.flatMap((node) => [node.id, node.name, isNodeUnreachable(node), guestsOn(node.id)])];
      if (next.length === listed.length && next.every((part, index) => part === listed[index])) return;
      listed = next;
      const started = showing.size === 0;
      const machines = nodes.map((node) => ({ nodeId: node.id, guests: isNodeUnreachable(node) ? [] : guestsNamedOn(node) }));
      useGuestMarksStore.getState().setGuests([...guests, ...machines.flatMap((machine) => machine.guests)]);
      followGuests(null, guests, runtimeKey);
      for (const machine of machines) followGuests(machine.nodeId, machine.guests, getRuntimeKey());
      for (const nodeId of [...showing.keys()]) {
        if (nodeId !== null && !nodes.some((node) => node.id === nodeId)) followGuests(nodeId, [], runtimeKey);
      }
      if (started) followPlaces();
    };
    const followPlaces = (): void => {
      if (showing.size > 0) useGuestMarksStore.getState().setPlaces(knownPlaces());
    };
    const followMachines = (): void => {
      if (isVSCodeRuntime()) return;
      const { nodes } = useNodesStore.getState();
      for (const [nodeId, stop] of [...watches]) {
        if (nodes.get(nodeId)?.reach === 'online') continue;
        stop();
        watches.delete(nodeId);
        stopGuestMarksRetry(nodeId);
      }
      for (const { id, reach } of nodes.values()) {
        if (reach !== 'online' || watches.has(id)) continue;
        watches.set(id, watchMachineGuests(id));
        reload(id);
      }
    };

    followMachines();
    followCatalogs();
    const stops = [
      subscribeGuests(followCatalogs),
      useNodesStore.subscribe((state, previous) => {
        if (state.nodes === previous.nodes) return;
        followMachines();
        followCatalogs();
        if ([...state.nodes].some(([id, node]) => previous.nodes.get(id)?.projects !== node.projects)) followPlaces();
      }),
      useProjectsStore.subscribe((state, previous) => {
        if (state.projects !== previous.projects) followPlaces();
      }),
      useSessionUIStore.subscribe((state, previous) => {
        if (state.availableWorktreesByProject !== previous.availableWorktreesByProject) followPlaces();
      }),
      subscribeOpenchamberEvents((event) => {
        if (event.type === 'guest-marks-changed') reload(null);
        else if (event.type === 'node-guest-marks-changed' || event.type === 'node-queue-stream') reload(event.nodeId);
        else if (event.type === 'event-stream-ready') for (const nodeId of [...showing.keys()]) reload(nodeId);
      }),
    ];
    return () => {
      for (const stop of [...stops, ...watches.values()]) stop();
      for (const nodeId of showing.keys()) stopGuestMarksRetry(nodeId);
    };
  }, []);
};
