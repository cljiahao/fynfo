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
          Shortcuts app, Automation, New Automation, Transaction (Wallet).
          Select the cards to include and choose Run Immediately.
        </li>
        <li>
          Optional: add the Use Model action (on-device) with this prompt,
          inserting the Transaction&apos;s Merchant variable where{' '}
          {'{Merchant}'} is. Output: text.
          <pre className="bg-muted mt-2 overflow-x-auto rounded-md p-3 text-xs whitespace-pre-wrap">
            {CAPTURE_SHORTCUT_PROMPT}
          </pre>
        </li>
        <li>
          Add If Merchant has any value and put the steps below inside it, so
          public transport taps, which carry no merchant, are skipped. Fares
          come in with the statement import.
        </li>
        <li>
          Add Get Contents of URL with{' '}
          <code className="break-all">
            {'https://<your Fynfo address>'}
            {API_ROUTES.CAPTURE}
          </code>
          . Method POST. Header <code>Authorization</code> ={' '}
          <code>{'Bearer <your capture key>'}</code>.
        </li>
        <li>
          Request Body JSON with two Text fields: <code>amt</code> = Amount,{' '}
          <code>merchant</code> = Merchant. Send Amount as it is. Do not strip
          the currency symbol: it may be the only sign that a tap is foreign. If
          you added Use Model, add a third field <code>cat</code> with its text.
        </li>
        <li>
          Add Get Dictionary Value for the key <code>result</code> from Contents
          of URL.
        </li>
        <li>
          Add If that value is not <code>ok</code> (or has no value), then Show
          Notification &quot;Fynfo did not save this tap&quot; followed by the
          Amount and Merchant variables, so you can see what was sent. Never add
          your capture key to it. Remove any old Open URLs action.
        </li>
      </ol>
      <p className="text-muted-foreground mt-4">
        A saved tap is silent and is filed the next time you unlock Fynfo. An
        offline tap is not retried, so the statement import stays the source of
        truth.
      </p>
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
