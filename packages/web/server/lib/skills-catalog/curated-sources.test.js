import { describe, expect, it } from 'vitest';
import { getCuratedSkillsSources } from './curated-sources.js';

describe('getCuratedSkillsSources', () => {
  it('includes the Anthropic curated source', () => {
    const anthropic = getCuratedSkillsSources().find((source) => source.id === 'anthropic');
    expect(anthropic).toBeDefined();
    expect(anthropic.label).toBe('Anthropic');
  });

  it('excludes the Anthropic skills whose license forbids copies', () => {
    const anthropic = getCuratedSkillsSources().find((source) => source.id === 'anthropic');
    expect(anthropic.excludedSkills).toEqual(['docx', 'pdf', 'pptx', 'xlsx']);
  });

  it('exposes unique ids and valid GitHub owner/repo sources across the catalog', () => {
    const sources = getCuratedSkillsSources();
    expect(sources.length).toBeGreaterThanOrEqual(15);

    const ids = new Set(sources.map((source) => source.id));
    expect(ids.size).toBe(sources.length);

    for (const source of sources) {
      expect(source.sourceType).toBe('github');
      expect(source.source).toMatch(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/);
      expect(source.label.trim().length).toBeGreaterThan(0);
      expect(source.description.trim().length).toBeGreaterThan(0);
    }

    expect(sources.some((source) => source.id === 'superpowers' && source.source === 'obra/superpowers')).toBe(true);
    expect(sources.some((source) => source.id === 'vercel' && source.source === 'vercel-labs/agent-skills')).toBe(true);
    expect(sources.some((source) => source.id === 'google' && source.source === 'google/skills')).toBe(true);
  });
});
