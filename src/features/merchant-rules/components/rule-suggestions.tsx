'use client';

import { Button } from '@/components/ui/button';
import { SectionHeader } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { SPENDING_RULES_HREF } from '@/lib/constants/routes';
import { localToday } from '@/lib/dates';
import { EXPENSE_TYPE_LABELS } from '@/lib/expense-types';
import Link from 'next/link';
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from 'react';
import { MERCHANT_RULE_LIMITS } from '../constants';
import { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import { addableRules } from '../lib/addable-rules';
import {
  suggestRules,
  type RuleSuggestion,
  type SuggestionExpense,
} from '../lib/suggest-rules';
import { ruleLabel } from '../lib/upgrade-rulebook';
import type { MerchantRule } from '../types';

type Rulebook = ReturnType<typeof useMerchantRulebook>;

const NO_RULES: MerchantRule[] = [];

function useSuggestions(
  rulebook: Rulebook,
  expenses: readonly SuggestionExpense[]
) {
  const { hidden } = useAmountVisibility();
  const [today] = useState(() => localToday());
  // Without a read, an empty list would suggest what is already covered.
  // A rejected first save leaves no book, but its list was read and was empty.
  const known =
    rulebook.book !== null ||
    !['idle', 'loading', 'error'].includes(rulebook.stage);
  const rules = rulebook.book?.payload.rules;
  const dismissed = rulebook.book?.payload.dismissed;
  const { builtInMerchants } = rulebook;
  const suggestions = useMemo(
    () =>
      hidden || !known
        ? []
        : suggestRules(
            expenses,
            rules ?? [],
            today,
            dismissed,
            builtInMerchants
          ),
    [hidden, known, expenses, rules, today, dismissed, builtInMerchants]
  );
  return { suggestions, rules: rules ?? NO_RULES };
}

function toRule({ text, category }: RuleSuggestion): MerchantRule {
  return {
    id: crypto.randomUUID(),
    label: ruleLabel(text),
    enabled: true,
    matchMode: 'name_start',
    matchTexts: [text],
    bank: null,
    displayName: null,
    category,
  };
}

/** Rules worth adding, offered above the saved ones. */
export function RuleSuggestions({
  rulebook,
  expenses,
  fallbackRef,
  onEdit,
}: {
  rulebook: Rulebook;
  expenses: readonly SuggestionExpense[];
  /** Takes focus once the last suggestion is gone. */
  fallbackRef: RefObject<HTMLElement | null>;
  onEdit: (rule: MerchantRule) => void;
}) {
  const { suggestions, rules } = useSuggestions(rulebook, expenses);
  const fullId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  const saving = useRef(false);
  const [settled, setSettled] = useState(0);
  const [refused, setRefused] = useState(false);
  const full = rules.length >= MERCHANT_RULE_LIMITS.rules;
  // With no room for a new rule, Edit is only of use where one can be added to.
  const addable = useMemo(
    () =>
      new Set(
        full
          ? suggestions
              .filter(
                ({ text, category }) =>
                  addableRules(
                    { matchTexts: [text], category },
                    rules,
                    expenses
                  ).length > 0
              )
              .map(({ text }) => text)
          : []
      ),
    [full, suggestions, rules, expenses]
  );

  // The pressed button is disabled or gone by now, which drops focus to the body.
  useLayoutEffect(() => {
    if (!settled) return;
    const active = document.activeElement;
    if (
      active &&
      active !== document.body &&
      !fallbackRef.current?.contains(active)
    )
      return;
    (sectionRef.current ?? fallbackRef.current)?.focus();
  }, [settled, fallbackRef]);

  async function save(next: MerchantRule[], dismissed?: string[]) {
    if (saving.current || !rulebook.canEdit) return;
    saving.current = true;
    setRefused(false);
    // The hook reports a conflict or an unconfirmed save in the list below.
    await rulebook.save(next, dismissed);
    saving.current = false;
    setSettled((count) => count + 1);
  }

  function dismiss(text: string) {
    const { dismissed } = rulebook;
    if (dismissed.length >= MERCHANT_RULE_LIMITS.dismissed) setRefused(true);
    else void save(rules, [...dismissed, text]);
  }

  if (suggestions.length === 0) return null;

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby="suggested-rules"
      className="space-y-2"
    >
      <SectionHeader
        id="suggested-rules"
        level="subsection"
        title="Suggested rules"
      />
      {full && (
        <p id={fullId} className="text-muted-foreground text-sm">
          Your rule list is full ({MERCHANT_RULE_LIMITS.rules})
        </p>
      )}
      {/* The book stays in place while a save runs, so this does not flicker. */}
      {refused &&
        (rulebook.book?.payload.dismissed.length ?? 0) >=
          MERCHANT_RULE_LIMITS.dismissed && (
          <p role="alert" className="text-destructive text-sm">
            You have {MERCHANT_RULE_LIMITS.dismissed} dismissed suggestions.
            Restore some first.
          </p>
        )}
      <ul className="space-y-2">
        {suggestions.map((suggestion) => (
          <li
            key={suggestion.text}
            className="space-y-2 rounded-lg border p-3 text-sm"
          >
            <p className="font-medium break-words">
              {`Starts with “${suggestion.text}”: ${EXPENSE_TYPE_LABELS[suggestion.category]}`}
            </p>
            <p className="text-muted-foreground break-words">
              {`${suggestion.matches} matching expenses, such as ${suggestion.examples.join(', ')}`}
            </p>
            <p className="text-muted-foreground">
              An added rule also applies to statement imports, for every bank.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                className="min-h-11"
                aria-label={`Add: ${suggestion.text}`}
                aria-describedby={full ? fullId : undefined}
                disabled={!rulebook.canEdit || full}
                onClick={() => void save([...rules, toRule(suggestion)])}
              >
                Add
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                aria-label={`Edit: ${suggestion.text}`}
                data-edit-suggestion={suggestion.text}
                disabled={
                  !rulebook.canEdit || (full && !addable.has(suggestion.text))
                }
                onClick={() => onEdit(toRule(suggestion))}
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                aria-label={`Dismiss: ${suggestion.text}`}
                disabled={!rulebook.canEdit}
                onClick={() => dismiss(suggestion.text)}
              >
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One line pointing to the suggestions; mounting it reads the rulebook. */
export function RuleSuggestionsLine({
  expenses,
  onOpen,
}: {
  expenses: readonly SuggestionExpense[];
  onOpen: () => void;
}) {
  const { suggestions } = useSuggestions(useMerchantRulebook(), expenses);
  if (suggestions.length === 0) return null;

  const open = (event: MouseEvent) => {
    // A modified click opens another tab, so the panel stays.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    onOpen();
  };

  return (
    <Link
      href={SPENDING_RULES_HREF}
      onClick={open}
      className="hover:bg-accent focus-visible:bg-accent flex min-h-11 items-center border-b px-4 py-2 text-sm font-medium"
    >
      Suggested rules: {suggestions.length}
    </Link>
  );
}
