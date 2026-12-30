import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { controlApi } from '$lib/api/control';
import { InitialDeveloperContext, resetControlStore } from '$lib/stores/control';
import ControlLoginPage from './page';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock }),
  useSearchParams: () => new URLSearchParams(window.location.search)
}));

afterEach(() => {
  vi.restoreAllMocks();
  resetControlStore();
  replaceMock.mockReset();
  window.history.replaceState(null, '', '/');
});

it('keeps workspace navigation and password visibility in sync when switching modes', () => {
  window.history.replaceState(null, '', '/control/login?returnTo=%2Fcontrol%3Ftab%3Dteam');
  const { rerender } = render(<ControlLoginPage />);
  const password = screen.getByLabelText('Password');
  expect(password).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(password).toHaveAttribute('type', 'text');
  expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/control/login/recovery'
  );
  const signup = screen.getByRole('link', { name: 'Create a workspace' });
  window.history.replaceState(null, '', signup.getAttribute('href'));
  rerender(<ControlLoginPage />);
  expect(screen.getByLabelText('Your name')).toBeRequired();
  expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  expect(screen.queryByRole('link', { name: 'Forgot password?' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/control/login?returnTo=%2Fcontrol%3Ftab%3Dteam'
  );
});

it('redirects already signed-in developers away from the sign-up form', () => {
  window.history.replaceState(
    null,
    '',
    '/control/login?mode=signup&returnTo=%2Fcontrol%3Fview%3Dteam'
  );
  render(
    <InitialDeveloperContext.Provider
      value={{
        id: 'dev-1',
        email: 'ada@signet.dev',
        display_name: 'Ada Lovelace',
        email_verified: true,
        status: 'active',
        created_at: '2026-01-01T00:00:00Z'
      }}
    >
      <ControlLoginPage />
    </InitialDeveloperContext.Provider>
  );

  expect(screen.getByRole('status')).toHaveTextContent('Redirecting to your workspace…');
  expect(screen.queryByLabelText('Your name')).toBeNull();
  expect(screen.queryByLabelText('Email address')).toBeNull();
  expect(replaceMock).toHaveBeenCalledWith('/control?view=team');
});

it('requires email OTP verification before completing workspace sign-up', async () => {
  const signUpSpy = vi.spyOn(controlApi, 'signUp').mockResolvedValue({
    status: 'pending_verification',
    email: 'ada@signet.dev',
    message: 'Verification code sent to your email address'
  });
  const resendSpy = vi.spyOn(controlApi, 'resendSignUpOtp').mockResolvedValue({
    message: 'Verification code resent to your email address'
  });
  const verifySpy = vi.spyOn(controlApi, 'verifySignUp').mockResolvedValue({
    developer: {
      id: 'dev-2',
      email: 'ada@signet.dev',
      display_name: 'Ada Lovelace',
      email_verified: true,
      status: 'active',
      created_at: '2026-01-01T00:00:00Z'
    },
    token: 'dev-jwt'
  });

  window.history.replaceState(
    null,
    '',
    '/control/login?mode=signup&returnTo=%2Fcontrol%3Fview%3Dapps'
  );
  render(<ControlLoginPage />);

  fireEvent.change(screen.getByLabelText('Your name'), {
    target: { value: 'Ada Lovelace' }
  });
  fireEvent.change(screen.getByLabelText('Workspace name (optional)'), {
    target: { value: 'Analytical Engine' }
  });
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'ada@signet.dev' }
  });
  fireEvent.change(screen.getByLabelText('Password'), {
    target: { value: 'StrongPassword123!' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continue with email' }));

  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'Verify your email' })).toBeInTheDocument();
  });
  expect(signUpSpy).toHaveBeenCalledWith({
    email: 'ada@signet.dev',
    password: 'StrongPassword123!',
    display_name: 'Ada Lovelace',
    workspace_name: 'Analytical Engine'
  });
  expect(verifySpy).not.toHaveBeenCalled();
  expect(replaceMock).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Resend code' }));
  await waitFor(() => {
    expect(resendSpy).toHaveBeenCalledWith({ email: 'ada@signet.dev' });
  });

  fireEvent.change(screen.getByLabelText('Six-digit verification code'), {
    target: { value: '654321' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Verify & create workspace' }));

  await waitFor(() => {
    expect(verifySpy).toHaveBeenCalledWith({
      email: 'ada@signet.dev',
      code: '654321'
    });
  });
  expect(replaceMock).toHaveBeenCalledWith('/control?view=apps');
});
