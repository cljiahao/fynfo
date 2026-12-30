'use client';

import { SectionHeader } from '@/components/widgets';
import { useRef, useState } from 'react';
import { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import type { SuggestionExpense } from '../lib/suggest-rules';
import type { MerchantRule } from '../types';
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
  const sectionRef = useRef<HTMLElement>(null);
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
      />
      <MerchantRuleManager
        layout="page"
        rulebook={rulebook}
        draft={draft}
        onDraft={setDraft}
        examples={[]}
      />
    </section>
  );
}
