'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { returnFocusTo } from '@/components/widgets';
import { useAmountVisibility } from '@/features/privacy';
import { EXPENSE_TYPE_LABELS } from '@/lib/expense-types';
import { useId, useRef, useState } from 'react';
import {
  MERCHANT_BANKS,
  MERCHANT_EDITABLE_MATCH_MODES,
  MERCHANT_MATCH_MODE_LABELS,
  MERCHANT_MATCH_MODE_SHORT_LABELS,
  MERCHANT_RULE_LIMITS,
  MERCHANT_RULES_PER_PAGE,
} from '../constants';
import type { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import { useRuleTable } from '../hooks/use-rule-table';
import { createBlankRule, isBlankNewRule } from '../lib/blank-rule';
import { matchMerchantRules } from '../lib/matching';
import { merchantRuleSchema } from '../schemas';
import type { MerchantBank, MerchantRule } from '../types';
import { RuleLimitsInfo } from './rule-limits-info';
import { RuleLimitsText } from './rule-limits-text';
import { RuleTable } from './rule-table';
import { RuleToolbar } from './rule-toolbar';

type Props = {
  embedded?: boolean;
  layout?: 'page' | 'dialog';
  rulebook: ReturnType<typeof useMerchantRulebook>;
  draft: MerchantRule | null;
  onDraft: (rule: MerchantRule | null) => void;
  examples: Array<{ description: string; bank: MerchantBank }>;
};

// Radix Select rejects empty-string item values.
const ALL = '__none__';

const RECOVERY = {
  load: 'Load rules again',
  check: 'Check saved rules',
  reload: 'Reload latest rules',
};
const RECOVERY_LABELS = Object.values(RECOVERY);

export function MerchantRuleManager({
  rulebook,
  draft,
  onDraft,
  examples,
  embedded = false,
  layout = 'dialog',
}: Props) {
  const isPage = layout === 'page';
  // The page has its own heading, so it never needs the collapsible one.
  const inline = embedded || isPage;
  const { hidden, canReveal } = useAmountVisibility();
  const id = useId();
  const [expanded, setExpanded] = useState(inline);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);
  // What opened the page's editor, so closing it can put focus back.
  const originRef = useRef<{ element: Element | null; name: string } | null>(
    null
  );
  const rules = rulebook.book?.payload.rules ?? [];
  const table = useRuleTable(rules);
  const needle = query.trim().toLowerCase();
  const found = needle
    ? rules.filter((rule) =>
        [rule.label, ...rule.matchTexts, rule.displayName ?? ''].some((text) =>
          text.toLowerCase().includes(needle)
        )
      )
    : rules;
  const pages = Math.max(1, Math.ceil(found.length / MERCHANT_RULES_PER_PAGE));
  const currentPage = Math.min(page, pages - 1);
  const shown = found.slice(
    currentPage * MERCHANT_RULES_PER_PAGE,
    (currentPage + 1) * MERCHANT_RULES_PER_PAGE
  );
  function change(value: Partial<MerchantRule>) {
    if (draft && rulebook.canEdit && canReveal()) {
      onDraft({ ...draft, ...value });
      setError('');
    }
  }
  function discardDraft() {
    return (
      !draft ||
      isBlankNewRule(draft, rules) ||
      window.confirm('Discard the unsaved rule draft?')
    );
  }
  async function saveDraft() {
    if (!canReveal() || !rulebook.canEdit || !draft) return;
    const parsed = merchantRuleSchema.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the rule fields.');
      return;
    }
    const next = rules.some((rule) => rule.id === draft.id)
      ? rules.map((rule) => (rule.id === draft.id ? parsed.data : rule))
      : [...rules, parsed.data];
    if (await rulebook.save(next)) onDraft(null);
  }
  function cancelDraft() {
    if (canReveal() && discardDraft()) onDraft(null);
  }
  function rememberOrigin(name: string) {
    originRef.current = { element: document.activeElement, name };
  }
  // Otherwise the dialog opens on the info button, ahead of the first field.
  function focusName(event: Event) {
    const input = document.getElementById(`${id}-label`);
    if (input?.matches(':enabled')) {
      event.preventDefault();
      input.focus();
    }
  }
  function restoreFocus(event: Event) {
    event.preventDefault();
    const origin = originRef.current;
    const buttons = Array.from(
      sectionRef.current?.querySelectorAll('button') ?? []
    ).filter((button) => !button.disabled);
    const named = (name: string) =>
      buttons.find(
        (button) =>
          (button.getAttribute('aria-label') ?? button.textContent) === name
      );
    // A save can move the rule to another page. A conflict disables both and
    // offers a way out; while rules reload there is only the section itself.
    const target =
      buttons.find((button) => button === origin?.element) ??
      named(origin?.name ?? '') ??
      named('New rule') ??
      RECOVERY_LABELS.map(named).find(Boolean) ??
      sectionRef.current;
    target?.focus();
  }
  function newRule() {
    if (!canReveal() || !discardDraft()) return;
    rememberOrigin('New rule');
    setError('');
    onDraft(createBlankRule());
  }
  function editRule(rule: MerchantRule) {
    if (canReveal() && discardDraft()) {
      rememberOrigin(`Edit rule ${rule.label}`);
      onDraft({ ...rule });
      setError('');
    }
  }
  function deleteRule(rule: MerchantRule) {
    if (
      canReveal() &&
      window.confirm(
        'Delete this merchant rule? Existing expenses will stay unchanged.'
      )
    ) {
      if (document.activeElement instanceof HTMLElement)
        returnFocusTo(document.activeElement)();
      void rulebook.save(rules.filter((entry) => entry.id !== rule.id));
    }
  }
  const draftTitle = rules.some((rule) => rule.id === draft?.id)
    ? 'Edit rule'
    : 'New rule';
  const canAdd = rulebook.canEdit && rules.length < MERCHANT_RULE_LIMITS.rules;
  const statusText =
    rulebook.stage === 'loading' ? 'Loading saved rules…' : rulebook.message;
  const noRules = rules.length === 0 && rulebook.stage === 'ready' && (
    <p className="text-sm">
      No saved rules yet. Create one here or from a reviewed statement row.
    </p>
  );
  // One array for all rows, so the draft is prepared once.
  const preview = draft ? [{ ...draft, enabled: true }] : [];
  const matches = examples.filter(
    (example) =>
      matchMerchantRules(example.description, example.bank, preview).status !==
      'none'
  );
  const dialogOpen = isPage && draft !== null && !hidden;
  const pageStatus = dialogOpen ? '' : statusText;
  const recovery = !hidden && (
    <>
      {rulebook.stage === 'error' && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void rulebook.load()}
        >
          {RECOVERY.load}
        </Button>
      )}
      {rulebook.stage === 'unconfirmed' && (
        <Button
          type="button"
          variant="outline"
          disabled={rulebook.busy}
          onClick={async () => {
            if (await rulebook.check()) onDraft(null);
          }}
        >
          {RECOVERY.check}
        </Button>
      )}
      {rulebook.stage === 'conflict' && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (canReveal() && discardDraft()) {
              onDraft(null);
              void rulebook.load();
            }
          }}
        >
          {RECOVERY.reload}
        </Button>
      )}
    </>
  );
  const form = draft && (
    <fieldset
      disabled={!rulebook.canEdit}
      className={inline ? 'space-y-3' : 'space-y-3 rounded-md border p-3'}
    >
      <legend className={inline ? 'sr-only' : 'px-1 text-sm'}>
        {draftTitle}
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor={`${id}-label`}>Rule name</Label>
          <Input
            id={`${id}-label`}
            maxLength={256}
            value={draft.label}
            onChange={(e) => change({ label: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-bank`}>Bank scope</Label>
          <Select
            value={draft.bank ?? ALL}
            onValueChange={(value) =>
              change({
                bank: MERCHANT_BANKS.find((bank) => bank === value) ?? null,
              })
            }
          >
            <SelectTrigger id={`${id}-bank`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All banks</SelectItem>
              {MERCHANT_BANKS.map((bank) => (
                <SelectItem key={bank} value={bank}>
                  {bank.toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-match`}>Matching words</Label>
          <Input
            id={`${id}-match`}
            maxLength={256}
            value={draft.matchTexts[0]}
            onChange={(e) => change({ matchTexts: [e.target.value] })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-mode`}>Match type</Label>
          <Select
            value={draft.matchMode}
            onValueChange={(value) => {
              const mode = MERCHANT_EDITABLE_MATCH_MODES.find(
                (m) => m === value
              );
              if (mode) change({ matchMode: mode });
            }}
          >
            <SelectTrigger id={`${id}-mode`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MERCHANT_EDITABLE_MATCH_MODES.map((mode) => (
                <SelectItem key={mode} value={mode}>
                  {MERCHANT_MATCH_MODE_LABELS[mode]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-muted-foreground text-xs">
            &quot;Starts with word&quot; matches &quot;mcdonald&quot; in
            MCDONALDS and McDonald&apos;s.
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-display`}>Item / Brand</Label>
          <Input
            id={`${id}-display`}
            maxLength={256}
            value={draft.displayName ?? ''}
            onChange={(e) => change({ displayName: e.target.value || null })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-category`}>Suggested category</Label>
          <Select
            value={draft.category ?? ALL}
            onValueChange={(value) => {
              const category = Object.keys(EXPENSE_TYPE_LABELS).find(
                (key) => key === value
              ) as MerchantRule['category'] | undefined;
              change({ category: category ?? null });
            }}
          >
            <SelectTrigger id={`${id}-category`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Keep current category</SelectItem>
              {Object.entries(EXPENSE_TYPE_LABELS).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {rules.some((rule) => rule.id === draft.id) && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => change({ enabled: e.target.checked })}
          />
          Apply this rule automatically
        </label>
      )}
      <p className="text-muted-foreground text-sm">
        Rule name identifies this rule. Item / Brand is shown on the expense;
        leave it blank to keep the extracted name. Matching ignores case and
        repeated spaces.
      </p>
      {examples.length > 0 && (
        <div className="space-y-1 text-sm">
          <p>{matches.length} matching source rows in this statement:</p>
          <ul className="list-inside list-disc">
            {matches.slice(0, 5).map((match, index) => (
              <li key={index} className="break-words">
                {match.description}
              </li>
            ))}
          </ul>
          {matches.length > 5 && (
            <p>
              More matches are present. Review the source rows before saving a
              broad rule.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void saveDraft()}>
          Save rule
        </Button>
        <Button type="button" variant="outline" onClick={cancelDraft}>
          Cancel rule edit
        </Button>
      </div>
    </fieldset>
  );
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className={isPage ? 'space-y-3' : 'space-y-3 border-t pt-4'}
      aria-label="Merchant rules"
    >
      {!inline && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Merchant rules</h3>
          <Button
            type="button"
            variant="outline"
            disabled={hidden}
            aria-expanded={expanded || !!draft}
            aria-controls={`${id}-manager`}
            onClick={() => canReveal() && setExpanded(!expanded)}
          >
            {expanded ? 'Collapse rules' : 'Manage rules'}
          </Button>
        </div>
      )}
      {!inline && (
        <p className="text-muted-foreground text-sm">
          Saved rules fill matching statement drafts automatically, preserving
          your manual edits.
        </p>
      )}
      {!hidden && (
        // Stays mounted under the dialog, so the result of a save is announced.
        <p
          role="status"
          className={isPage && !pageStatus ? 'sr-only' : 'text-sm'}
        >
          {pageStatus}
        </p>
      )}
      {!hidden && rulebook.readOnly && (
        <p className="text-sm">
          These rules were saved by a newer version of Fynfo. They still apply,
          but cannot be changed here.
        </p>
      )}
      {!dialogOpen && recovery}
      {!hidden && (expanded || draft !== null) && (
        <div id={`${id}-manager`} className="space-y-4">
          {!isPage && (
            <details className="text-muted-foreground text-sm">
              <summary className="cursor-pointer">
                Rule matching and limits
              </summary>
              <div className="mt-2">
                <RuleLimitsText />
              </div>
            </details>
          )}
          {!isPage && (!embedded || !draft) && (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={!canAdd}
                onClick={newRule}
              >
                New rule
              </Button>
              {noRules}
              {rules.length > 0 && (
                <div className="space-y-1">
                  <Label htmlFor={`${id}-search`}>Search rules</Label>
                  <Input
                    id={`${id}-search`}
                    type="search"
                    value={query}
                    placeholder="Rule name, matching words or Item / Brand"
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setPage(0);
                    }}
                  />
                </div>
              )}
              {needle && found.length === 0 && (
                <p className="text-sm">No rules match “{query.trim()}”.</p>
              )}
              <ul className="divide-y">
                {shown.map((rule) => (
                  <li
                    key={rule.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium break-words">{rule.label}</p>
                      <p className="text-muted-foreground text-sm break-words">
                        {MERCHANT_MATCH_MODE_SHORT_LABELS[rule.matchMode]}:{' '}
                        {rule.matchTexts.join(', ')} ·{' '}
                        {rule.bank?.toUpperCase() ?? 'All banks'} ·{' '}
                        {rule.enabled ? 'Active' : 'Paused'}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!rulebook.canEdit}
                        aria-label={`Edit rule ${rule.label}`}
                        onClick={() => editRule(rule)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!rulebook.canEdit || draft !== null}
                        aria-label={`Delete rule ${rule.label}`}
                        onClick={() => deleteRule(rule)}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {pages > 1 && (
                <nav
                  aria-label="Rule pages"
                  className="flex items-center justify-between gap-2"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage === 0}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </Button>
                  <span className="text-muted-foreground text-sm tabular-nums">
                    Page {currentPage + 1} of {pages} · {found.length} rules
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage >= pages - 1}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                  </Button>
                </nav>
              )}
            </>
          )}
          {isPage && (
            <>
              <RuleToolbar
                filters={table.filters}
                filterable={rules.length > 0}
                canAdd={canAdd}
                onFilters={table.setFilters}
                onNew={newRule}
              />
              {noRules}
              {rules.length > 0 && table.total === 0 && (
                <p className="text-sm">
                  No rules match the search and filters.
                </p>
              )}
              {table.total > 0 && (
                <RuleTable
                  view={table}
                  canEdit={rulebook.canEdit}
                  onEdit={editRule}
                  onDelete={deleteRule}
                />
              )}
            </>
          )}
          {!isPage && form}
        </div>
      )}
      {dialogOpen && (
        <Dialog
          open
          onOpenChange={(next) => {
            // A save in flight keeps the dialog, or its outcome would be lost.
            if (!next && !rulebook.busy) cancelDraft();
          }}
        >
          <DialogContent
            aria-describedby={undefined}
            className="max-h-[85dvh] grid-cols-1 overflow-y-auto sm:max-w-2xl"
            onOpenAutoFocus={focusName}
            onCloseAutoFocus={restoreFocus}
          >
            <DialogHeader>
              <div className="flex items-center justify-center gap-2 px-8 sm:justify-start sm:pl-0">
                <DialogTitle>{draftTitle}</DialogTitle>
                <RuleLimitsInfo />
              </div>
            </DialogHeader>
            <p role="status" className={statusText ? 'text-sm' : 'sr-only'}>
              {statusText}
            </p>
            {recovery}
            {form}
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
