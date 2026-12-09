import { describe, expect, it } from 'bun:test';
import { compactExecutionReport, reportSections } from './report-summary.js';
import { renderExecution } from './render.js';

const LONG_REPORT = [
  '# SolidWorks 逐用例审计报告（2026-10-03）',
  '',
  '范围：SW-3.1.1 ... SW-3.10.1，共 71 用例。',
  '方式：隔离 run 工作区、权威映射、batch 执行。',
  '结论：Suite 01-04、07-10 与基线一致。',
  '',
  '## 修复的真实缺陷',
  '缺陷 A：用例编号/合同错位。现象：合同按 case uid 取值。',
  '',
  '## 验证',
  '已通过 SW-3.3.8 / 3.3.9 / 3.3.10 回归。',
  '',
  '## 下一步工作建议',
  '1. 补齐 SW-3.5 用例。',
  '2. 复核性能项。',
].join('\n');

describe('reportSections', () => {
  it('extracts structured sections by heading', () => {
    const sections = reportSections(LONG_REPORT);
    expect(sections.conclusion).toContain('SolidWorks');
    expect(sections.completed).toContain('缺陷 A');
    expect(sections.verification).toContain('SW-3.3.8');
    expect(sections.next).toContain('补齐 SW-3.5');
  });

  it('treats headingless text as the conclusion', () => {
    const sections = reportSections('只是完成了一件事，没有分节标题。');
    expect(sections.conclusion).toBe('只是完成了一件事，没有分节标题。');
    expect(sections.next).toBe('');
  });

  it('honours an explicit next-step override', () => {
    const sections = reportSections('完成。', '先做回归测试');
    expect(sections.next).toBe('先做回归测试');
    expect(reportSections('完成。', '无').next).toBe('');
  });
});

describe('compactExecutionReport', () => {
  it('returns short reports untouched', () => {
    expect(compactExecutionReport('done')).toBe('done');
    expect(compactExecutionReport('')).toBe('（无输出）');
  });

  it('compacts long reports into high-value sections without a model call', () => {
    const compact = compactExecutionReport(LONG_REPORT, { limit: 200 });
    expect(compact.length).toBeLessThanOrEqual(200);
    expect(compact).toContain('下一步工作建议');
    expect(compact).toContain('缺陷 A');
  });
});

describe('renderExecution', () => {
  it('labels the card as 码多多执行报告 and keeps a short report verbatim', () => {
    const rendered = renderExecution({ ok: true, status: 'ok', finalText: 'done', context: '1/100 (1.0%)' });
    expect(rendered.card?.header.title.content).toBe('码多多执行报告');
    expect(rendered.card?.elements[0].text?.content).toContain('状态：ok');
    expect(rendered.card?.elements[0].text?.content).toContain('done');
    expect(rendered.card?.elements[0].text?.content).toContain('上下文：1/100 (1.0%)');
  });

  it('compacts a long report instead of hard-truncating it', () => {
    const rendered = renderExecution({ ok: true, status: 'ok', finalText: LONG_REPORT });
    expect(rendered.card?.elements[0].text?.content).toContain('下一步工作建议');
    expect(rendered.card?.elements[0].text?.content).toContain('缺陷 A');
  });
});
