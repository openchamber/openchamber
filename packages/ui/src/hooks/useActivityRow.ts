import React from 'react';
import { useStore } from 'zustand';
import { usePhoneLayout } from './usePhoneLayout';
import type { ActivityRow, ActivityRowView } from '@/components/chat/composer/state/activityRow';

export const ActivityRowContext: React.Context<ActivityRow | null> = React.createContext<ActivityRow | null>(null);

export const useActivityRow = (): ActivityRow => {
    const row = React.useContext(ActivityRowContext);
    if (!row) throw new Error('The activity row is only available inside a ComposerSlot');
    return row;
};

export const useActivityRowView = <T,>(select: (view: ActivityRowView) => T): T => useStore(useActivityRow().view, select);

export const useFitActivityRowTo = (prefix: string) => {
    const row = useActivityRow();
    const phone = usePhoneLayout();
    React.useLayoutEffect(() => row.fitTo(phone), [row, phone, prefix]);
};

export const useReportActivityStatus = ({ session, working, model, retrying }: {
    session: string | null;
    working: boolean;
    model: string | null;
    retrying: boolean;
}) => {
    const row = useActivityRow();
    React.useLayoutEffect(() => {
        row.setStatus(session, working ? { model, retrying } : null);
    }, [row, session, working, model, retrying]);
    React.useLayoutEffect(() => row.clearStatus, [row]);
};

export const useReportReturnShown = (shown: boolean) => {
    const row = useActivityRow();
    React.useLayoutEffect(() => {
        row.setReturnShown(shown);
        return () => row.setReturnShown(false);
    }, [row, shown]);
};

export const useKeepFocusOfHiddenStatus = (hidden: boolean) => {
    const row = useActivityRow();
    React.useLayoutEffect(() => {
        if (hidden) row.leaveStatus();
    }, [row, hidden]);
};

export const useReportActivityCard = ({ id, present, open, toggle }: {
    id: string;
    present: boolean;
    open: boolean;
    toggle: () => void;
}) => {
    const row = useActivityRow();
    React.useLayoutEffect(() => (present ? row.attachCard({ id, open, toggle }) : undefined), [row, id, present, open, toggle]);
};

export const useGiveWayToActivityCard = (close: () => void) => {
    const cardOpen = useActivityRowView((view) => view.card?.open ?? false);
    React.useLayoutEffect(() => {
        if (cardOpen) close();
    }, [cardOpen, close]);
};

export const useReportModelNamedBelow = (session: string | null) => {
    const row = useActivityRow();
    React.useLayoutEffect(() => row.nameModelBelowOf(session), [row, session]);
};

export const useModelNamedBelow = (session: string | null): boolean => (
    useActivityRowView((view) => session !== null && view.modelNamedBelowOf === session)
);

export const useDropModelWhenCut = (text: React.RefObject<HTMLElement | null>, labelWithModel: string | null) => {
    const row = useActivityRow();
    const statusRoomPx = useActivityRowView((view) => view.statusRoomPx);
    React.useLayoutEffect(() => {
        const box = text.current?.lastElementChild;
        if (labelWithModel && box && box.scrollWidth > box.clientWidth) row.dropModel();
    }, [row, text, labelWithModel, statusRoomPx]);
};
