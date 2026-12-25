import { describe, expect, it } from 'vitest';
import { getCuratedSkillsSources } from './curated-sources.js';

describe('getCuratedSkillsSources', () => {
  it('excludes the Anthropic skills whose license forbids copies', () => {
    const anthropic = getCuratedSkillsSources().find((source) => source.id === 'anthropic');
    expect(anthropic.excludedSkills).toEqual(['docx', 'pdf', 'pptx', 'xlsx']);
  });
});
