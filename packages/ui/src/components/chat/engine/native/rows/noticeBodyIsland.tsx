import type { ComponentProps } from 'react';
import { ReasoningBody } from '../../../message/parts/ReasoningBody';

export function renderNoticeBody({ action, ...props }: Omit<ComponentProps<typeof ReasoningBody>, 'actions'> & { action?: HTMLButtonElement }) {
    return <ReasoningBody {...props} variant="assistant" maxHeightClassName="max-h-[60vh]"
        actions={action && <span data-oc-island="" style={{ display: 'contents' }} ref={(host) => {
            if (host && action.parentNode !== host) host.append(action);
        }} />} />;
}
