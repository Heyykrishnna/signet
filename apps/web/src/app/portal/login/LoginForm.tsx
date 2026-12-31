import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '$lib/api/client';
import { portalApi, type PortalTransactionContext, type SocialProvider } from '$lib/api/portal';
import { OtpInput, type OtpInputHandle } from '$lib/components/OtpInput';
import { ProviderButtons } from './ProviderButtons';

type Step = 'email' | 'password' | 'factor';

const field =
  'h-13 w-full min-w-0 rounded-2xl bg-[#262626] px-5 text-base text-white outline-offset-2 placeholder:text-neutral-400 focus-visible:outline-2 focus-visible:outline-white/70';
const link =
  'rounded text-white underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4';

export function LoginForm({
  context,
  initialEmail
}: {
  context: PortalTransactionContext;
  initialEmail: string;
}) {
  const router = useRouter();
  const social = useSearchParams().get('social');
  const [socialFactor, setSocialFactor] = useState(social === 'factor');
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [step, setStep] = useState<Step>(socialFactor ? 'factor' : 'email');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState(
    social === 'failed'
      ? 'Social sign-in failed. Try again or use your original sign-in method.'
      : social === 'cancelled'
        ? 'Sign-in cancelled.'
        : ''
  );
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const otp = useRef<OtpInputHandle>(null);
  const pointer = useRef(false);
  const changedStep = useRef(false);
  const [animate, setAnimate] = useState(false);
  const tx = encodeURIComponent(context.tx_id);

  useEffect(() => {
    if (step === 'factor') otp.current?.focus();
    else if (changedStep.current) input.current?.focus();
  }, [step]);

  function changeStep(next: Step) {
    changedStep.current = true;
    setAnimate(pointer.current);
    setStep(next);
    setError('');
    setVisible(false);
    setCode('');
    if (next === 'email') setPassword('');
  }

  useEffect(() => {
    function resetPending() {
      setPending(null);
    }
    window.addEventListener('pageshow', resetPending);
    return () => window.removeEventListener('pageshow', resetPending);
  }, []);

  async function startSocial(provider: SocialProvider) {
    if (pending || busy) return;
    setPending(provider);
    setError('');
    try {
      const result = await portalApi.startSocial(context.tx_id, provider, context.csrf_token);
      const url = new URL(result.authorization_url);
      const expected =
        provider === 'google'
          ? 'https://accounts.google.com/o/oauth2/v2/auth'
          : 'https://github.com/login/oauth/authorize';
      if (url.origin + url.pathname !== expected || url.username || url.password)
        throw new Error('Invalid provider destination');
      window.location.assign(url.href);
    } catch {
      setPending(null);
      setError('Unable to open this provider. Try again or sign in with email.');
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || pending) return;
    if (step === 'email') {
      changeStep('password');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = socialFactor
        ? await portalApi.verifySocialFactor(context.tx_id, context.csrf_token, code)
        : await portalApi.login(context.tx_id, {
            csrf_token: context.csrf_token,
            email,
            password,
            ...(step === 'factor' ? { second_factor_code: code } : {})
          });
      if (result.action === 'consent') router.push(`/portal/consent?tx=${tx}`);
      else if (result.redirect_url) window.location.href = result.redirect_url;
      else setError('Unable to continue sign-in. Please try again.');
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'SECOND_FACTOR_REQUIRED' || err.code === 'INVALID_SECOND_FACTOR')
      ) {
        changeStep('factor');
        if (err.code === 'INVALID_SECOND_FACTOR') setError(err.message);
      } else setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="w-full max-w-md" aria-live="polite">
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-neutral-100 sm:text-4xl">
          {step === 'factor' ? 'Verify your identity' : 'Welcome back'}
        </h1>
        <p className="mt-3 text-sm leading-6 text-neutral-400">
          {step === 'email'
            ? 'Enter your email address to continue.'
            : step === 'password'
              ? `Enter your password for ${email}.`
              : 'Enter the six-digit code from your authenticator app.'}
        </p>
      </header>
      <div className="flex w-full max-w-96 flex-col gap-6">
        <form
          className="flex flex-col gap-3"
          onSubmit={submit}
          onPointerDown={() => {
            pointer.current = true;
          }}
          onKeyDown={() => {
            pointer.current = false;
          }}
        >
          {step !== 'email' && !socialFactor && (
            <input type="hidden" name="username" autoComplete="username" value={email} />
          )}
          <div
            key={step}
            className={
              animate
                ? 'relative transition-[opacity,translate] duration-250 ease-disclosure motion-reduce:transition-opacity starting:opacity-0 motion-safe:starting:translate-y-2'
                : 'relative'
            }
          >
            {step === 'email' ? (
              <input
                ref={input}
                className={field}
                type="email"
                aria-label="Email address"
                name="email"
                autoComplete="email"
                placeholder="Enter your email address…"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            ) : step === 'password' ? (
              <>
                <input
                  ref={input}
                  className={`${field} pe-14`}
                  type={visible ? 'text' : 'password'}
                  aria-label="Password"
                  name="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required
                  disabled={busy}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="absolute inset-y-1 end-1 grid size-11 cursor-pointer touch-manipulation place-items-center rounded-xl text-neutral-300 hover:text-white focus-visible:outline-2 motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out motion-safe:active:not-focus-visible:scale-97"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => setVisible(!visible)}
                >
                  <svg
                    width="19"
                    height="19"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    aria-hidden="true"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                    <circle cx="12" cy="12" r="3" />
                    {visible && <path d="M3 3l18 18" />}
                  </svg>
                </button>
              </>
            ) : (
              <OtpInput
                ref={otp}
                value={code}
                onChange={setCode}
                disabled={busy}
                invalid={Boolean(error)}
              />
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-rose-300">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy || pending !== null}
            className="min-h-13 cursor-pointer touch-manipulation rounded-full bg-neutral-50 px-5 text-[15px] font-semibold text-neutral-950 outline-offset-4 transition-[opacity,scale] duration-150 ease-out select-none hover:opacity-90 focus-visible:outline-2 focus-visible:outline-white disabled:cursor-wait disabled:opacity-60 motion-safe:active:not-focus-visible:scale-97"
          >
            {busy
              ? 'Signing in…'
              : step === 'email'
                ? 'Continue'
                : step === 'password'
                  ? 'Sign in'
                  : 'Verify'}
          </button>
          {step !== 'email' && (
            <button
              type="button"
              disabled={busy}
              className={`${link} min-h-10 cursor-pointer self-center text-sm`}
              onClick={() => {
                if (socialFactor) {
                  setSocialFactor(false);
                  window.history.replaceState(null, '', `/portal/login?tx=${tx}`);
                  changeStep('email');
                } else changeStep(step === 'factor' ? 'password' : 'email');
              }}
            >
              {socialFactor
                ? 'Back to sign in'
                : step === 'factor'
                  ? 'Back to password'
                  : 'Change email'}
            </button>
          )}
        </form>
        {step === 'email' && (
          <ProviderButtons
            providers={context.social_providers}
            pending={pending}
            onStart={startSocial}
          />
        )}
        <p className="text-sm text-neutral-400">
          New here?{' '}
          <Link className={link} href={`/portal/sign-up?tx=${tx}`}>
            Create an account
          </Link>
        </p>
        <footer className="text-xs leading-5 text-balance text-neutral-400">
          <p>
            By signing in, you agree to our{' '}
            <span className="text-neutral-200">Terms of Service</span> and{' '}
            <span className="text-neutral-200">Privacy Policy</span>.
          </p>
          <Link
            href="/portal/logout"
            className="mt-3 inline-block rounded underline-offset-4 hover:underline focus-visible:outline-2"
          >
            Manage SSO sessions
          </Link>
        </footer>
      </div>
    </>
  );
}
