import { Skeleton } from '@/components/ui/skeleton';

export default function SettingsLoading() {
  return (
    <div className="max-w-site mx-auto w-full space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <Skeleton className="h-9 w-32" />
      <div className="flex flex-col gap-6 md:flex-row">
        <Skeleton className="h-10 w-full md:h-64 md:w-52" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}
