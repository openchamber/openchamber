import { afterEach, expect, spyOn, test } from 'bun:test';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';

const environment = directoryEnvironment({ fakeTimers: false });
let answer: () => void = () => {};
let asked: () => void = () => {};
const notesWritten: string[] = [];

environment.respond(async (url, init) => {
  if (url.pathname === '/api/small-model/generate') {
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    asked();
    await answered;
    return Response.json({ text: 'The status cache is keyed by runtime.' });
  }
  if (url.pathname.endsWith('/notes') && init?.method === 'POST') {
    notesWritten.push(url.origin);
    return Response.json({ note: { id: 'note-1', body: 'The status cache is keyed by runtime.' }, context: { notes: [] } });
  }
  throw new Error(`Unexpected request: ${url}`);
});

const { toast } = await import('@/components/ui');
const { addSelectionToNotes } = await import('./addSelectionToNotes');
const homeKey = getRuntimeKey();

afterEach(() => {
  answer();
  switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
  notesWritten.length = 0;
});

// A note distilled from a long selection belongs to the server visit it was
// asked in. When the Small Model answers after a switch, also one away and
// back, no note is written on either server and no toast is shown.
for (const route of ['to another server', 'away and back', 'without a switch'] as const) test(`a selection summarized ${route === 'without a switch' ? 'without a switch is saved as a note' : `after a switch ${route} saves no note and shows nothing`}`, async () => {
  const shown: string[] = [];
  const success = spyOn(toast, 'success').mockImplementation((message) => { shown.push(`success: ${String(message)}`); return ''; });
  const error = spyOn(toast, 'error').mockImplementation((message) => { shown.push(`error: ${String(message)}`); return ''; });
  try {
    const summarizing = new Promise<void>((resolve) => { asked = resolve; });
    const adding = addSelectionToNotes('The status cache key holds the runtime. '.repeat(10), null, { id: 'project', path: '/repo' }, (key) => key);
    await summarizing;
    if (route !== 'without a switch') switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    answer();
    const added = await adding;
    if (route === 'without a switch') {
      expect({ added, notesWritten, shown }).toEqual({ added: true, notesWritten: ['https://local.test'], shown: ['success: chat.textSelection.toast.addToNotesSuccess'] });
    } else {
      expect({ added, notesWritten, shown }).toEqual({ added: false, notesWritten: [], shown: [] });
    }
  } finally {
    success.mockRestore();
    error.mockRestore();
  }
});
