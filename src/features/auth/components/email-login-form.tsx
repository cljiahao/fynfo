'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { createSupabaseBrowserClient } from '@/integrations/clients/supabase';
import { PAGE_ROUTES } from '@/lib/constants/routes';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { useForm } from 'react-hook-form';
import { EMAIL_SIGN_IN_UNAVAILABLE } from '../constants';
import {
  emailLoginSchema,
  type EmailLoginValues,
} from '../lib/email-login-schema';

const noopSubscribe = () => () => {};

export function EmailLoginForm() {
  const router = useRouter();
  // Until hydration the browser would submit natively; keep the button off.
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EmailLoginValues>({
    resolver: zodResolver(emailLoginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: EmailLoginValues) => {
    setAuthError(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });
      if (error) {
        // Opaque: never reveal which of email/password was wrong.
        setAuthError('Invalid email or password');
        return;
      }
    } catch {
      setAuthError(EMAIL_SIGN_IN_UNAVAILABLE);
      return;
    }
    router.push(PAGE_ROUTES.DASHBOARD);
    router.refresh();
  };

  return (
    <form
      method="post"
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col gap-3"
    >
      <div className="space-y-1">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          {...register('email')}
        />
        {errors.email && (
          <p className="text-destructive text-xs">{errors.email.message}</p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          {...register('password')}
        />
        {errors.password && (
          <p className="text-destructive text-xs">{errors.password.message}</p>
        )}
      </div>
      {authError && (
        <p role="alert" className="text-destructive text-sm">
          {authError}
        </p>
      )}
      <Button type="submit" disabled={!hydrated || isSubmitting}>
        {isSubmitting && <Spinner size="sm" className="mr-2" />}
        Sign in
      </Button>
    </form>
  );
}
