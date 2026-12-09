import { describe, expect, it } from 'bun:test';
import { toLarkMarkdown } from './markdown.js';

describe('toLarkMarkdown', () => {
  it('turns headings into bold lines', () => {
    expect(toLarkMarkdown('# 标题\n## 子标题')).toBe('**标题**\n**子标题**');
  });

  it('turns list markers into bullets and rules into a divider', () => {
    expect(toLarkMarkdown('- 一\n  - 二\n---')).toBe('• 一\n  • 二\n────────');
  });

  it('turns blockquotes into an indent bar', () => {
    expect(toLarkMarkdown('> 注意')).toBe('▎注意');
  });

  it('leaves supported markdown and fenced code untouched', () => {
    const input = '**已加粗** 和 `code`\n```sh\n# not a heading\necho hi\n```';
    expect(toLarkMarkdown(input)).toBe(input);
  });

  it('handles empty input', () => {
    expect(toLarkMarkdown('')).toBe('');
    expect(toLarkMarkdown(undefined)).toBe('');
  });
});
