// Background worker: shortcuts, zoom, first run, badge (architecture 8).
import { browser } from 'wxt/browser';
import { storeFonts } from '../lib/fonts';

export default defineBackground(() => {
  // The bundled font's bytes, kept in storage for content scripts (6.2): on install and update, and
  // whenever the worker starts without them.
  browser.runtime.onInstalled.addListener(() => void storeFonts().catch(() => {}));
  void storeFonts().catch(() => {});
});
