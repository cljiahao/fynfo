'use client';

import { useAmountVisibility } from '@/features/privacy';
import {
  formatJournalPayload,
  type JournalField,
  type JournalNode,
} from '../lib/format-journal-payload';

function NodeValue({ node }: { node: JournalNode }) {
  const { mask } = useAmountVisibility();
  switch (node.kind) {
    case 'text':
      // Free text can embed amounts, so every leaf is masked while hidden.
      return <span className="break-words">{mask(node.text)}</span>;
    case 'number':
      return <span className="tabular-nums">{mask(node.text)}</span>;
    case 'list':
      return node.items.length === 0 ? (
        <span className="text-muted-foreground">None</span>
      ) : (
        <ul className="list-disc space-y-1 pl-4">
          {node.items.map((item, i) => (
            <li key={i}>
              <NodeValue node={item} />
            </li>
          ))}
        </ul>
      );
    case 'group':
      return <FieldList fields={node.fields} nested />;
  }
}

export function FieldList({
  fields,
  nested = false,
}: {
  fields: readonly JournalField[];
  nested?: boolean;
}) {
  if (fields.length === 0) {
    return <span className="text-muted-foreground">No details</span>;
  }
  return (
    <dl
      className={
        nested
          ? 'space-y-1 border-l pl-3'
          : 'grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)]'
      }
    >
      {fields.map((field, i) => (
        <div
          key={`${field.label}-${i}`}
          className={nested ? 'flex flex-wrap gap-x-2' : 'contents'}
        >
          <dt className="text-muted-foreground min-w-0 break-words">
            {field.label}
          </dt>
          <dd className="min-w-0">
            <NodeValue node={field.value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Every field an entry carries, for the entries that cannot be summarised. */
export function JournalPayload({ payload }: { payload: string | null }) {
  if (payload === null) {
    return (
      <p className="text-muted-foreground">
        Could not open this entry. It may be sealed with a key this vault does
        not hold.
      </p>
    );
  }
  const node = formatJournalPayload(payload);
  if (node.kind === 'group') return <FieldList fields={node.fields} />;
  return <NodeValue node={node} />;
}
