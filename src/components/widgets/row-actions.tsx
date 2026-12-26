import { Button } from '@/components/ui/button';
import { Pencil, Trash2, type LucideIcon } from 'lucide-react';

interface RowAction {
  /** Accessible name of the icon button. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

interface RowActionsProps {
  edit?: RowAction;
  remove?: RowAction;
}

function ActionButton({
  action,
  icon: Icon,
}: {
  action: RowAction;
  icon: LucideIcon;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="text-muted-foreground size-8 pointer-coarse:size-11"
      aria-label={action.label}
      disabled={action.disabled}
      onClick={action.onClick}
    >
      <Icon aria-hidden className="size-4" />
    </Button>
  );
}

export function RowActions({ edit, remove }: RowActionsProps) {
  return (
    <div className="flex items-center justify-end gap-1">
      {edit && <ActionButton action={edit} icon={Pencil} />}
      {remove && <ActionButton action={remove} icon={Trash2} />}
    </div>
  );
}
