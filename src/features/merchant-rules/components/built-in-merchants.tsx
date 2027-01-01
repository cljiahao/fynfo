'use client';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { SectionHeader } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { EXPENSE_TYPE_LABELS, type ExpenseType } from '@/lib/expense-types';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import { BUILT_IN_MERCHANTS } from '../lib/built-in-merchants';

const GROUPS = new Map<ExpenseType, string[]>();
for (const { name, category } of BUILT_IN_MERCHANTS) {
  const names = GROUPS.get(category);
  if (names) names.push(name);
  else GROUPS.set(category, [name]);
}

/** The switch for the built-in list, and the merchants it holds. */
export function BuiltInMerchants({
  rulebook,
}: {
  rulebook: ReturnType<typeof useMerchantRulebook>;
}) {
  const { hidden } = useAmountVisibility();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [settled, setSettled] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  const checkboxRef = useRef<HTMLButtonElement>(null);
  const saving = useRef(false);

  // Disabling the checkbox for the save can drop focus to the body.
  useLayoutEffect(() => {
    if (!settled) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const checkbox = checkboxRef.current;
    (checkbox?.disabled ? sectionRef.current : checkbox)?.focus();
  }, [settled]);

  async function change(on: boolean) {
    if (saving.current || !rulebook.canEdit) return;
    saving.current = true;
    // The hook reports the outcome in the rule list's status line.
    await rulebook.save(rulebook.rules, undefined, on);
    saving.current = false;
    setSettled((count) => count + 1);
  }

  if (hidden) return null;

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby={`${id}-heading`}
      className="space-y-2"
    >
      <SectionHeader
        id={`${id}-heading`}
        level="subsection"
        title="Built-in merchants"
      />
      <div>
        <label
          htmlFor={`${id}-use`}
          className="flex min-h-11 items-center gap-2 text-sm"
        >
          <Checkbox
            ref={checkboxRef}
            id={`${id}-use`}
            aria-describedby={`${id}-help`}
            // Unticked until the stored choice is known. Not 'indeterminate':
            // the shared checkbox draws a tick for that too.
            checked={rulebook.hasRead && rulebook.builtInMerchants}
            disabled={!rulebook.canEdit}
            onCheckedChange={(on) => void change(on === true)}
          />
          Use the built-in list
        </label>
        <p id={`${id}-help`} className="text-muted-foreground pl-6 text-sm">
          Sets a category for well-known Singapore merchants when your rules and
          past expenses have none.
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        className="min-h-11"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight
          aria-hidden
          className={cn('size-4', open && 'rotate-90')}
        />
        See the list ({BUILT_IN_MERCHANTS.length})
      </Button>
      {open && (
        <div id={`${id}-list`} className="space-y-3 text-sm">
          {[...GROUPS].map(([category, names]) => (
            <div key={category}>
              <h4 className="font-medium">{EXPENSE_TYPE_LABELS[category]}</h4>
              <ul className="text-muted-foreground break-words">
                {names.map((name) => (
                  <li
                    key={name}
                    className="inline after:content-[',_'] last:after:content-none"
                  >
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
