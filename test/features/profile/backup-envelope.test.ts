import {
  BackupError,
  backupFileName,
  openBackup,
  passphraseStrength,
  sealBackup,
} from '@/features/profile/lib/backup-envelope';
import type { ExportEnvelope } from '@/features/profile/lib/export-data';
import { describe, expect, it } from 'vitest';

const data = {
  version: 5,
  app: 'fynfo',
  exportedAt: '2026-12-01T00:00:00.000Z',
  data: { secretMarker: 'LEDGER-123' },
} as unknown as ExportEnvelope;
const pass = 'correct horse battery';

function tamper(text: string, edit: (f: Record<string, unknown>) => void) {
  const f = JSON.parse(text) as Record<string, unknown>;
  edit(f);
  return JSON.stringify(f);
}

function flip(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  bytes[0] ^= 1;
  let out = '';
  for (const b of bytes) out += String.fromCharCode(b);
  return btoa(out);
}

describe('backup envelope', () => {
  it('round trips and hides plaintext', async () => {
    const text = await sealBackup(data, pass);
    expect(text).not.toContain('LEDGER-123');
    expect(await openBackup(text, pass)).toEqual(data);
  });

  it('rejects a wrong passphrase', async () => {
    const text = await sealBackup(data, pass);
    await expect(openBackup(text, 'wrong passphrase!!')).rejects.toMatchObject({
      code: 'decrypt',
    });
  });

  it.each([
    ['ct', (f: Record<string, unknown>) => (f.ct = flip(f.ct as string))],
    [
      'iv',
      (f: Record<string, unknown>) => {
        const c = f.cipher as { iv: string };
        c.iv = flip(c.iv);
      },
    ],
  ])('rejects tampered %s', async (_n, edit) => {
    const text = tamper(await sealBackup(data, pass), edit);
    await expect(openBackup(text, pass)).rejects.toBeInstanceOf(BackupError);
  });

  it('refuses unknown versions and foreign files', async () => {
    const text = await sealBackup(data, pass);
    await expect(
      openBackup(
        tamper(text, (f) => (f.v = 2)),
        pass
      )
    ).rejects.toMatchObject({ code: 'unsupported-version' });
    await expect(
      openBackup(
        tamper(text, (f) => (f.app = 'other')),
        pass
      )
    ).rejects.toMatchObject({ code: 'invalid-file' });
    await expect(openBackup('not json', pass)).rejects.toMatchObject({
      code: 'invalid-file',
    });
  });

  it('rejects a tampered aad as an invalid file', async () => {
    const text = tamper(await sealBackup(data, pass), (f) => {
      f.aad = 'fynfo-backup-v2';
    });
    await expect(openBackup(text, pass)).rejects.toMatchObject({
      code: 'invalid-file',
    });
  });

  it('rejects out-of-range iteration counts', async () => {
    const sealed = await sealBackup(data, pass);
    for (const iter of [10_000_001, 600000.5, '600000']) {
      const text = tamper(sealed, (f) => {
        (f.kdf as { iter: unknown }).iter = iter;
      });
      await expect(openBackup(text, pass)).rejects.toMatchObject({
        code: 'invalid-file',
      });
    }
  });

  it('treats composed and decomposed passphrases as equal', async () => {
    const text = await sealBackup(data, 'café au lait 123');
    expect(await openBackup(text, 'café au lait 123')).toEqual(data);
  });

  it('round trips a payload of at least 5 MB', async () => {
    const big = {
      ...data,
      data: { blob: 'x'.repeat(5 * 1024 * 1024) },
    } as unknown as ExportEnvelope;
    const text = await sealBackup(big, pass);
    expect(await openBackup(text, pass)).toEqual(big);
  }, 60000);

  it('refuses a downgraded KDF iteration count', async () => {
    const text = tamper(await sealBackup(data, pass), (f) => {
      (f.kdf as { iter: number }).iter = 1;
    });
    await expect(openBackup(text, pass)).rejects.toMatchObject({
      code: 'invalid-file',
    });
  });

  it('uses a fresh salt and iv per seal', async () => {
    const a = JSON.parse(await sealBackup(data, pass));
    const b = JSON.parse(await sealBackup(data, pass));
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.cipher.iv).not.toBe(b.cipher.iv);
    expect(a.ct).not.toBe(b.ct);
  });

  it('names the file with the .fynfo extension', () => {
    expect(backupFileName(new Date('2026-12-01T10:00:00Z'))).toBe(
      'fynfo-backup-2026-12-01.fynfo'
    );
  });

  it('scores strength by length and variety', () => {
    expect(passphraseStrength('')).toBe(0);
    expect(passphraseStrength('short')).toBe(0);
    expect(passphraseStrength('Abcdefghij1!xyz0123456')).toBe(4);
  });
});
