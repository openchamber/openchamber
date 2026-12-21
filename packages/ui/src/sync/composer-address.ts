import type { ChatDraftIdentity } from '@/lib/chatDraftPersistence'
import type { InlineCommentDraftTarget } from '@/stores/useInlineCommentDraftStore'

export type ComposerAddress = {
  inline: InlineCommentDraftTarget | null
  attachments: ChatDraftIdentity | null
  snippetDirectory?: string
}

export const isSameComposerAddress = (a: ComposerAddress | null, b: ComposerAddress | null): boolean =>
  a === b || (a !== null && b !== null
    && a.inline === b.inline && a.attachments === b.attachments && a.snippetDirectory === b.snippetDirectory)
