import type { TrackerProviderContainer, TrackerProviderItem, TrackerProviderItemSummary, TrackerProviderStateCategory } from './tracker-provider-items.ts';

export type TrackerProviderWorkflowState = { id: string; name: string; category: TrackerProviderStateCategory | null; position: number };
export type TrackerProviderLiveSummary = { identifier: string; title: string; state: { name: string; category: TrackerProviderStateCategory } };

export type TrackerProviderAccountData = { account: { id: string; login: string | null; name?: string; avatarUrl?: string } };
export type TrackerProviderStatusData = { account: TrackerProviderAccountData['account'] | null; instance?: string };
export type TrackerProviderProbeData = { supported: boolean; message?: string };
export type TrackerProviderListData = { items: TrackerProviderItemSummary[]; cursor: string | null; hasMore: boolean };
export type TrackerProviderItemData = { item: TrackerProviderItem | null };
export type TrackerProviderStatesData = { states: TrackerProviderWorkflowState[] };
export type TrackerProviderLiveSummariesData = { items: TrackerProviderLiveSummary[] };
export type TrackerProviderContainersData = { containers: TrackerProviderContainer[] };
export type TrackerProviderSavedFilter = { id: string; name: string };
export type TrackerProviderSavedFiltersData = { filters: TrackerProviderSavedFilter[] };
export type TrackerProviderCommentData = { comment: { id: string } | null };

export type TrackerProviderDataByMethod = {
  'auth.probe': TrackerProviderProbeData;
  'auth.verify': TrackerProviderAccountData;
  'auth.status': TrackerProviderStatusData;
  'items.list': TrackerProviderListData;
  'items.get': TrackerProviderItemData;
  'items.updateState': TrackerProviderItemData;
  'items.liveSummaries': TrackerProviderLiveSummariesData;
  'states.list': TrackerProviderStatesData;
  'containers.list': TrackerProviderContainersData;
  'filters.list': TrackerProviderSavedFiltersData;
  'comments.create': TrackerProviderCommentData;
};
