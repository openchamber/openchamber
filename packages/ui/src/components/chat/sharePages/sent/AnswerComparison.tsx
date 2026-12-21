import { useSharedPageForm } from '@/hooks/useSharedPageForm';
import { useI18n } from '@/lib/i18n';
import type { SharePageGroup } from '@/lib/share-pages/api';
import { answerRows, previewProgram } from './answerRows';

export function AnswerComparison({ group, html }: { group: SharePageGroup; html: string | null }) {
  const { t } = useI18n();
  const form = useSharedPageForm(html && previewProgram(html));
  const labels = {
    action: t('chat.sharedPage.draft.action'),
    summary: t('chat.sharedPage.draft.summary'),
    note: t('chat.uiBlock.note.label'),
    reply: t('shareDocument.message.replyLabel'),
  };
  const rows = answerRows(group, form, labels);
  return (
    <div className="min-h-0 flex-1 overflow-auto text-[0.8125rem]">
      <table className="w-full table-fixed text-start [overflow-wrap:anywhere]" style={{ minWidth: `${group.recipients.length * 10}rem` }}>
        <thead className="sticky top-0 z-10 bg-background">
          <tr>
            {group.recipients.map((person) => (
              <th key={person.recipientId} scope="col" className="px-3 py-2 text-start font-medium">
                <bdi>{person.label}</bdi>
                {person.email && person.email !== person.label ? <p dir="ltr" className="font-normal text-muted-foreground oc-ui-start-align">{person.email}</p> : null}
              </th>
            ))}
          </tr>
        </thead>
        {rows.map((row, index) => (
          <tbody key={index}>
            <tr>
              <th scope="rowgroup" colSpan={group.recipients.length} className="oc-tile py-1.5 text-start font-medium">
                <span className="sticky inset-s-0 inline-block max-w-64 px-3"><bdi>{row.label}</bdi></span>
              </th>
            </tr>
            <tr>
              {row.cells.map((cell, i) => (
                <td key={group.recipients[i].recipientId} className="px-3 py-2 align-top whitespace-pre-wrap">
                  {cell ? <>
                    <p dir="auto" className="oc-ui-start-align">{cell.value}</p>
                    {cell.note ? <p className="text-muted-foreground">{labels.note}: <bdi>{cell.note}</bdi></p> : null}
                  </> : <span className="text-muted-foreground">—</span>}
                </td>
              ))}
            </tr>
          </tbody>
        ))}
      </table>
    </div>
  );
}
