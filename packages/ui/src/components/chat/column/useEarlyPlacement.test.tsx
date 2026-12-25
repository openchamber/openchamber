import { afterAll, expect, test } from 'bun:test';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { MessageListHandle } from '../timeline/types';
import type { TimelineListHandle } from '../lib/scroll/timelineListHandle';

const dom = installDom(() => new Promise<Response>(() => {}));
const { rememberSessionScrollPosition } = await import('../lib/scroll/sessionScrollMemory');
const { useEarlyPlacement } = await import('./useEarlyTranscript');
afterAll(() => dom.restore());

test('a chat shown before its column stands in its place although its list connects after the scroller mounts', async () => {
  rememberSessionScrollPosition('chat', { messageId: 'msg_1', offsetTop: 0 });
  const placed: string[] = [];
  const node = document.createElement('div');
  const partialList: Partial<TimelineListHandle> = {
    getScrollableNode: () => node,
    getState: () => ({ data: [], scroll: 0, scrollLength: 0, contentLength: 0, positionAtIndex: () => undefined, sizeAtIndex: () => undefined }),
  };
  const partialHandle: Partial<MessageListHandle> = {
    unreadReplyStart: () => null,
    alignViewportAnchor: ({ messageId }) => { placed.push(messageId); return 'aligned'; },
  };
  // SAFETY: placing a chat calls only the methods defined above.
  const list = partialList as TimelineListHandle;
  // SAFETY: placing a chat calls only the methods defined above.
  const handle = partialHandle as MessageListHandle;

  function List({ ref, registerList }: { ref: React.Ref<MessageListHandle>; registerList: (list: TimelineListHandle | null) => void }) {
    const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
    React.useImperativeHandle(ref, () => handle, []);
    React.useLayoutEffect(() => {
      if (!scroller) return;
      registerList(list);
      return () => registerList(null);
    }, [registerList, scroller]);
    return <div ref={setScroller} />;
  }
  function Transcript({ early }: { early: boolean }) {
    const { earlyHandleRef, registerEarly } = useEarlyPlacement('chat', early);
    return <List ref={earlyHandleRef} registerList={registerEarly} />;
  }
  const show = (shown: boolean) => <React.Activity mode={shown ? 'visible' : 'hidden'}><Transcript early={shown} /></React.Activity>;

  const root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(show(false)));
  expect(placed).toEqual([]);
  await act(async () => root.render(show(true)));
  expect(placed).toContain('msg_1');
  await act(async () => root.unmount());
});
