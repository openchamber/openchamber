import { createStore } from 'zustand';
import { toRetryTargetTimestamp } from '@/lib/retryCountdown';
import { afterDelay } from '@/lib/timing/afterDelay';
import { planActivityRow, type ActivityRowPlan, type ActivityRowSizes } from './activityRowPlan';

const SETTLE_MS = 1000;
const IDLE_PLAN: ActivityRowPlan = { model: true, named: Infinity, quick: true, kept: Infinity, pillWidth: 0 };

interface ActivityRowStatus {
    session: string | null;
    model: string | null;
}

export interface ActivityCard {
    id: string;
    open: boolean;
    toggle: () => void;
}

export interface ActivityRowView {
    status: ActivityRowStatus | null;
    namesModel: boolean;
    statusRoomPx: number;
    card: ActivityCard | null;
    modelNamedBelowOf: string | null;
}

interface ActivityPill {
    node: HTMLElement;
    measure: () => NonNullable<ActivityRowSizes['pill']>;
    draw: (plan: ActivityRowPlan, roomPx: number) => { widthPx: number };
}

export const focusComposerSlot = (slot: HTMLElement | null | undefined) => {
    if (!slot) return;
    slot.tabIndex = -1;
    slot.addEventListener('blur', () => slot.removeAttribute('tabindex'), { once: true });
    slot.focus({ preventScroll: true });
};

export const createActivityRow = () => {
    const view = createStore<ActivityRowView>(() => ({ status: null, namesModel: true, statusRoomPx: 0, card: null, modelNamedBelowOf: null }));
    const retries = new Map<string | null, { attempt: number | undefined; next: number; deadline: number }>();
    let ruler: HTMLElement | null = null;
    let pill: ActivityPill | null = null;
    let returnShown = false;
    let phone = false;
    let modelCutAtPx = 0;
    let cancelSettling: (() => void) | undefined;

    const fit = () => {
        const width = (ruler ?? pill?.node)?.clientWidth;
        if (!width) return;
        const gap = ruler ? parseFloat(getComputedStyle(ruler).columnGap) || 0 : 0;
        const [phrase = 0, model = 0] = ruler ? Array.from(ruler.children, (child) => child.getBoundingClientRect().width) : [];
        const working = ruler !== null && view.getState().status !== null;
        const plan = working ? planActivityRow({ width, gap, phone, status: { phrase, model }, pill: pill?.measure() ?? null }) : IDLE_PLAN;
        const roundReturnButtonWidth = pill?.node.clientHeight ?? 0;
        const left = working ? (plan.named ? (plan.model ? model : phrase) : 0) : (returnShown ? roundReturnButtonWidth : 0);
        pill?.node.toggleAttribute('data-beside-status', working);
        const taken = pill ? pill.draw(plan, left ? width - gap - left : width).widthPx + gap : 0;
        const statusRoomPx = width - taken;
        ruler?.closest<HTMLElement>('[data-composer-riders]')?.style.setProperty('--oc-status-room', `${statusRoomPx}px`);
        view.setState({ namesModel: plan.model && statusRoomPx > modelCutAtPx, statusRoomPx });
    };

    const keepFocus = () => {
        const arrow = pill?.node.querySelector<HTMLElement>('[data-activity-arrow]:not([hidden])');
        arrow?.focus({ preventScroll: true });
        if (arrow && document.activeElement === arrow) return;
        focusComposerSlot((ruler ?? pill?.node)?.closest<HTMLElement>('[data-composer-slot]'));
    };

    const observer = globalThis.ResizeObserver && new ResizeObserver(fit);

    const show = (status: ActivityRowStatus | null) => {
        cancelSettling?.();
        cancelSettling = undefined;
        const before = view.getState().status;
        if (!status && !before) return;
        if (before?.session !== status?.session || before?.model !== status?.model) modelCutAtPx = 0;
        view.setState({ status });
        fit();
    };

    return {
        view,
        fit,
        fitTo: (next: boolean) => {
            phone = next;
            fit();
        },
        keepFocus,
        keepFocusOf: (node: HTMLElement | null) => () => {
            if (node?.contains(document.activeElement)) queueMicrotask(keepFocus);
        },
        leaveStatus: () => {
            if (ruler?.parentElement?.contains(document.activeElement)) keepFocus();
        },
        setStatus: (session: string | null, next: { model: string | null; retrying: boolean } | null) => {
            if (!next?.retrying) retries.delete(session);
            const before = view.getState().status;
            const same = before?.session === session;
            if (next) show({ session, model: next.model ?? (same ? before.model : null) });
            else if (same) cancelSettling ??= afterDelay(SETTLE_MS, () => show(null));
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
        nameModelBelowOf: (session: string | null) => {
            view.setState({ modelNamedBelowOf: session });
            return () => view.setState({ modelNamedBelowOf: null });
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
