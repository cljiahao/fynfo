'use client';

import { SectionHeader } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { useRef, useState } from 'react';
import { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import { isUntouchedDraft } from '../lib/blank-rule';
import type { SuggestionExpense } from '../lib/suggest-rules';
import type { MerchantRule } from '../types';
import { BuiltInMerchants } from './built-in-merchants';
import { DismissedSuggestions } from './dismissed-suggestions';
import { MerchantRuleManager } from './merchant-rule-manager';
import { RuleSuggestions } from './rule-suggestions';

/** Suggested and saved rules as a page section. */
export function MerchantRulesPanel({
  expenses,
}: {
  expenses: readonly SuggestionExpense[];
}) {
  const rulebook = useMerchantRulebook();
  const [draft, setDraft] = useState<MerchantRule | null>(null);
  // The form as the suggestion filled it in.
  const [suggested, setSuggested] = useState<MerchantRule | null>(null);
  const editedText = useRef('');
  const sectionRef = useRef<HTMLElement>(null);
  const { canReveal } = useAmountVisibility();

  function changeDraft(next: MerchantRule | null) {
    if (next?.id !== suggested?.id) setSuggested(null);
    setDraft(next);
  }

  function editSuggestion(rule: MerchantRule) {
    if (!canReveal()) return;
    if (
      draft &&
      !isUntouchedDraft(draft, rulebook.rules, suggested ?? undefined) &&
      !window.confirm('Discard the unsaved rule draft?')
    )
      return;
    editedText.current = rule.matchTexts[0];
    setSuggested(rule);
    setDraft(rule);
  }

  function returnFocus() {
    const section = sectionRef.current;
    const edit = Array.from(
      section?.querySelectorAll<HTMLButtonElement>('[data-edit-suggestion]') ??
        []
    ).find(
      (button) =>
        button.dataset.editSuggestion === editedText.current && !button.disabled
    );
    const list = section?.querySelector<HTMLElement>(
      '[aria-labelledby="suggested-rules"]'
    );
    (edit ?? list ?? section)?.focus();
  }

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-labelledby="merchant-rules"
      className="space-y-4"
    >
      <SectionHeader
        id="merchant-rules"
        title="Merchant rules"
        description="Saved rules fill matching statement rows and set the category of Apple Pay taps."
      />
      <RuleSuggestions
        rulebook={rulebook}
        expenses={expenses}
        fallbackRef={sectionRef}
        onEdit={editSuggestion}
      />
      <DismissedSuggestions rulebook={rulebook} fallbackRef={sectionRef} />
      <MerchantRuleManager
        layout="page"
        rulebook={rulebook}
        draft={draft}
        onDraft={changeDraft}
        examples={[]}
        expenses={expenses}
        fromSuggestion={draft !== null && draft.id === suggested?.id}
        onReturnFocus={returnFocus}
      />
      <BuiltInMerchants rulebook={rulebook} />
    </section>
  );
}
