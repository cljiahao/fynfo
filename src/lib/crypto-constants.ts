/**
 * Shared crypto parameters used by both server (`@/lib/keystore`) and client
 * (`@/lib/client-crypto`) so derivation stays in lock-step across both sides.
 */

// v2 PBKDF2: OWASP 2025 minimum / FIPS-140 recommended for SHA-256.
// Per-user salt = Supabase user id.
export const V2_ITERATIONS = 600000;

// 256 bits for AES-256
export const KEY_LEN_BYTES = 32;
export const PBKDF2_DIGEST = 'sha256';

// Backup files are sealed under a user passphrase, independent of the vault
// DEK, so a backup stays readable after a PIN reset.
export const BACKUP_ITERATIONS = V2_ITERATIONS;
// Upper bound so a hostile file cannot stall the browser with a huge KDF cost.
export const BACKUP_MAX_ITERATIONS = 10_000_000;
export const BACKUP_SALT_BYTES = 16;
export const BACKUP_IV_BYTES = 12;

// AES-GCM AAD prefix for the capture private key wrapped under the DEK.
export const CAPTURE_KEY_WRAP_LABEL = 'fynfo-capture-key-v1';
