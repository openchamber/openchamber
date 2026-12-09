const SECTION_KEYS = ['conclusion', 'completed', 'issues', 'verification', 'next'] as const;

export type ReportSectionKey = typeof SECTION_KEYS[number];

const SECTION_NAMES: Record<ReportSectionKey, readonly string[]> = {
  conclusion: ['结论', '当前判断', '诊断结论', '复核结论'],
  completed: ['完成情况', '已完成', '本步已完成', '完成的修改', '变更清单', '发现与修复', '修复的真实缺陷', '修复'],
  issues: ['当前仍未通过', '主要问题', '问题', '阻塞', '风险', '当前状态'],
  verification: ['验证', '验证结果', '验收'],
  next: ['下一步', '下一步建议', '下一步工作建议', '后续工作', '建议'],
};

const EMPTY_SECTIONS: Readonly<Record<ReportSectionKey, string>> = Object.freeze({
  conclusion: '',
  completed: '',
  issues: '',
  verification: '',
  next: '',
});

export type ReportSections = Record<ReportSectionKey, string>;

const normalizeTitle = (value: unknown): string => String(value || '').trim().replace(/[：:]+$/, '').trim();

const sectionForTitle = (title: unknown): ReportSectionKey | null => {
  const normalized = String(title || '').toLowerCase();
  for (const section of SECTION_KEYS) {
    if (SECTION_NAMES[section].some((name) => normalized.includes(name.toLowerCase()))) {
      return section;
    }
  }
  return null;
};

const headingTitle = (line: unknown): string => {
  const value = String(line || '').trim();
  const markdown = value.match(/^#{1,6}\s+(.+)$/);
  if (markdown) {
    return normalizeTitle(markdown[1]);
  }
  const bold = value.match(/^\*{1,2}(.+?)\*{1,2}\s*:?[：:]?$/);
  if (bold) {
    return normalizeTitle(bold[1]);
  }
  const plain = normalizeTitle(value);
  if (plain.length > 0 && plain.length <= 30 && sectionForTitle(plain) && !/^(?:[-+*]|\d+[.)、])\s*/.test(plain)) {
    return plain;
  }
  return '';
};

export const reportSections = (finalText: unknown, explicitNext: unknown = ''): ReportSections => {
  const text = String(finalText || '').trim();
  const sections: ReportSections = { ...EMPTY_SECTIONS };
  if (!text) {
    return sections;
  }

  const lines = text.split('\n');
  const matches: Array<{ number: number; section: ReportSectionKey }> = [];
  lines.forEach((line, number) => {
    const title = headingTitle(line);
    if (!title) return;
    const section = sectionForTitle(title);
    if (section) {
      matches.push({ number, section });
    }
  });

  if (matches.length > 0) {
    sections.conclusion = lines.slice(0, matches[0].number).join('\n').trim();
    matches.forEach((match, index) => {
      const end = index + 1 < matches.length ? matches[index + 1].number : lines.length;
      const value = lines.slice(match.number + 1, end).join('\n').trim();
      if (value && !sections[match.section]) {
        sections[match.section] = value;
      }
    });
  } else {
    sections.conclusion = text;
  }

  const explicit = String(explicitNext || '').trim();
  if (explicit && explicit !== '无' && explicit.toLowerCase() !== 'none') {
    sections.next = explicit;
  }
  return sections;
};

const renderBlocks = (blocks: Array<{ key: ReportSectionKey; label: string; value: string }>): string => blocks
  .filter((block) => block.value)
  .map((block) => (block.label ? `${block.label}\n${block.value}` : block.value))
  .join('\n\n')
  .trim();

export interface CompactExecutionReportOptions {
  limit?: number;
}

export const compactExecutionReport = (finalText: unknown, { limit = 4000 }: CompactExecutionReportOptions = {}): string => {
  const text = String(finalText || '').trim();
  if (!text) {
    return '（无输出）';
  }
  const safeLimit = Number.isFinite(limit) && limit > 0 ? limit : 4000;
  if (text.length <= safeLimit) {
    return text;
  }

  const sections = reportSections(text);
  const blocks: Array<{ key: ReportSectionKey; label: string; value: string }> = [
    { key: 'conclusion', label: '', value: sections.conclusion },
    { key: 'completed', label: '完成情况：', value: sections.completed },
    { key: 'issues', label: '问题/风险：', value: sections.issues },
    { key: 'verification', label: '验证：', value: sections.verification },
    { key: 'next', label: '下一步工作建议：', value: sections.next },
  ];

  const full = renderBlocks(blocks);
  if (full && full.length <= safeLimit) {
    return full;
  }

  const withoutIntro = renderBlocks(blocks.filter((block) => block.key !== 'conclusion'));
  const candidate = withoutIntro || full || text;
  return candidate.length <= safeLimit ? candidate : `${candidate.slice(0, safeLimit)}…`;
};
