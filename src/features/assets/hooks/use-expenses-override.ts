'use client';

import { useState, useSyncExternalStore } from 'react';
import type { ExpensesChoice } from '../lib/planner-expenses';

export const EXPENSES_OVERRIDE_STORAGE_KEY = 'fynfo:planner-expenses-override';

// Storage can be missing or throw (private windows, blocked site data); the
// planner then just follows the 12-month average.
function readStored(): ExpensesChoice {
  try {
    const raw = window.localStorage.getItem(EXPENSES_OVERRIDE_STORAGE_KEY);
    if (raw === 'avg3') return 'avg3';
    if (raw === null || raw.trim() === '') return 'avg12';
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : 'avg12';
  } catch {
    return 'avg12';
  }
}

// Held only while storage refuses the latest choice, so every reader still sees
// what was picked.
let unsaved: { value: ExpensesChoice } | null = null;
const listeners = new Set<() => void>();

function currentChoice(): ExpensesChoice {
  return unsaved ? unsaved.value : readStored();
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

// The default is stored as no entry, and the key is shared with the own figure
// so the three choices exclude each other.
function setChoice(value: ExpensesChoice): void {
  try {
    if (value === 'avg12')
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

const serverSnapshot = (): ExpensesChoice => 'avg12';

/**
 * Which monthly expenses figure the planner follows. Every caller sees a change
 * at once. Kept per browser: an own figure is a plaintext amount, which personal
 * tables must not store.
 */
export function useExpensesChoice() {
  const choice = useSyncExternalStore(subscribe, currentChoice, serverSnapshot);
  return { choice, setChoice };
}

function setOverride(value: number | null): void {
  setChoice(value ?? 'avg12');
}

/** The user's own expenses figure, or null while an average is followed. */
export function useExpensesOverride() {
  const { choice } = useExpensesChoice();
  return {
    override: typeof choice === 'number' ? choice : null,
    setOverride,
  };
}

/**
 * The choice as it was at mount, for work that must not repeat on every
 * keystroke, such as publishing to other systems.
 */
export function useExpensesChoiceAtMount(): ExpensesChoice {
  const [choice] = useState(currentChoice);
  return choice;
}
