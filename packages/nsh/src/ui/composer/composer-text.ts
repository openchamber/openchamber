import { chatText } from "../root-size";
import { COMPOSER_FONT_SIZE, COMPOSER_LINE_HEIGHT, PHONE_COMPOSER_LINE_HEIGHT } from "./composer-model";

export const composerLineHeight = (mobile?: boolean): number => (mobile ? PHONE_COMPOSER_LINE_HEIGHT : chatText(COMPOSER_LINE_HEIGHT));
export const chipFontSize = (mobile?: boolean): number => (mobile ? COMPOSER_FONT_SIZE : chatText(COMPOSER_FONT_SIZE));
