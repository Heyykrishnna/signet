'use client';

import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-600.css';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { PortalActiveSession } from '$lib/components/PortalActiveSession';
import { SignetMark } from '$lib/components/SignetMark';
import { portalApi, type PortalTransactionContext } from '$lib/api/portal';
import { resolvePortalBrandTheme } from '$lib/portal/state';
import { LoginForm } from './LoginForm';

function LoginShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh overscroll-contain bg-[#121212] p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] font-[Poppins,sans-serif] text-white [-webkit-tap-highlight-color:transparent] sm:p-6 lg:p-[2vw]">
      <div className="mx-auto grid w-full max-w-[110rem] min-w-0 rounded-[2rem] bg-[#1b1b1b] p-3 lg:grid-cols-2 lg:gap-4 lg:rounded-[2.5rem] lg:p-4">
        <div
          aria-hidden="true"
          className="hidden rounded-[1.75rem] bg-[url(/images/portal-sky.webp)] bg-cover bg-center lg:block"
        />
        <section className="flex min-w-0 flex-col items-center justify-center gap-8 px-3 py-10 text-center wrap-anywhere sm:px-8 [&_h1]:font-[family-name:inherit]">
          {children}
        </section>
      </div>
    </main>
  );
}

function Transaction({ txId, email }: { txId: string; email: string }) {
  const [context, setContext] = useState<PortalTransactionContext | null>(null);
  const [error, setError] = useState('');
  const [switching, setSwitching] = useState(false);
  const brand = resolvePortalBrandTheme(context?.branding, context?.application_name ?? 'Signet');

  useEffect(() => {
    document.title = `Sign in — ${brand.appName}`;
  }, [brand.appName]);

  useEffect(() => {
    if (!txId) return;
    let active = true;
    void portalApi
      .getTransaction(txId)
      .then((ctx) => {
        if (active) setContext(ctx);
      })
      .catch((err: unknown) => {
        if (active)
          setError(err instanceof Error ? err.message : 'Unable to load sign-in session.');
      });
    return () => {
      active = false;
    };
  }, [txId]);

  if (!txId || error)
    return (
      <>
        <h1 className="text-3xl font-semibold text-white">Sign-in link required</h1>
        <p role="alert" className="text-neutral-300">
          {error || 'Open the connected application and start sign-in there.'}
        </p>
      </>
    );
  if (!context) return <Loading />;

  return (
    <>
      <div className="flex w-full max-w-md min-w-0 items-center justify-center gap-2 text-xl font-semibold tracking-tight">
        {brand.logoUrl ? (
          <img src={brand.logoUrl} alt={brand.appName} className="h-8 max-w-full object-contain" />
        ) : (
          <>
            <SignetMark size={24} className="shrink-0" />
            <span className="min-w-0">{brand.appName}</span>
          </>
        )}
      </div>
      {context.active_user && !switching ? (
        <div className="w-full max-w-sm [&_button]:h-auto [&_button]:min-h-12 [&_button]:whitespace-normal">
          <PortalActiveSession
            txContext={context}
            appName={brand.appName}
            switchLabel="Use a different account"
            onSwitched={() => setSwitching(true)}
          />
        </div>
      ) : (
        <LoginForm context={context} initialEmail={email} />
      )}
    </>
  );
}

function Loading() {
  return (
    <p role="status" className="text-sm text-neutral-300">
      Loading sign-in request…
    </p>
  );
}

function PortalLoginContent() {
  const params = useSearchParams();
  const txId = params.get('tx') ?? '';
  const email = params.get('email') ?? '';
  return <Transaction key={txId} txId={txId} email={email} />;
}

export default function PortalLoginPage() {
  return (
    <LoginShell>
      <Suspense fallback={<Loading />}>
        <PortalLoginContent />
      </Suspense>
    </LoginShell>
  );
}
