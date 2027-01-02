import {
  API_ROUTES,
  APPLE_PAY_SETUP_HREF,
  PAGE_ROUTES,
} from '@/lib/constants/routes';
import Link from 'next/link';
import { CAPTURE_SHORTCUT_INSTALL_URL } from '../constants';
import { CAPTURE_SHORTCUT_PROMPT, isCaptureInstallUrl } from '../lib/capture';
import { CaptureCopyLink } from './capture-copy-link';

export function CaptureShortcutHelp({
  installUrl = CAPTURE_SHORTCUT_INSTALL_URL,
  defaultOpen = false,
  keyCardAbove = false,
}: {
  installUrl?: string;
  defaultOpen?: boolean;
  keyCardAbove?: boolean;
}) {
  const safeInstallUrl = isCaptureInstallUrl(installUrl) ? installUrl : null;
  return (
    <details
      open={defaultOpen}
      className="bg-card max-w-2xl rounded-xl border p-5 text-sm"
    >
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
          then paste your capture key once into its Authorization header, after{' '}
          <code>Bearer </code>. The link never contains a key. The steps below
          are the manual alternative.
        </p>
      )}
      <ol className="mt-4 list-decimal space-y-3 pl-5">
        <li>
          {keyCardAbove ? (
            'Create a key with the key card above'
          ) : (
            <>
              Create a key in{' '}
              <Link
                href={APPLE_PAY_SETUP_HREF}
                className="text-primary underline underline-offset-4"
              >
                Apple Pay setup
              </Link>
            </>
          )}{' '}
          and copy it. It is shown only once.
        </li>
        <li>
          Create a shortcut, tap Edit, then Automation, and choose Transaction.
          The first block reads &quot;When Any Card is tapped&quot;: tap
          &quot;Any Card&quot; to pick cards. In the arrow beside it, keep
          Automation on. Notify can stay off.
        </li>
        <li>
          To run without asking, go to Edit, Info, Privacy and turn on
          &quot;Allow Running When Locked&quot; (Apple&apos;s wording). Check
          this first if taps are not saved while the phone is locked. Set any
          action that still asks to run automatically.
        </li>
        <li>
          Add If Merchant has any value. Keep steps 5 to 10 inside it, before
          its End If. Pick Merchant, not Amount: Fynfo rejects a tap with no
          merchant, such as public transport. Fares come in with the statement
          import.
        </li>
        <li>
          Optional: add Use Model (On-Device) with this prompt, inserting the
          Merchant variable where {'{Merchant}'} is. Output: text. It needs an
          iPhone 15 Pro, 15 Pro Max, or iPhone 16 or later, with Apple
          Intelligence on. It has not been tested with the phone locked.
          <pre className="bg-muted mt-2 overflow-x-auto rounded-md p-3 text-xs whitespace-pre-wrap">
            {CAPTURE_SHORTCUT_PROMPT}
          </pre>
        </li>
        <li>
          Add Get Contents of URL (it reads &quot;Get contents of&quot;) with{' '}
          <code className="break-all">
            {'https://<your Fynfo address>'}
            {API_ROUTES.CAPTURE}
          </code>
          . In its arrow, set Method to POST, then under Headers tap &quot;Add
          new header&quot;: <code>Authorization</code> ={' '}
          <code>{'Bearer <your capture key>'}</code>.
        </li>
        <li>
          Set Request Body to JSON and use &quot;Add new field&quot; for two
          Text fields: <code>amt</code> = Amount, <code>merchant</code> =
          Merchant. Do not strip the currency symbol: it may be the only sign
          that a tap is foreign. With Use Model, add <code>cat</code> with its
          text.
        </li>
        <li>
          Add Get Dictionary Value for <code>result</code>. It reads &quot;Get
          Value for result in Contents of URL&quot;.
        </li>
        <li>
          Add a Text action holding Dictionary Value, so that the next step can
          compare it as text.
        </li>
        <li>
          Add If Text is not <code>ok</code>, then Show Notification &quot;Fynfo
          did not save this tap&quot; with the Amount and Merchant variables.
          Never add your capture key to it. This check stays inside the Merchant
          If: outside it, a skipped tap leaves Text empty and can show a false
          alert. Remove any old Open URLs action.
        </li>
      </ol>
      <div className="text-muted-foreground mt-4 space-y-2">
        <p>
          A saved tap is silent and is filed the next time you unlock Fynfo. An
          offline tap is not retried, so the statement import stays the source
          of truth.
        </p>
        <p>
          To test, make a small purchase, then unlock Fynfo. The play button has
          no tap to read from. If taps fail on mobile data, try checking
          Settings, Apps, Wallet, Mobile Data.
        </p>
        <p>
          On iOS 26 and earlier: Shortcuts app, Automation tab, New Automation,
          Transaction (may show as &quot;Wallet&quot;), Run Immediately.
        </p>
        <p>If your automation already works, you do not need to redo it.</p>
      </div>
      <details className="mt-4">
        <summary className="cursor-pointer font-medium">
          Old link method (fallback)
        </summary>
        <p className="text-muted-foreground mt-2">
          Use this only if the background Shortcut does not work. Do not run
          both automations.
        </p>
        <ol className="mt-3 list-decimal space-y-3 pl-5">
          <li>
            Add one Text action and paste your link. Replace each{' '}
            <code>&lt;...&gt;</code> part with the matching Transaction
            variable. If you use the category prompt, append{' '}
            <code>&amp;cat=</code> and its result.
            <CaptureCopyLink />
          </li>
          <li>Add an Open URLs action with that text.</li>
          <li>
            After a tap, Safari opens Fynfo. Unlock with your PIN if asked.
            Singapore dollar taps save on their own with an Undo; a foreign
            currency tap asks for the SGD amount.
          </li>
        </ol>
        <Link
          href={PAGE_ROUTES.EXPENSE_CAPTURE}
          className="text-primary mt-3 inline-block underline underline-offset-4"
        >
          Open capture page
        </Link>
      </details>
    </details>
  );
}
