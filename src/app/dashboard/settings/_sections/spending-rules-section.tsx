'use client';

import { Card, CardContent } from '@/components/ui/card';
import {
  MerchantRuleManager,
  useMerchantRulebook,
  type MerchantRule,
} from '@/features/merchant-rules';
import { useState } from 'react';

export function SpendingRulesSection() {
  const rulebook = useMerchantRulebook();
  const [draft, setDraft] = useState<MerchantRule | null>(null);
  return (
    <Card>
      <CardContent className="pt-6">
        <MerchantRuleManager
          embedded
          rulebook={rulebook}
          draft={draft}
          onDraft={setDraft}
          examples={[]}
        />
      </CardContent>
    </Card>
  );
}
