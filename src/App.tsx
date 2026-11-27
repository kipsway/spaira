import { useEffect, useState } from 'react';
import { AuthGate } from '@/features/auth/AuthGate';
import { LobbyHub } from '@/features/lobby/LobbyHub';
import { SpacesShell } from '@/features/spaces/SpacesShell';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { fetchUserProfile } from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';

function getInviteFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  return params.get('invite');
}

export function App() {
  const { authReady, user, currentSpace, setAuth, setAuthReady, setIsOnline, resetSession } =
    useAppStore();

  const [initialInviteCode] = useState<string | null>(() => getInviteFromUrl());

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setIsOnline]);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthReady(true);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return;
      if (session?.user) {
        const userProfile = await fetchUserProfile(session.user.id);
        if (mounted) setAuth(session.user, userProfile);
      } else {
        setAuth(null, null);
      }
      if (mounted) setAuthReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!mounted) return;
      if (session?.user) {
        const userProfile = await fetchUserProfile(session.user.id);
        if (mounted) setAuth(session.user, userProfile);
      } else {
        resetSession();
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [setAuth, setAuthReady, resetSession]);

  if (!authReady) {
    return (
      <main
        style={{
          width: '100%',
          height: '100%',
          backgroundColor: '#000000',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            width: 10,
            height: 10,
            borderRadius: '9999px',
            backgroundColor: '#a855f7',
            boxShadow: '0 0 18px rgba(168, 85, 247, 0.85)',
          }}
        />
      </main>
    );
  }

  // Mandatory authentication barrier: nothing is accessible until signed in.
  if (!user) {
    return <AuthGate />;
  }

  // Lobby Hub: create or join a space (up to 10 members)
  if (!currentSpace) {
    return <LobbyHub initialInviteCode={initialInviteCode} />;
  }

  // Main 5-space cyclic vertical shell
  return <SpacesShell />;
}
