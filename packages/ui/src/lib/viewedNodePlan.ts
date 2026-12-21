import { create } from 'zustand';

export type ViewedNodePlan = { sessionId: string; directory: string; title: string; raw: string | null };
export const useViewedNodePlan = create<{ plan: ViewedNodePlan | null }>(() => ({ plan: null }));
