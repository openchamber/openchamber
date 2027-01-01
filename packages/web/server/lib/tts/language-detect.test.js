import { describe, expect, it } from 'vitest';
import { detectTextLanguage, languageOfLocale, pickVoiceForLanguage } from './language-detect.js';

describe('detectTextLanguage', () => {
  it.each([
    ['te', 'సమస్యను గుర్తించాను. ఫైల్ తెరవాలా?'],
    ['en', 'The build is green and the tests pass, so you can merge this now.'],
    ['uk', 'Привіт! Це тестове повідомлення, і воно написане українською мовою.'],
    ['uk', 'Тестуємо Dictation Engine, framework і Ukrainian.'],
    ['uk', 'Він читає Dictation Engine.'],
    ['en', 'The English translation of “Він читає” is “He reads”.'],
    ['ru', 'Привет! Это тестовое сообщение, и оно написано на русском языке.'],
    ['ru', 'Да, на сервере всё готово.'],
    ['bg', 'Това е готово и вече може да го видите.'],
    ['da', 'Jeg har fundet fejlen og kan rette den.'],
    ['et', 'Kas see on nüüd valmis?'],
    ['fi', 'Tämä on nyt valmis ja voit jatkaa.'],
    ['hr', 'Želiš li da provjerim što nije u redu?'],
    ['hu', 'Ez egy új változat és már kész.'],
    ['id', 'Saya sudah memeriksa ini dan tidak ada masalah.'],
    ['lt', 'Tai yra nauja versija ir jau galite tęsti.'],
    ['lv', 'Vai tas ir gatavs un var turpināt?'],
    ['ro', 'Am verificat și acum este gata.'],
    ['sk', 'Tento súbor je už pripravený pre vás.'],
    ['sl', 'Zdaj lahko odprem datoteko ali pa jo shranim.'],
    ['vi', 'Tôi đã kiểm tra và bạn có thể tiếp tục.'],
    ['de', 'Die Änderung ist fertig und die Tests laufen ohne Fehler durch.'],
    ['fr', 'La modification est prête et les tests passent sans erreur.'],
    ['es', 'El cambio está listo y las pruebas pasan sin errores.'],
    ['it', 'La modifica è pronta e i test passano senza errori.'],
    ['pt', 'A alteração está pronta e os testes passam sem erros, você pode continuar.'],
    ['pl', 'Zmiana jest gotowa i testy przechodzą bez błędów.'],
    ['nl', 'De wijziging is klaar en de tests slagen zonder fouten.'],
    ['cs', 'Změna je hotová a testy procházejí bez chyb.'],
    ['tr', 'Değişiklik hazır ve testler hatasız geçiyor.'],
    ['sv', 'Ändringen är klar och testerna går igenom utan fel.'],
    ['zh', '修改已经完成，所有测试都通过了。'],
    ['ja', '変更が完了し、すべてのテストに合格しました。'],
    ['ko', '변경이 완료되었고 모든 테스트를 통과했습니다.'],
  ])('detects %s', (language, text) => {
    expect(detectTextLanguage(text).language).toBe(language);
  });

  it.each([
    ['uk', 'Готово. Запушено.'],
    ['uk', 'Все ок'],
    ['uk', 'Добре, давай так зробимо'],
    ['ru', 'Хорошо, давай так и сделаем'],
    ['ru', 'Готово, всё запушено.'],
  ])('tells short %s phrases apart by letters', (language, text) => {
    expect(detectTextLanguage(text).language).toBe(language);
  });

  it('keeps a Chinese or Japanese voice for a short sentence made mostly of acronyms', () => {
    expect(detectTextLanguage('使用 OpenAI API。').language).toBe('zh');
    expect(detectTextLanguage('OpenAI API を使用').language).toBe('ja');
    expect(detectTextLanguage('The API name 使用 means use here').language).toBe('en');
  });

  it('falls back to English for text without letters', () => {
    expect(detectTextLanguage('1234 ... !!!').language).toBe('en');
    expect(detectTextLanguage('').language).toBe('en');
  });

  it('does not let a single quoted foreign word flip an English paragraph', () => {
    const text = 'The façade of the building is the part that you see from the street, and it is not the same as the interior.';
    expect(detectTextLanguage(text).language).toBe('en');
  });
});

describe('pickVoiceForLanguage', () => {
  const voices = [
    { name: 'Samantha', locale: 'en_US' },
    { name: 'Daniel', locale: 'en_GB' },
    { name: 'Lesya', locale: 'uk_UA' },
    { name: 'Lesya (Enhanced)', locale: 'uk_UA' },
    { name: 'Milena', locale: 'ru_RU' },
    { name: 'Anna', locale: 'de_DE' },
  ];

  it('prefers the enhanced variant of a matching voice', () => {
    expect(pickVoiceForLanguage('uk', voices)).toBe('Lesya (Enhanced)');
  });

  it('prefers the primary locale of a language', () => {
    expect(pickVoiceForLanguage('en', voices)).toBe('Samantha');
  });

  it('returns null when no voice speaks the language', () => {
    expect(pickVoiceForLanguage('ja', voices)).toBeNull();
  });
});

describe('languageOfLocale', () => {
  it('reads the language subtag', () => {
    expect(languageOfLocale('uk_UA')).toBe('uk');
    expect(languageOfLocale('en-GB')).toBe('en');
    expect(languageOfLocale(null)).toBeNull();
  });
});
