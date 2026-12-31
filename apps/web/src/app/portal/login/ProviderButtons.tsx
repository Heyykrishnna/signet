import type { SocialProvider } from '$lib/api/portal';

function GoogleIcon() {
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.27-2.09 3.57-5.17 3.57-8.85Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.92-2.88l-3.87-3A7.2 7.2 0 0 1 12 19.27a7.27 7.27 0 0 1-6.82-5.03h-4v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.18 14.24a7.24 7.24 0 0 1 0-4.48v-3.1h-4a12.02 12.02 0 0 0 0 10.68Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.73c1.77 0 3.35.61 4.6 1.8l3.44-3.44A11.53 11.53 0 0 0 12 0 12 12 0 0 0 1.18 6.66l4 3.1A7.27 7.27 0 0 1 12 4.73Z"
      />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg aria-hidden="true" width="19" height="19" fill="currentColor" viewBox="0 0 16 16">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.65 7.65 0 0 1 8 3.86c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

const options = [
  { id: 'google', label: 'Google', Icon: GoogleIcon },
  { id: 'github', label: 'GitHub', Icon: GitHubIcon }
] as const;

export function ProviderButtons({
  providers,
  pending,
  onStart
}: {
  providers: string[];
  pending: SocialProvider | null;
  onStart: (provider: SocialProvider) => void;
}) {
  const enabled = options.filter(({ id }) => providers.includes(id));
  if (!enabled.length) return null;
  return (
    <div
      role="group"
      aria-label="Sign in with a provider"
      className="flex flex-col gap-3 border-t border-white/10 pt-6"
    >
      {enabled.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-busy={pending === id}
          disabled={pending !== null}
          onClick={() => onStart(id)}
          className="flex min-h-13 w-full cursor-pointer touch-manipulation items-center justify-center gap-2.5 rounded-full bg-[#262626] px-3 text-sm text-neutral-200 outline-offset-4 transition-[opacity,scale] duration-150 ease-out select-none hover:opacity-80 focus-visible:outline-2 disabled:cursor-wait disabled:opacity-60 motion-safe:active:not-focus-visible:scale-97 sm:text-[15px]"
        >
          <Icon />
          {pending === id ? `Opening ${label}…` : `Continue with ${label}`}
        </button>
      ))}
    </div>
  );
}
