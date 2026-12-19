import { Card, CardContent } from '@/components/ui/card';
import Link from 'next/link';

export function HelpSection() {
  return (
    <Card>
      <CardContent className="space-y-2 pt-6 text-sm">
        <p className="text-muted-foreground">
          Answers to common questions about how Fynfo works.
        </p>
        <Link
          href="/#faq"
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          Read the FAQ
        </Link>
      </CardContent>
    </Card>
  );
}
