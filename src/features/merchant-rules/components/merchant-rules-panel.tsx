'use client';

import { SectionHeader } from '@/components/widgets';
import { useState } from 'react';
import { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import type { MerchantRule } from '../types';
import { MerchantRuleManager } from './merchant-rule-manager';

/** The saved-rules list as a page section. */
export function MerchantRulesPanel() {
  const rulebook = useMerchantRulebook();
  const [draft, setDraft] = useState<MerchantRule | null>(null);
  return (
    <section aria-labelledby="merchant-rules" className="space-y-4">
      <SectionHeader
        id="merchant-rules"
        title="Merchant rules"
        description="Saved rules fill matching statement rows automatically."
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
