'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { MERCHANT_RULE_LIMITS } from '../constants';
import { mergeNames } from '../lib/addable-rules';

type Props = {
  id: string;
  names: string[];
  /** Text still in the box. */
  pending: string;
  onChange: (names: string[], pending: string) => void;
};

/** A rule's names as chips. Commas do not split, as merchant names hold them. */
export function MatchTextsInput({ id, names, pending, onChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [announcement, setAnnouncement] = useState('');
  const [problem, setProblem] = useState('');

  function add() {
    const text = pending.trim();
    if (!text) return;
    if (!/[\p{L}\p{N}]/u.test(text)) return setProblem('Enter merchant text.');
    const next = mergeNames(names, [text]);
    if (next.length > MERCHANT_RULE_LIMITS.names)
      return setProblem(
        `A rule can have up to ${MERCHANT_RULE_LIMITS.names} names.`
      );
    setProblem('');
    setAnnouncement(
      next.length === names.length
        ? `${text} is already added.`
        : `Added ${text}.`
    );
    onChange(next, '');
  }

  function remove(at: number) {
    setProblem('');
    setAnnouncement(`Removed ${names[at]}.`);
    onChange(
      names.filter((_, i) => i !== at),
      pending
    );
    inputRef.current?.focus();
  }

  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Names</Label>
      {names.length > 0 && (
        <ul aria-label="Names in this rule" className="flex flex-wrap gap-2">
          {names.map((name, at) => (
            <li
              key={`${at}:${name}`}
              className="bg-muted flex max-w-full min-w-0 items-center rounded-md pl-3 text-sm"
            >
              <span className="min-w-0 wrap-anywhere">{name}</span>
              <Button
                type="button"
                variant="ghost"
                className="size-11 shrink-0"
                aria-label={`Remove ${name}`}
                onClick={() => remove(at)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          id={id}
          className="min-h-11"
          maxLength={MERCHANT_RULE_LIMITS.text}
          placeholder="Type a name"
          value={pending}
          onChange={(e) => {
            setProblem('');
            onChange(names, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            add();
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={add}
        >
          Add
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-destructive text-sm">
          {problem}
        </p>
      )}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
