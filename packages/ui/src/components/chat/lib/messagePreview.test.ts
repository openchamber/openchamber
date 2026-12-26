import { describe, expect, test } from 'bun:test'
import type { Part } from '@/lib/opencode/model'
import { CONTEXT_METADATA_KEY, type ContextPartPayload } from '@/lib/messages/contextParts'
import { gitlabLikeDescriptor } from '@/lib/source-control/providers/descriptor.fixture'
import { unknownProviderDescriptor } from '@/lib/source-control/providers/descriptor'
import { getFullText, getMessagePreview, getPromptPreviewText } from './messagePreview'

const textPart = (text: string): Part => ({ type: 'text', text } as Part)

// SAFETY: a synthetic context part as the composer builds it; the preview
// helpers read only type, text, and metadata.
const contextPart = (payload: ContextPartPayload, text: string): Part => ({
  id: 'prt_1',
  sessionID: 'ses_1',
  messageID: 'msg_1',
  type: 'text',
  text,
  synthetic: true,
  metadata: { [CONTEXT_METADATA_KEY]: payload },
} as Part)

const chatQuote = (quote: string, text = ''): ContextPartPayload => ({ kind: 'chat-quote', quote, text })

const t = (key: string): string => (key === 'chat.message.context.chatQuote' ? 'Quoted from an earlier message' : key)

describe('messagePreview', () => {
  test('keeps the lead return note out of previews even without typed text', () => {
    const note = contextPart({ kind: 'lead-return', awayMinutes: 54, turns: 3, atLeast: false, questions: 1 }, 'Model context')
    expect(getMessagePreview([note], 80, t)).toBe('')
    expect(getMessagePreview([note])).toBe('')
    expect(getMessagePreview([note, textPart('Continue')], 80, t)).toBe('Continue')
  })

  test('joins text parts for full text', () => {
    expect(getFullText([textPart('hello'), textPart('world')])).toBe('hello\nworld')
  })

  test('collapses newlines and truncates previews', () => {
    expect(getMessagePreview([textPart('line one\nline two')], 80)).toBe('line one line two')
    expect(getMessagePreview([textPart('abcdefghijklmnopqrstuvwxyz')], 10)).toBe('abcdefghij…')
  })

  test('returns empty string when there is no text', () => {
    expect(getMessagePreview([])).toBe('')
    expect(getFullText([{ type: 'file' } as Part])).toBe('')
  })

  test('labels a quote-only message from its context part', () => {
    const parts = [contextPart(chatQuote('the anchored scroll bit'), 'Comment on this fragment...')]
    expect(getPromptPreviewText(parts, t)).toBe('Quoted from an earlier message: the anchored scroll bit')
    expect(getMessagePreview(parts, 160, t)).toBe('Quoted from an earlier message: the anchored scroll bit')
  })

  test('prefers the quote comment over the quote itself', () => {
    const parts = [contextPart(chatQuote('the anchored scroll bit', 'why this?'), 'raw model text')]
    expect(getPromptPreviewText(parts, t)).toBe('Quoted from an earlier message: why this?')
  })

  test('keeps the typed text when a message has both text and quotes', () => {
    const parts = [contextPart(chatQuote('quoted bit'), 'raw model text'), textPart('please explain')]
    expect(getPromptPreviewText(parts, t)).toBe('please explain')
  })

  test('falls back to raw text without a translator', () => {
    const parts = [contextPart(chatQuote('quoted bit'), 'raw model text')]
    expect(getPromptPreviewText(parts)).toBe('raw model text')
  })

  test('names a forwarded side-chat message by its speaker', () => {
    const t = (key: string): string => (key === 'chat.message.context.sideChatQuoteQuestion'
      ? "Quoted from the side chat, the user's question"
      : key === 'chat.message.context.sideChatQuoteAnswer'
        ? "Quoted from the side chat, the AI's answer"
        : key)
    const asked = [contextPart({ kind: 'chat-quote', sideChat: 'user', quote: 'why is it slow?', text: '' }, 'raw model text')]
    const answered = [contextPart({ kind: 'chat-quote', sideChat: 'assistant', quote: 'It caches.', text: '' }, 'raw model text')]
    expect(getPromptPreviewText(asked, t)).toBe("Quoted from the side chat, the user's question: why is it slow?")
    expect(getPromptPreviewText(answered, t)).toBe("Quoted from the side chat, the AI's answer: It caches.")
  })

  test('labels a Linear issue attachment from its identifier and title', () => {
    const parts = [contextPart(
      { kind: 'tracker-item', provider: 'linear', identifier: 'ENG-12', title: 'Fix login', url: 'https://linear.app/eng-12' },
      'fetched issue body',
    )]
    expect(getPromptPreviewText(parts, t)).toBe('ENG-12 Fix login')
  })

  test('names a change request and its comments in the words of the provider the lookup holds', () => {
    const generic = (id: string | null | undefined) => unknownProviderDescriptor(id ?? '')
    const gitlab = gitlabLikeDescriptor()
    const known = (id: string | null | undefined) => (id === gitlab.id ? gitlab : unknownProviderDescriptor(id ?? ''))
    const mergeRequest = [contextPart({ kind: 'change-request', provider: gitlab.id, number: 12, title: 'Fix login', url: 'https://gitlab.com/g/r/-/merge_requests/12' }, 'body')]
    // Before the provider list arrives the generic wording stands; the lookup that holds it names a merge request.
    expect(getPromptPreviewText(mergeRequest, t, generic)).toBe('#12 Fix login')
    expect(getPromptPreviewText(mergeRequest, t, known)).toBe('!12 Fix login')

    const comment = [contextPart({ kind: 'pr-comment', provider: gitlab.id, label: 'src/a.ts', body: 'x', text: 'why?' }, 'body')]
    expect(getPromptPreviewText(comment, t, generic)).toBe('chat.message.context.prComment: why?')
    expect(getPromptPreviewText(comment, t, known)).toBe('chat.message.context.mrComment: why?')
  })
})
