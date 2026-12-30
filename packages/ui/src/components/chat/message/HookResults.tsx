import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import type { HookNoticeDetails } from './hookNoticePresentation';

export function HookResults({ hook }: { hook: HookNoticeDetails }) {
    return (
        <div className="space-y-2 typography-meta text-muted-foreground [overflow-wrap:anywhere]">
            {hook.summary && <p>{hook.summary}</p>}
            <ul className="space-y-1.5">
                {hook.rows.map((row, index) => (
                    <li key={index}>
                        {row.name && <><bdi className="font-medium text-foreground">{row.name}</bdi>{' · '}</>}
                        {row.result}
                        {row.detail && <div>{row.detail}</div>}
                    </li>
                ))}
            </ul>
            <details>
                <DisclosureSummary className="hover:text-foreground">{hook.technical}</DisclosureSummary>
                <div className="mt-1 font-mono"><bdi>{hook.event}</bdi></div>
                {hook.rows.map((row, index) => (
                    <div key={index}><bdi>{row.name}</bdi>{row.technical && <> · <bdi>{row.technical}</bdi></>}</div>
                ))}
            </details>
        </div>
    );
}
