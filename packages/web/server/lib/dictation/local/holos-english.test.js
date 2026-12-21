import { expect, it } from 'vitest';
import { ukrainianSounds } from './holos-english.js';

it('keeps the stressed syllables and consonant clusters in English software terms', () => {
  expect(ukrainianSounds('dɪktˈeɪʃən ˈɛndʒɪn')).toBe('дикте́йшон е́нджин');
  expect(ukrainianSounds('fɹˈeɪmwɜːk')).toBe('фре́ймверк');
  expect(ukrainianSounds('juːkɹˈeɪniən')).toBe('юкре́йніан');
});
