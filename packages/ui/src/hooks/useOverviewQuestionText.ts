import React from 'react';
import { loadMarkdownRendererModule } from '@/components/chat/markdownRendererLoader';
import { isOpencodeNotFound, opencodeClient } from '@/lib/opencode/client';
import { newerMessagesCursor, olderMessagesCursor } from '@/lib/opencode/messageCursor';
import { questionTextItems, type QuestionTextRecord } from '@/lib/overview/questionText';
import { captureRuntimeInstance } from '@/lib/runtime-switch';

const PAGE_SIZE = 20;
const USER_ACTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

export type QuestionTextStep = 'first' | 'earlier' | 'later';
type Loaded = { records: QuestionTextRecord[]; hasOlder: boolean; earlier: boolean; later: boolean; nothingLater: boolean };
type Place = { step: QuestionTextStep; section: number; questions: number; box: number; focused: boolean; stay: boolean; acted: boolean };

const isStored = ({ info }: QuestionTextRecord) => !info.id.includes('_published_');
const isWriting = ({ info }: QuestionTextRecord) => info.role === 'assistant' && info.time.completed === undefined;
const onUserAct = (act: () => void) => {
  for (const type of USER_ACTS) window.addEventListener(type, act, true);
  return () => {
    for (const type of USER_ACTS) window.removeEventListener(type, act, true);
  };
};
const merge = (first: readonly QuestionTextRecord[], second: readonly QuestionTextRecord[]) => (
  [...new Map([...first, ...second].map((record) => [record.info.id, record])).values()]
);
const pageScrollerOf = (node: HTMLElement | null) => node?.parentElement?.closest<HTMLElement>('.overlay-scrollbar-container') ?? null;

export function useOverviewQuestionText({ sessionID, tool, directory, unreachable }: {
  sessionID: string;
  tool: { messageID: string; id: string };
  directory: string | undefined;
  unreachable: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [loaded, setLoaded] = React.useState<Loaded | null>(null);
  const [reading, setReading] = React.useState<QuestionTextStep | null>(null);
  const [failure, setFailure] = React.useState<{ step: QuestionTextStep; gone: boolean } | null>(null);
  const request = React.useRef<AbortController | null>(null);
  const section = React.useRef<HTMLDivElement>(null);
  const toggle = React.useRef<HTMLButtonElement>(null);
  const box = React.useRef<HTMLElement>(null);
  const before = React.useRef<Place | null>(null);

  React.useEffect(() => () => request.current?.abort(), []);

  const hide = () => {
    request.current?.abort();
    request.current = null;
    setOpen(false);
    setLoaded(null);
    setReading(null);
    setFailure(null);
  };

  const draw = (step: QuestionTextStep, next: Loaded, acted = false) => {
    const node = section.current;
    const page = pageScrollerOf(node);
    const questions = node?.nextElementSibling;
    before.current = node ? {
      step,
      section: node.getBoundingClientRect().top,
      questions: questions?.getBoundingClientRect().top ?? 0,
      box: box.current?.scrollTop ?? 0,
      focused: node.contains(document.activeElement),
      stay: Boolean(questions?.contains(document.activeElement))
        || Boolean(page && toggle.current && toggle.current.getBoundingClientRect().top < page.getBoundingClientRect().top),
      acted,
    } : null;
    setLoaded(next);
  };

  React.useLayoutEffect(() => {
    const saved = before.current;
    const node = section.current;
    before.current = null;
    if (!saved || !node) return;
    const page = pageScrollerOf(node);
    if (saved.focused && !node.contains(document.activeElement)) toggle.current?.focus({ preventScroll: true });
    if (saved.step !== 'first') {
      if (box.current) box.current.scrollTop = saved.box;
      if (page) page.scrollTop += node.getBoundingClientRect().top - saved.section;
      return;
    }
    const mark = node.querySelector('[data-question-mark]');
    if (!mark?.parentElement) return;
    const place = () => {
      if (box.current) box.current.scrollTop += mark.getBoundingClientRect().top - box.current.getBoundingClientRect().top;
      const questions = node.nextElementSibling;
      if (!page || !questions) return;
      const pushed = questions.getBoundingClientRect().top - saved.questions;
      const room = mark.getBoundingClientRect().top - page.getBoundingClientRect().top;
      page.scrollTop += saved.stay ? pushed : saved.acted ? 0 : Math.max(0, Math.min(pushed, room));
    };
    place();
    const resized = new ResizeObserver(place);
    resized.observe(mark.parentElement);
    const settle = () => {
      resized.disconnect();
      stopWatching();
    };
    const stopWatching = onUserAct(settle);
    return settle;
  }, [loaded]);

  const read = async (step: QuestionTextStep) => {
    if (request.current || unreachable) return;
    if (!directory) {
      setFailure({ step, gone: false });
      return;
    }
    const controller = new AbortController();
    const isSameRuntime = captureRuntimeInstance();
    const stale = () => controller.signal.aborted || !isSameRuntime();
    const page = (from: { cursor: string } | { order: 'asc' }, limit = PAGE_SIZE) => opencodeClient.getSessionMessages(sessionID, { ...from, limit, partShells: true, signal: controller.signal }, directory);
    const after = (id: string | undefined, limit?: number) => page(id ? { cursor: newerMessagesCursor(id) } : { order: 'asc' }, limit);
    request.current = controller;
    setReading(step);
    setFailure(null);
    let acted = false;
    const stopWatching = onUserAct(() => { acted = true; });
    try {
      if (step === 'first' || !loaded) {
        const [older] = await Promise.all([page({ cursor: olderMessagesCursor(tool.messageID) }), loadMarkdownRendererModule().catch(() => null)]);
        if (stale()) return;
        const newer = await after(older.items.find(isStored)?.info.id, PAGE_SIZE + 1);
        if (stale()) return;
        if (!newer.items.some(({ info }) => info.id === tool.messageID)) {
          setFailure({ step: 'first', gone: true });
          return;
        }
        draw('first', {
          records: merge([...older.items].reverse(), newer.items),
          hasOlder: older.cursor?.next !== undefined,
          earlier: false,
          later: false,
          nothingLater: false,
        }, acted);
        return;
      }
      if (step === 'earlier') {
        const oldest = loaded.records.find(isStored)?.info.id ?? tool.messageID;
        const older = loaded.hasOlder ? await page({ cursor: olderMessagesCursor(oldest) }) : null;
        if (stale()) return;
        draw(step, {
          ...loaded,
          earlier: true,
          hasOlder: older?.cursor?.next !== undefined,
          records: merge(older ? [...older.items].reverse() : [], loaded.records),
        });
        return;
      }
      const from = [...loaded.records].reverse().find((record) => isStored(record) && !isWriting(record));
      const unfinished = loaded.records.some((record) => record.info.id === tool.messageID && isWriting(record));
      const [newer, card] = await Promise.all([
        after(from?.info.id ?? tool.messageID),
        unfinished ? opencodeClient.getSessionMessage(sessionID, tool.messageID, directory, controller.signal) : null,
      ]);
      if (stale()) return;
      const records = merge(loaded.records, card ? [...newer.items, card] : newer.items);
      const drawn = (list: QuestionTextRecord[], later: boolean) => JSON.stringify(questionTextItems(list, tool, { earlier: loaded.earlier, later })?.items);
      draw(step, { ...loaded, later: true, records, nothingLater: drawn(records, true) === drawn(loaded.records, loaded.later) });
    } catch (error) {
      if (!stale()) setFailure({ step, gone: step === 'first' && isOpencodeNotFound(error) });
    } finally {
      stopWatching();
      if (request.current === controller) {
        request.current = null;
        setReading(null);
        if (!isSameRuntime()) hide();
      }
    }
  };

  const toggleOpen = () => {
    if (open) {
      hide();
      return;
    }
    setOpen(true);
    void read('first');
  };

  return { open, toggleOpen, loaded, reading, failure, read, section, toggle, box };
}
