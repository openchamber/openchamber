import { describe, expect, test } from 'bun:test';
import { installedVoiceOptions } from './installedVoiceOptions';
import type { LocalSpeechModel } from './installedVoiceOptions';

describe('ZONOS voice options', () => {
  test('offers a language-matched preview for each installed preset', () => {
    // SAFETY: the voice options only read id, description, and speakers from this fixture.
    const model = {
      id: 'zonos3-mini',
      description: 'ZONOS3-Mini',
      speakers: ['Savannah_en-American_F_1', 'Liesel_de_F_1', 'Cillian_en-Irish_M_1', 'Chaitanya_te_M_1', 'Sravya_te_F_1'],
    } as LocalSpeechModel;
    const options = installedVoiceOptions(model, 'en');
    expect(options).toHaveLength(5);
    expect(options[0]).toMatchObject({ speakerId: 0, language: 'en' });
    expect(options[0].label).toContain('Savannah');
    expect(options[0].sample).toBeTruthy();
    expect(options[0].sample).not.toBe(options[1].sample);
    expect(options[1]).toMatchObject({ speakerId: 1, language: 'de' });
    expect(options[2]).toMatchObject({ speakerId: 2, language: 'en' });
    for (const option of options.slice(3)) {
      expect(option.language).toBe('te');
      expect(/[\u0C00-\u0C7F]/.test(option.sample ?? '')).toBe(true);
    }
  });
});
