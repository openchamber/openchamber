import { toast } from '@/components/ui';
import { copyTextToClipboard } from '@/lib/clipboard';
import type { I18nKey } from '@/lib/i18n';
import { resolveSessionLinkForm } from '@/lib/sessionLinkForm';
import { buildSessionTargetLink } from '@/lib/sessionLinks';

type Translate = (key: I18nKey) => string;

const copyWithToast = async (text: string, t: Translate, success: I18nKey, error: I18nKey): Promise<boolean> => {
    const result = await copyTextToClipboard(text).catch(() => null);
    toast[result?.ok ? 'success' : 'error'](t(result?.ok ? success : error));
    return result?.ok === true;
};

export const copySessionId = (sessionId: string, t: Translate): Promise<boolean> => copyWithToast(
    sessionId, t, 'sessions.sidebar.session.copyId.success', 'sessions.sidebar.session.copyId.error',
);

export const copySessionLink = async (sessionId: string, t: Translate): Promise<boolean> => {
    const form = resolveSessionLinkForm();
    const link = form ? buildSessionTargetLink(sessionId, null, form) : null;
    if (!link) return false;
    return copyWithToast(link, t, 'sessions.sidebar.session.copySessionLink.success', 'sessions.sidebar.session.copySessionLink.error');
};
