import { CAPTURE_SHORTCUT_INSTALL_URL } from '../constants';
import { CAPTURE_SHORTCUT_PROMPT, isCaptureInstallUrl } from '../lib/capture';
import { CaptureCopyLink } from './capture-copy-link';

export function CaptureShortcutHelp({
  installUrl = CAPTURE_SHORTCUT_INSTALL_URL,
}: {
  installUrl?: string;
}) {
  const safeInstallUrl = isCaptureInstallUrl(installUrl) ? installUrl : null;
  return (
    <details className="bg-card max-w-2xl rounded-xl border p-5 text-sm">
      <summary className="cursor-pointer font-medium">
        Set up the Apple Pay Shortcut
      </summary>
      {safeInstallUrl && (
        <p className="mt-4">
          <a
            href={safeInstallUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary font-medium underline underline-offset-4"
          >
            Install Shortcut
          </a>{' '}
          then edit the Fynfo address in its first Text action. The steps below
          are the manual alternative.
        </p>
      )}
      <ol className="mt-4 list-decimal space-y-3 pl-5">
        <li>
          Shortcuts app, Automation, New Automation, Transaction (Wallet).
          Select the cards to include and choose Run Immediately.
        </li>
        <li>
          Optional: add the Use Model action (on-device) with this prompt,
          inserting the Transaction&apos;s Merchant variable where{' '}
          {'{Merchant}'} is. Output: text. Without it, Fynfo uses the category
          of your past expenses at the same merchant. If you add it, append{' '}
          <code>&amp;cat=</code> and the result to the link below.
          <pre className="bg-muted mt-2 overflow-x-auto rounded-md p-3 text-xs whitespace-pre-wrap">
            {CAPTURE_SHORTCUT_PROMPT}
          </pre>
        </li>
        <li>
          Add one Text action and paste your link. Replace each{' '}
          <code>&lt;...&gt;</code> part with the matching Transaction variable.
          No URL Encode or date action is needed; a link with{' '}
          <code>&amp;at=</code> still works.
          <CaptureCopyLink />
        </li>
        <li>Add an Open URLs action with that text.</li>
        <li>
          After a tap, Safari opens Fynfo. Unlock with your PIN if asked.
          Singapore dollar taps save on their own and show Saved with an Undo
          for a few seconds. Tap Undo if the category is wrong, then fix it in
          Expenses. A foreign currency tap asks you to enter the amount in SGD
          and tap Save.
        </li>
        <li>
          Known limits: automations occasionally do not fire, and a tap while
          offline opens a page that cannot load. If the page loads but the save
          fails, the capture waits under Pending captures on this device. The
          statement import stays the source of truth, so a missed tap is just a
          normal review row.
        </li>
      </ol>
    </details>
  );
}
