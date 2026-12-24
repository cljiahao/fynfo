'use client';

import { useState, useSyncExternalStore } from 'react';

export const EXPENSES_OVERRIDE_STORAGE_KEY = 'fynfo:planner-expenses-override';

// Storage can be missing or throw (private windows, blocked site data); the
// planner then just follows the average.
function readStored(): number | null {
  try {
    const raw = window.localStorage.getItem(EXPENSES_OVERRIDE_STORAGE_KEY);
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

// Held only while storage refuses the latest figure, so every reader still sees
// what was typed.
let unsaved: { value: number | null } | null = null;
const listeners = new Set<() => void>();

function currentOverride(): number | null {
  return unsaved ? unsaved.value : readStored();
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function setOverride(value: number | null): void {
  try {
    if (value === null)
      window.localStorage.removeItem(EXPENSES_OVERRIDE_STORAGE_KEY);
    else window.localStorage.setItem(EXPENSES_OVERRIDE_STORAGE_KEY, `${value}`);
    unsaved = null;
  } catch {
    unsaved = { value };
  }
  notify();
}

// Fires for writes made by other tabs; a null key means storage was cleared.
function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== EXPENSES_OVERRIDE_STORAGE_KEY) return;
  unsaved = null;
  notify();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

const serverSnapshot = () => null;

/**
 * The user's own expenses figure, or null while the planner should follow the
 * recent average. Every caller sees a change at once. Kept per browser: it is a
 * plaintext amount, which personal tables must not store.
 */
export function useExpensesOverride() {
  const override = useSyncExternalStore(
    subscribe,
    currentOverride,
    serverSnapshot
  );
  return { override, setOverride };
}

/**
 * The figure as it was at mount, for work that must not repeat on every
 * keystroke, such as publishing to other systems.
 */
export function useExpensesOverrideAtMount(): number | null {
  const [override] = useState(currentOverride);
  return override;
}
