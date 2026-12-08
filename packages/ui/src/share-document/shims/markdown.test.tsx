import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarkdownContent } from './markdown';

test('shared pages preserve paths in table cells and render double-tilde strikethrough', () => {
  const dom = new Window();
  const content = '| Path | Formatting |\n| --- | --- |\n| ~/a/~ b | ~~Removed~~ |';
  const page = dom.document.createElement('div');
  page.innerHTML = renderToStaticMarkup(<MarkdownContent content={content} />);

  expect(page.querySelector('td')?.textContent).toBe('~/a/~ b');
  expect(Array.from(page.querySelectorAll('del'), (node) => node.textContent)).toEqual(['Removed']);
});
