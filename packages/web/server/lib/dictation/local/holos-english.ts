import { phonemizeWithEspeak } from './espeak-phonemizer.js';

const sounds = new Map(Object.entries({
  aɪ: 'ай', aʊ: 'ау', eɪ: 'ей', oʊ: 'оу', ɔɪ: 'ой', dʒ: 'дж', tʃ: 'ч',
  ju: 'ю', jʊ: 'ю', jə: 'я', jɛ: 'є', jɑ: 'я', jæ: 'я',
  a: 'а', ɑ: 'а', ɐ: 'а', æ: 'е', ʌ: 'а', ɔ: 'о', ɒ: 'о', o: 'о',
  ɛ: 'е', e: 'е', ə: 'е', ɜ: 'ер', ɚ: 'ер', ɝ: 'ер', ɪ: 'и', ᵻ: 'и', i: 'і', u: 'у', ʊ: 'у',
  b: 'б', d: 'д', f: 'ф', ɡ: 'ґ', g: 'ґ', h: 'х', j: 'й', k: 'к', l: 'л', ɫ: 'л',
  m: 'м', n: 'н', ŋ: 'нґ', p: 'п', ɹ: 'р', r: 'р', ɾ: 'т', s: 'с', t: 'т', v: 'в',
  w: 'в', z: 'з', ʃ: 'ш', ʒ: 'ж', θ: 'с', ð: 'з', ' ': ' ',
}));

export function ukrainianSounds(phones: string) {
  const sequence = phones.replaceAll('ː', '').replaceAll('ˌ', '').replaceAll('ŋɡ', 'ŋ')
    .replaceAll('jˈ', 'ˈj').replaceAll('iən', 'iɑn').replaceAll('ʃən', 'ʃɔn')
    .replace(/(^| )(ˈ?)ɪ/g, '$1$2i');
  let result = '';
  let stressed = false;
  for (let i = 0; i < sequence.length; i++) {
    const sound = sequence.charAt(i);
    if (sound === 'ˈ') {
      stressed = true;
      continue;
    }
    const pair = i + 1 < sequence.length ? sounds.get(sequence.slice(i, i + 2)) : undefined;
    if (pair) i++;
    const letters = pair ?? sounds.get(sound) ?? '';
    if (stressed && /^[аеєиіїоуюя]/u.test(letters)) {
      result += letters[0] + '\u0301' + letters.slice(1);
      stressed = false;
    } else {
      result += letters;
    }
  }
  return result;
}

export function pronounceEnglish(text: string) {
  return text.replace(/[a-z]+(?:['’][a-z]+)*/gi, word => {
    const phones = phonemizeWithEspeak(word, 'en-us').map(part => String.fromCodePoint(...part)).join(' ');
    return ukrainianSounds(phones);
  });
}
