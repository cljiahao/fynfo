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
import {
  startTransition,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  MERCHANT_BANKS,
  MERCHANT_EDITABLE_MATCH_MODES,
  MERCHANT_MATCH_MODE_LABELS,
  MERCHANT_RULE_LIMITS,
  MERCHANT_RULES_PER_PAGE,
} from '../constants';
import type { useMerchantRulebook } from '../hooks/use-merchant-rulebook';
import { useRuleTable } from '../hooks/use-rule-table';
import { addableRules, mergeNames } from '../lib/addable-rules';
import {
  createBlankRule,
  forEditing,
  isUntouchedDraft,
  type RuleDraft,
} from '../lib/blank-rule';
import { matchMerchantRules } from '../lib/matching';
import { ruleMatchesLabel } from '../lib/rule-table';
import type { SuggestionExpense } from '../lib/suggest-rules';
import { merchantRuleSchema } from '../schemas';
import type { MerchantBank, MerchantRule } from '../types';
import { MatchPreview } from './match-preview';
import { MatchTextsInput } from './match-texts-input';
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
  /** Saved expenses; without them there is no preview and no adding to a rule. */
  expenses?: readonly SuggestionExpense[];
  /** The open draft came from a suggestion's Edit. */
  fromSuggestion?: boolean;
  /** Replaces the focus restore when a suggestion's form is saved or cancelled. */
  onReturnFocus?: () => void;
};

// Radix Select rejects empty-string item values.
const ALL = '__none__';

const RECOVERY = {
  load: 'Load rules again',
  check: 'Check saved rules',
  reload: 'Reload latest rules',
};
const RECOVERY_LABELS = Object.values(RECOVERY);

// A success from before the editor opened reads as if this draft were saved.
const SUCCESS_MESSAGES = [
  'Merchant rules saved. Existing expenses are unchanged.',
  'Saved rules confirmed.',
];

const TYPING_PAUSE_MS = 300;

/** The typed text once typing pauses; clearing it applies at once. */
function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(
      () => startTransition(() => setSettled(value)),
      value ? TYPING_PAUSE_MS : 0
    );
    return () => clearTimeout(timer);
  }, [value]);
  return value ? settled : '';
}

export function MerchantRuleManager({
  rulebook,
  draft,
  onDraft,
  examples,
  embedded = false,
  layout = 'dialog',
  expenses,
  fromSuggestion = false,
  onReturnFocus,
}: Props) {
  const current: RuleDraft | null = draft;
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
  const rules = useMemo(
    () => rulebook.book?.payload.rules ?? [],
    [rulebook.book]
  );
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
  const stored = rules.find((rule) => rule.id === current?.id);
  const addable = fromSuggestion && !!current && !stored && !!expenses;
  const full = rules.length >= MERCHANT_RULE_LIMITS.rules;

  const typed = useSettled(current?.pendingText?.trim() ?? '');
  const matchTexts = current?.matchTexts;
  const names = useMemo(
    () => mergeNames(matchTexts ?? [], typed ? [typed] : []),
    [matchTexts, typed]
  );
  const category = current?.category ?? null;
  const takesNames = current?.bank === null && current.displayName === null;
  const qualifying = useMemo(
    () =>
      addable && takesNames
        ? addableRules({ matchTexts: names, category }, rules, expenses)
        : [],
    [addable, takesNames, names, category, rules, expenses]
  );
  const [addToId, setAddToId] = useState('');
  const chosen = qualifying.find((rule) => rule.id === addToId);

  // Read once as a draft opens, including one the page or a dialog sets.
  const [opened, setOpened] = useState<MerchantRule | null>(null);
  const [staleMessage, setStaleMessage] = useState('');
  // The choice that stopped qualifying, and whether that stopped a save.
  const [lost, setLost] = useState<{
    id: string;
    label: string;
    unsaved: boolean;
  }>();
  if (current?.id !== opened?.id) {
    setOpened(current);
    setLost(undefined);
    setAddToId('');
    if (current)
      setStaleMessage(
        SUCCESS_MESSAGES.includes(rulebook.message) ? rulebook.message : ''
      );
  }
  if (staleMessage && rulebook.message !== staleMessage) setStaleMessage('');

  function unselect(unsaved = false) {
    const label = rules.find((rule) => rule.id === addToId)?.label ?? '';
    setLost({ id: addToId, label, unsaved });
    setAddToId('');
  }
  if (addable && rulebook.stage === 'ready' && addToId && !chosen) unselect();
  // Tested against the text as typed, as Save does: the settled list lags it and
  // would drop the message a refused save has just raised.
  if (
    lost &&
    addable &&
    takesNames &&
    addableRules(
      {
        matchTexts: mergeNames(
          current.matchTexts,
          current.pendingText?.trim() ? [current.pendingText.trim()] : []
        ),
        category,
      },
      rules,
      expenses
    ).some((rule) => rule.id === lost.id)
  )
    setLost(undefined);

  // Set as the editor closes, for the focus restore that follows.
  const returnToCaller = useRef(false);
  function closeDraft() {
    const toCaller = fromSuggestion && !!onReturnFocus;
    onDraft(null);
    if (!toCaller) return;
    if (isPage) returnToCaller.current = true;
    else onReturnFocus();
  }

  function change(value: Partial<RuleDraft>) {
    if (current && rulebook.canEdit && canReveal()) {
      onDraft({ ...current, ...value });
      setError('');
    }
  }
  function discardDraft() {
    const prefill = fromSuggestion ? (opened ?? undefined) : undefined;
    return (
      !current ||
      // A chosen rule is the owner's own change, though the draft holds none.
      (!addToId && isUntouchedDraft(current, rules, prefill)) ||
      window.confirm('Discard the unsaved rule draft?')
    );
  }
  function ruleToSave(draft: RuleDraft): MerchantRule | string | null {
    const { pendingText = '', ...rule } = draft;
    const text = pendingText.trim();
    const names = mergeNames(rule.matchTexts, text ? [text] : []);
    if (names.length === 0) return 'Add at least one name.';
    if (names.length > MERCHANT_RULE_LIMITS.names)
      return `A rule can have up to ${MERCHANT_RULE_LIMITS.names} names.`;
    let target = { ...rule, matchTexts: names };
    if (addable && addToId) {
      // The typed text may not have been tested against the choice yet.
      const existing = addableRules(
        { matchTexts: names, category: rule.category },
        rules,
        expenses
      ).find((entry) => entry.id === addToId);
      if (!existing || rule.bank !== null || rule.displayName !== null) {
        unselect(true);
        return null;
      }
      target = {
        ...existing,
        matchTexts: mergeNames(existing.matchTexts, names),
      };
    } else if (addable && full) return 'Choose a rule to add to.';
    const parsed = merchantRuleSchema.safeParse(target);
    if (parsed.success) return parsed.data;
    return parsed.error.issues[0]?.message ?? 'Check the rule fields.';
  }
  async function saveDraft() {
    if (!canReveal() || !rulebook.canEdit || !current) return;
    const target = ruleToSave(current);
    if (typeof target === 'string') setError(target);
    if (!target || typeof target === 'string') return;
    setLost(undefined);
    const next = rules.some((rule) => rule.id === target.id)
      ? rules.map((rule) => (rule.id === target.id ? target : rule))
      : [...rules, target];
    if (await rulebook.save(next)) closeDraft();
  }
  function cancelDraft() {
    if (canReveal() && discardDraft()) closeDraft();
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
    if (returnToCaller.current) {
      returnToCaller.current = false;
      onReturnFocus?.();
      return;
    }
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
      onDraft(forEditing(rule));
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
    rulebook.stage === 'loading'
      ? 'Loading saved rules…'
      : rulebook.message === staleMessage
        ? ''
        : rulebook.message;
  const noRules = rules.length === 0 && rulebook.stage === 'ready' && (
    <p className="text-sm">
      No saved rules yet. Create one here or from a reviewed statement row.
    </p>
  );
  // One array for all rows, so the draft is prepared once.
  const pending = current?.pendingText?.trim();
  const preview = current
    ? [
        {
          ...current,
          enabled: true,
          matchTexts: mergeNames(current.matchTexts, pending ? [pending] : []),
        },
      ]
    : [];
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
            if (await rulebook.check()) closeDraft();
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
              closeDraft();
              void rulebook.load();
            }
          }}
        >
          {RECOVERY.reload}
        </Button>
      )}
    </>
  );
  // The chosen rule keeps these; the draft's own values return on unselect.
  const shownRule = chosen ?? current;
  const qualifyingNames = qualifying.map((rule) => rule.label);
  const addToStatus =
    qualifying.length === 0
      ? 'No existing rule can take these names.'
      : `Rules you can add to: ${qualifyingNames.slice(0, 3).join(', ')}${qualifying.length > 3 ? ` and ${qualifying.length - 3} more` : ''}.`;
  const lostStatus =
    lost &&
    [
      `${lost.label} no longer qualifies, so ${lost.unsaved ? 'nothing was saved' : 'it is not selected'}.`,
      !full
        ? `Saving ${lost.unsaved ? 'again' : 'now'} makes a new rule.`
        : qualifying.some((rule) => rule.id !== lost.id)
          ? 'Choose another rule to add to.'
          : '',
    ]
      .filter(Boolean)
      .join(' ');
  const form = current && shownRule && (
    <fieldset
      disabled={!rulebook.canEdit}
      className={
        inline ? 'min-w-0 space-y-3' : 'min-w-0 space-y-3 rounded-md border p-3'
      }
    >
      <legend className={inline ? 'sr-only' : 'px-1 text-sm'}>
        {draftTitle}
      </legend>
      {addable && (
        <>
          {qualifying.length > 0 && (
            <div className="space-y-1">
              <Label htmlFor={`${id}-add-to`}>Add to an existing rule</Label>
              <Select
                value={chosen?.id ?? (full ? '' : ALL)}
                onValueChange={(value) => {
                  if (!canReveal()) return;
                  setLost(undefined);
                  setError('');
                  setAddToId(value === ALL ? '' : value);
                }}
              >
                <SelectTrigger id={`${id}-add-to`} className="min-h-11 w-full">
                  <SelectValue placeholder="Choose a rule" />
                </SelectTrigger>
                <SelectContent>
                  {!full && (
                    <SelectItem value={ALL}>No, make a new rule</SelectItem>
                  )}
                  {qualifying.map((rule) => (
                    <SelectItem key={rule.id} value={rule.id}>
                      {rule.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {full && qualifying.length === 0 && (
            <p className="text-sm">
              Your rule list is full ({MERCHANT_RULE_LIMITS.rules}). No rule can
              take this draft.
            </p>
          )}
        </>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 [&>*]:min-w-0">
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor={`${id}-label`}>Rule name</Label>
          <Input
            id={`${id}-label`}
            className="min-h-11"
            maxLength={256}
            disabled={!!chosen}
            value={shownRule.label}
            onChange={(e) => change({ label: e.target.value })}
          />
        </div>
        <div className="sm:col-span-2">
          <MatchTextsInput
            key={current.id}
            id={`${id}-match`}
            names={current.matchTexts}
            pending={current.pendingText ?? ''}
            onChange={(matchTexts, pendingText) =>
              change({ matchTexts, pendingText })
            }
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-mode`}>Match type</Label>
          <Select
            value={shownRule.matchMode}
            disabled={!!chosen}
            onValueChange={(value) => {
              const mode = MERCHANT_EDITABLE_MATCH_MODES.find(
                (m) => m === value
              );
              if (mode) change({ matchMode: mode });
            }}
          >
            <SelectTrigger id={`${id}-mode`} className="min-h-11 w-full">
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
            Contains: the words appear anywhere in the name. Starts with: the
            name begins with them. The last word can be unfinished, so steak
            also matches Steaks.
          </p>
          {(stored?.matchMode === 'exact' ||
            stored?.matchMode === 'phrase') && (
            <p className="text-sm">
              Saving changes how this rule matches. It will usually match more
              names.
            </p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-category`}>Suggested category</Label>
          <Select
            value={current.category ?? ALL}
            onValueChange={(value) => {
              const category = Object.keys(EXPENSE_TYPE_LABELS).find(
                (key) => key === value
              ) as MerchantRule['category'] | undefined;
              change({ category: category ?? null });
            }}
          >
            <SelectTrigger id={`${id}-category`} className="min-h-11 w-full">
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
        <div className="space-y-1">
          <Label htmlFor={`${id}-display`}>Item / Brand</Label>
          <Input
            id={`${id}-display`}
            className="min-h-11"
            maxLength={256}
            disabled={!!chosen}
            value={shownRule.displayName ?? ''}
            onChange={(e) => change({ displayName: e.target.value || null })}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${id}-bank`}>Bank scope</Label>
          <Select
            value={shownRule.bank ?? ALL}
            disabled={!!chosen}
            onValueChange={(value) =>
              change({
                bank: MERCHANT_BANKS.find((bank) => bank === value) ?? null,
              })
            }
          >
            <SelectTrigger id={`${id}-bank`} className="min-h-11 w-full">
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
      </div>
      {stored && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={current.enabled}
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
      {expenses && (
        <MatchPreview
          expenses={expenses}
          names={names}
          matchMode={shownRule.matchMode}
          category={current.category}
          bank={shownRule.bank}
        />
      )}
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
      {addable && (
        // Separate regions, so a change to the list does not repeat the message.
        <>
          {/* By the Save button, which is where a refused save is noticed. */}
          <p role="status" className={lostStatus ? 'text-sm' : 'sr-only'}>
            {lostStatus}
          </p>
          <p role="status" className="sr-only">
            {addToStatus}
          </p>
        </>
      )}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className="min-h-11"
          disabled={addable && full && qualifying.length === 0}
          onClick={() => void saveDraft()}
        >
          Save rule
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={cancelDraft}
        >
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
                    placeholder="Rule name, names or Item / Brand"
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
                        {ruleMatchesLabel(rule)} ·{' '}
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
                <RuleLimitsInfo className="size-11" />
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
