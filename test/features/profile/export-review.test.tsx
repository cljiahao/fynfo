// @vitest-environment jsdom
import { ExportReview } from '@/features/profile/components/export-review';
import { sealBackup } from '@/features/profile/lib/backup-envelope';
import type { ExportEnvelope } from '@/features/profile/lib/export-data';
import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const restore = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@/features/profile/actions/restore-actions', () => ({
  restorePersonalData: restore.run,
}));

const PASS = 'correct horse battery';
const fixture = readFileSync(
  resolve('docs/audit/pdf-import-fixtures/export-v3-synthetic.json'),
  'utf8'
);
let sealed: string;
beforeAll(async () => {
  sealed = await sealBackup(JSON.parse(fixture) as ExportEnvelope, PASS);
});
beforeEach(() => restore.run.mockReset());
afterEach(cleanup);

function fileWith(read: () => Promise<string>, size = 1000) {
  const file = new File([''], 'backup.fynfo');
  Object.defineProperty(file, 'size', { value: size });
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new TextEncoder().encode(await read()).buffer,
  });
  return file;
}
function choose(file: File) {
  fireEvent.change(screen.getByLabelText('Fynfo backup file'), {
    target: { files: [file] },
  });
}
async function unlock(passphrase = PASS) {
  fireEvent.change(await screen.findByLabelText('Passphrase'), {
    target: { value: passphrase },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Open backup' }));
}

it('opens a sealed file with its passphrase and summarizes without writing', async () => {
  render(<ExportReview />);
  choose(fileWith(async () => sealed));
  await unlock();
  expect(
    await screen.findByText(
      'Supported format, version 3. No records were changed.',
      {},
      { timeout: 15000 }
    )
  ).toBeVisible();
  expect(screen.getByText('Saved planning scenarios')).toBeVisible();
  expect(screen.getByText(/versions 1–6/i)).toBeVisible();
  expect(screen.queryByText('Synthetic market')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /restore/i })
  ).not.toBeInTheDocument();
  expect(restore.run).not.toHaveBeenCalled();
});

it('shows one opaque message for a wrong passphrase', async () => {
  render(<ExportReview />);
  choose(fileWith(async () => sealed));
  await unlock('definitely the wrong one');
  expect(
    await screen.findByText(
      /Could not decrypt the backup/,
      {},
      { timeout: 15000 }
    )
  ).toBeVisible();
  expect(screen.queryByText(/Supported format/)).not.toBeInTheDocument();
});

it('rejects a plaintext JSON export as not a backup file', async () => {
  render(<ExportReview />);
  choose(fileWith(async () => fixture));
  await unlock();
  expect(await screen.findByText(/not a Fynfo backup file/)).toBeVisible();
});

it('reports a tampered file opaquely', async () => {
  const file = JSON.parse(sealed) as { ct: string };
  file.ct = `AAAA${file.ct.slice(4)}`;
  render(<ExportReview />);
  choose(fileWith(async () => JSON.stringify(file)));
  await unlock();
  expect(
    await screen.findByText(
      /Could not decrypt the backup/,
      {},
      { timeout: 15000 }
    )
  ).toBeVisible();
});

it('shows a friendly error when the decrypted payload is not an export', async () => {
  const bad = await sealBackup(
    { version: 6, app: 'fynfo', exportedAt: 'x', data: {} } as never,
    PASS
  );
  render(<ExportReview />);
  choose(fileWith(async () => bad));
  await unlock();
  expect(
    await screen.findByText(/no records were changed/, {}, { timeout: 15000 })
  ).toBeVisible();
}, 30000);

it('restores only after an explicit confirmation', async () => {
  restore.run.mockResolvedValue({ status: 'restored', counts: {} });
  const onRestored = vi.fn();
  render(<ExportReview restore onRestored={onRestored} />);
  choose(fileWith(async () => sealed));
  await unlock();
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'Restore this backup' },
      { timeout: 15000 }
    )
  );
  expect(restore.run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
  await waitFor(() => expect(restore.run).toHaveBeenCalledOnce());
  expect(restore.run.mock.calls[0][0]).toMatchObject({
    version: 3,
    app: 'fynfo',
  });
  expect(await screen.findByText(/Backup restored/)).toBeVisible();
  expect(onRestored).toHaveBeenCalledOnce();
});

it.each([
  ['not_empty', /only works into an empty vault/],
  ['failed', /Restore failed and nothing was changed/],
  ['locked', /Unlock your vault/],
] as const)(
  'maps a %s restore outcome to a friendly message',
  async (status, text) => {
    restore.run.mockResolvedValue({ status });
    render(<ExportReview restore />);
    choose(fileWith(async () => sealed));
    await unlock();
    fireEvent.click(
      await screen.findByRole(
        'button',
        { name: 'Restore this backup' },
        { timeout: 15000 }
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }));
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  }
);

it('clears the summary and returns keyboard focus to selection', async () => {
  render(<ExportReview />);
  choose(fileWith(async () => sealed));
  await unlock();
  await screen.findByText(/Supported format/, {}, { timeout: 15000 });
  fireEvent.click(screen.getByRole('button', { name: 'Clear review' }));
  expect(screen.queryByText(/Supported format/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Fynfo backup file')).toHaveFocus();
});

it('rejects an oversized file before reading', () => {
  const read = vi.fn(async () => sealed);
  render(<ExportReview />);
  choose(fileWith(read, 2 * 1024 * 1024 + 1));
  expect(screen.getByText(/larger than the 2 MiB/)).toBeVisible();
  expect(read).not.toHaveBeenCalled();
});

it('reports opaque read failures without leaking the cause', async () => {
  render(<ExportReview />);
  choose(
    fileWith(async () => {
      throw new Error('SYNTHETIC-PRIVATE-DIAGNOSTIC');
    })
  );
  expect(await screen.findByText(/file could not be read/)).toBeVisible();
  expect(screen.queryByText(/SYNTHETIC-PRIVATE/)).not.toBeInTheDocument();
});

it('discards a late file read after clear', async () => {
  let resolveRead!: (content: string) => void;
  const pending = new Promise<string>((resolvePromise) => {
    resolveRead = resolvePromise;
  });
  render(<ExportReview />);
  choose(fileWith(() => pending));
  fireEvent.click(screen.getByRole('button', { name: 'Clear review' }));
  await act(async () => {
    resolveRead(sealed);
    await pending;
  });
  expect(screen.queryByLabelText('Passphrase')).not.toBeInTheDocument();
});
