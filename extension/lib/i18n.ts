// Text shown to users comes from the browser's i18n files, English only in v1 (architecture 13).
// Keys are checked against the English file, so a missing message fails the typecheck.
import { browser } from 'wxt/browser';

export type MessageKey = keyof typeof import('../public/_locales/en/messages.json');

/** The message for key in the browser's language, with $1, $2... filled from values. */
export const t = (key: MessageKey, ...values: string[]): string => browser.i18n.getMessage(key, values);

/** A number in the browser's language, such as 1.5 or 1,5. */
export const formatNumber = (value: number): string => new Intl.NumberFormat(browser.i18n.getUILanguage()).format(value);
