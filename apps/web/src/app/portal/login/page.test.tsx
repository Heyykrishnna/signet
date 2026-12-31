import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '$lib/api/client';
import { portalApi, type PortalTransactionContext } from '$lib/api/portal';
import PortalLoginPage from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(window.location.search || 'tx=one')
}));

afterEach(() => {
  vi.restoreAllMocks();
  push.mockReset();
  window.history.replaceState(null, '', '/');
});

async function openLogin(providers: string[], label = 'Email address') {
  const context: PortalTransactionContext = {
    tx_id: 'one',
    application_name: 'Studio',
    application_slug: 'studio',
    environment_kind: 'development',
    enrollment_policy: 'auto_join',
    branding: {},
    scopes: [],
    redirect_uri: 'https://example.com/callback',
    csrf_token: 'test-csrf',
    requires_consent: false,
    active_user: null,
    social_providers: providers
  };
  vi.spyOn(portalApi, 'getTransaction').mockResolvedValue(context);
  render(<PortalLoginPage />);
  return screen.findByLabelText(label);
}

it.each([
  { providers: [] },
  { providers: ['github'] },
  { providers: ['google'] },
  { providers: ['google', 'github'] },
  { providers: ['unsupported'] }
])('shows only enabled supported provider icons for $providers', async ({ providers }) => {
  await openLogin(providers);
  for (const name of ['Google', 'GitHub']) {
    expect(
      Boolean(screen.queryByRole('button', { name: `Continue with ${name}` })?.querySelector('svg'))
    ).toBe(providers.includes(name.toLowerCase()));
  }
  expect(Boolean(screen.queryByRole('group', { name: 'Sign in with a provider' }))).toBe(
    providers.some((p) => p === 'google' || p === 'github')
  );
});

it('keeps the transaction through email edits, password and second factor', async () => {
  const login = vi
    .spyOn(portalApi, 'login')
    .mockRejectedValueOnce(
      new ApiError(401, 'Code required', { error: { code: 'SECOND_FACTOR_REQUIRED' } })
    )
    .mockResolvedValueOnce({ action: 'consent' });
  const email = await openLogin([]);
  fireEvent.change(email, { target: { value: 'test@example.com' } });
  fireEvent.click(screen.getByText('Continue'));
  expect(login).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Change email'));
  expect(screen.getByLabelText('Email address')).toHaveValue('test@example.com');
  fireEvent.click(screen.getByText('Continue'));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByText('Sign in'));
  fireEvent.change(await screen.findByLabelText('Six-digit verification code'), {
    target: { value: '123456' }
  });
  fireEvent.click(screen.getByText('Verify'));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/portal/consent?tx=one'));
  expect(login).toHaveBeenLastCalledWith('one', {
    email: 'test@example.com',
    password: 'test-password',
    csrf_token: 'test-csrf',
    second_factor_code: '123456'
  });
});

it.each(['Google', 'GitHub'])(
  'starts %s with the transaction CSRF token and rejects unexpected destinations',
  async (name) => {
    const start = vi
      .spyOn(portalApi, 'startSocial')
      .mockResolvedValue({ authorization_url: 'https://example.com/invalid' });
    await openLogin(['google', 'github']);
    fireEvent.click(screen.getByRole('button', { name: `Continue with ${name}` }));
    expect(screen.getByText(`Opening ${name}…`)).toBeDisabled();
    expect(start).toHaveBeenCalledWith('one', name.toLowerCase(), 'test-csrf');
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to open');
    expect(screen.getByText('Continue with Google')).toBeEnabled();
    expect(screen.getByText('Continue with GitHub')).toBeEnabled();
  }
);

it('resumes social MFA without sending a password', async () => {
  window.history.replaceState(null, '', '/portal/login?tx=one&social=factor');
  const verify = vi.spyOn(portalApi, 'verifySocialFactor').mockResolvedValue({ action: 'consent' });
  const login = vi.spyOn(portalApi, 'login');
  const input = await openLogin(['google'], 'Six-digit verification code');
  fireEvent.change(input, { target: { value: '123456' } });
  fireEvent.click(screen.getByText('Verify'));
  await waitFor(() => expect(push).toHaveBeenCalledWith('/portal/consent?tx=one'));
  expect(verify).toHaveBeenCalledWith('one', 'test-csrf', '123456');
  expect(login).not.toHaveBeenCalled();
});
