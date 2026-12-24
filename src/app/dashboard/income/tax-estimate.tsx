'use client';

import { useUpdateNsman } from '@/features/profile';
import { SalarySummary } from '@/features/salary';
import type { ComponentProps } from 'react';

// The page joins the two features: the salary barrel cannot import the profile
// one, which already imports it for export.
export function TaxEstimate(
  props: Omit<ComponentProps<typeof SalarySummary>, 'onSaveNsman'>
) {
  const { mutateAsync } = useUpdateNsman();
  return <SalarySummary {...props} onSaveNsman={mutateAsync} />;
}
