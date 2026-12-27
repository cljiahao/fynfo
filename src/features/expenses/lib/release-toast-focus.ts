/**
 * Call from a toast action that moves focus. Sonner puts focus back where it was
 * whenever focus later leaves the toast, so leave it first and let that happen
 * before the new target takes focus.
 */
export function releaseToastFocus(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.closest('[data-sonner-toaster]'))
    active.blur();
}
