import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { controlApi } from '$lib/api/control';
import { KeysDomainsPanel } from './KeysDomainsPanel';

afterEach(() => {
  vi.restoreAllMocks();
});

it('creates production secret keys with users:read and sessions:read defaults and displays scopes', async () => {
  const createCredential = vi.spyOn(controlApi, 'createCredential').mockResolvedValue({
    credential: {
      id: 'cred-1',
      environment_id: 'env-prod',
      credential_type: 'secret',
      key_prefix: 'sk_live_',
      public_key: null,
      name: 'Render Backend',
      scopes: ['users:read', 'users:write', 'sessions:read', 'sessions:revoke', 'sync:read'],
      last_used_at: null,
      expires_at: null,
      revoked_at: null,
      created_at: '2026-12-31T00:00:00Z'
    },
    secret_plaintext: 'sk_live_testsecret'
  });
  const onReload = vi.fn().mockResolvedValue(undefined);

  render(
    <KeysDomainsPanel
      appId="app-1"
      appName="DevClub"
      envKind="production"
      credentials={[
        {
          id: 'cred-existing',
          environment_id: 'env-prod',
          credential_type: 'secret',
          key_prefix: 'sk_live_',
          public_key: null,
          name: 'Legacy Production Key',
          scopes: ['users:read', 'sync:read'],
          last_used_at: null,
          expires_at: null,
          revoked_at: null,
          created_at: '2026-12-31T00:00:00Z'
        }
      ]}
      domains={[]}
      canMutate
      canDeleteApp={false}
      onReload={onReload}
      onAppDeleted={vi.fn().mockResolvedValue(undefined)}
    />
  );

  expect(screen.getByText('Legacy Production Key')).toBeVisible();
  expect(screen.getAllByText('users:read').length).toBeGreaterThan(0);

  fireEvent.change(screen.getByPlaceholderText('Key label (e.g. Backend Sync Worker)'), {
    target: { value: 'Render Backend' }
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create Key' }));

  await waitFor(() =>
    expect(createCredential).toHaveBeenCalledWith('app-1', 'production', {
      credential_type: 'secret',
      name: 'Render Backend',
      scopes: ['users:read', 'users:write', 'sessions:read', 'sessions:revoke', 'sync:read']
    })
  );
  await waitFor(() => expect(onReload).toHaveBeenCalled());
});
