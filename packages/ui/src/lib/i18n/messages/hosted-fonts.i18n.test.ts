import { expect, test } from 'bun:test';
import { hostedFontsI18n } from './hosted-fonts.i18n';

test('server font messages are translated and keep their placeholders', () => {
  const english = hostedFontsI18n.en;
  for (const [locale, dictionary] of Object.entries(hostedFontsI18n)) {
    expect(dictionary['settings.openchamber.visual.hostedFonts.uploadingProgress']).toContain('{progress}');
    if (locale !== 'en') {
      expect(dictionary['settings.openchamber.visual.hostedFonts.title']).not.toBe(english['settings.openchamber.visual.hostedFonts.title']);
      expect(dictionary['settings.openchamber.visual.hostedFonts.upload']).not.toBe(english['settings.openchamber.visual.hostedFonts.upload']);
    }
  }
});
