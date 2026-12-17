'use client';

import { useAmountVisibility } from '@/features/privacy';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatSGD } from '@/lib/utils/currency';
import { AlertCircle } from 'lucide-react';

type RatioKey = 'rsp' | 'us' | 'sg';

interface MonthlyInvestmentTableProps {
  investmentAmount: number;
  ratios: Record<RatioKey, number>;
  rspMonthly: number;
  sgMonthly: number;
  usMonthly: number;
  totalRatio: number;
  updateRatio: (key: RatioKey, value: number) => void;
}

// Editable monthly-investment ratio table (RSP / SG / US). Presentational;
// ratio state lives in the InvestmentBreakdown container.
export function MonthlyInvestmentTable({
  investmentAmount,
  ratios,
  rspMonthly,
  sgMonthly,
  usMonthly,
  totalRatio,
  updateRatio,
}: MonthlyInvestmentTableProps) {
  const { hidden, mask, canReveal } = useAmountVisibility();
  const rows = [
    { label: 'RSP', key: 'rsp' as const, monthly: rspMonthly },
    { label: 'SG Market', key: 'sg' as const, monthly: sgMonthly },
    { label: 'US Market', key: 'us' as const, monthly: usMonthly },
  ];

  return (
    <div className="overflow-x-auto">
      <Accordion type="single" collapsible>
        <AccordionItem value="monthly" className="border-none">
          <AccordionTrigger className="text-muted-foreground p-0 text-xs font-medium">
            Monthly Investment — {mask(formatSGD(investmentAmount))}
          </AccordionTrigger>
          <AccordionContent className="px-0 pt-2 pb-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-center">Ratio</TableHead>
                  <TableHead className="text-right">Monthly</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell className="font-medium">{row.label}</TableCell>
                    <TableCell className="text-center">
                      <Input
                        disabled={hidden}
                        type="number"
                        aria-label={`${row.label} monthly allocation (%)`}
                        min="0"
                        max="100"
                        step="1"
                        className="mx-auto h-7 w-16 text-center text-xs"
                        value={hidden ? '' : ratios[row.key] || ''}
                        placeholder="0"
                        onChange={(e) =>
                          canReveal() &&
                          updateRatio(row.key, Number(e.target.value) || 0)
                        }
                      />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {mask(formatSGD(row.monthly))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <tfoot>
                <TableRow className="border-t">
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell
                    className={`text-center font-semibold tabular-nums ${totalRatio !== 100 ? 'text-loss' : ''}`}
                  >
                    {mask(`${totalRatio}%`)}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {mask(formatSGD(investmentAmount))}
                  </TableCell>
                </TableRow>
              </tfoot>
            </Table>
            {totalRatio !== 100 && (
              <p className="text-loss mt-1 flex items-center gap-1 text-xs">
                <AlertCircle className="size-3" />
                Must sum to 100%
              </p>
            )}
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
