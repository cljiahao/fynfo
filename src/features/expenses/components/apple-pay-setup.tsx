import { CaptureShortcutHelp } from './capture-shortcut-help';

/** The steps shown under the key card in the Apple Pay setup sheet. */
export function ApplePaySetup() {
  return <CaptureShortcutHelp defaultOpen keyCardAbove />;
}
