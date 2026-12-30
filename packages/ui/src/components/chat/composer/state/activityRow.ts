import { createStore } from 'zustand';
import { toRetryTargetTimestamp } from '@/lib/retryCountdown';
import { afterDelay } from '@/lib/timing/afterDelay';
import { planActivityRow, type ActivityRowPlan, type ActivityRowSizes } from './activityRowPlan';

const SETTLE_MS = 1000;
const IDLE_PLAN: ActivityRowPlan = { model: true, words: true, kept: Infinity, pillWidth: 0 };

interface ActivityRowStatus {
    session: string | null;
    model: string | null;
    providerId: string | null;
    retrying: boolean;
}

export interface ActivityCard {
    id: string;
    open: boolean;
    toggle: () => void;
}

export interface ActivityRowView {
    status: ActivityRowStatus | null;
    measuredModel: string | null;
    namesModel: boolean;
    statusRoomPx: number;
    card: ActivityCard | null;
}

interface ActivityPill {
    node: HTMLElement;
    measure: () => NonNullable<ActivityRowSizes['pill']>;
    draw: (plan: ActivityRowPlan, roomPx: number) => { widthPx: number };
}

export const createActivityRow = () => {
    const view = createStore<ActivityRowView>(() => ({ status: null, measuredModel: null, namesModel: true, statusRoomPx: 0, card: null }));
    const retries = new Map<string | null, { attempt: number | undefined; next: number; deadline: number }>();
    let ruler: HTMLElement | null = null;
    let pill: ActivityPill | null = null;
    let returnShown = false;
    let modelCutAtPx = 0;
    let cancelSettling: (() => void) | undefined;

    const fit = () => {
        const width = (ruler ?? pill?.node)?.clientWidth;
        if (!width) return;
        const gap = ruler ? parseFloat(getComputedStyle(ruler).columnGap) || 0 : 0;
        const [phrase = 0, model = 0] = ruler ? Array.from(ruler.children, (child) => child.getBoundingClientRect().width) : [];
        const working = ruler !== null && view.getState().status !== null;
        const plan = working ? planActivityRow({ width, gap, status: { phrase, model }, pill: pill?.measure() ?? null }) : IDLE_PLAN;
        const roundReturnButtonWidth = pill?.node.clientHeight ?? 0;
        const left = working ? (plan.words ? model : 0) : (returnShown ? roundReturnButtonWidth : 0);
        const taken = pill ? pill.draw(plan, left ? width - gap - left : width).widthPx + gap : 0;
        const statusRoomPx = width - taken;
        ruler?.closest<HTMLElement>('[data-composer-riders]')?.style.setProperty('--oc-status-room', `${statusRoomPx}px`);
        view.setState({ namesModel: plan.model && statusRoomPx > modelCutAtPx, statusRoomPx });
    };

    const observer = globalThis.ResizeObserver && new ResizeObserver(fit);

    const show = (status: ActivityRowStatus | null) => {
        cancelSettling?.();
        cancelSettling = undefined;
        const before = view.getState();
        if (!status && !before.status) return;
        const sameSession = before.status?.session === status?.session;
        const measuredModel = status?.model ?? (sameSession ? before.measuredModel : null);
        if (!sameSession || measuredModel !== before.measuredModel) modelCutAtPx = 0;
        view.setState({ status, measuredModel });
        fit();
    };

    return {
        view,
        fit,
        setStatus: (session: string | null, next: Omit<ActivityRowStatus, 'session'> | null) => {
            if (!next?.retrying) retries.delete(session);
            if (next) show({ ...next, session });
            else if (view.getState().status?.session === session) cancelSettling ??= afterDelay(SETTLE_MS, () => show(null));
            else show(null);
        },
        clearStatus: () => show(null),
        retryDeadline: (session: string | null, attempt: number | undefined, next: number) => {
            const known = retries.get(session);
            if (known?.attempt === attempt && known?.next === next) return known.deadline;
            const deadline = toRetryTargetTimestamp(next);
            retries.set(session, { attempt, next, deadline });
            return deadline;
        },
        setReturnShown: (shown: boolean) => {
            if (returnShown === shown) return;
            returnShown = shown;
            if (!view.getState().status) fit();
        },
        dropModel: () => {
            modelCutAtPx = view.getState().statusRoomPx;
            view.setState({ namesModel: false });
        },
        attachRuler: (node: HTMLElement) => {
            ruler = node;
            const observed = [node, ...node.children];
            for (const element of observed) observer?.observe(element);
            return () => {
                for (const element of observed) observer?.unobserve(element);
                if (ruler === node) ruler = null;
            };
        },
        attachPill: (next: ActivityPill) => {
            pill = next;
            observer?.observe(next.node);
            return () => {
                observer?.unobserve(next.node);
                if (pill !== next) return;
                pill = null;
                fit();
            };
        },
        attachCard: (card: ActivityCard) => {
            view.setState({ card });
            return () => {
                if (view.getState().card === card) view.setState({ card: null });
            };
        },
    };
};

export type ActivityRow = ReturnType<typeof createActivityRow>;

export const selectNamesModel = (view: ActivityRowView) => view.namesModel;
export const selectModelInCard = ({ status, namesModel }: ActivityRowView) => (status?.model && (!namesModel || status.retrying) ? status : null);
