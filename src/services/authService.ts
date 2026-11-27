import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { Profile } from '@/types/database';

export const USER_COLORS = [
  '#A855F7', // Electric Purple
  '#D946EF', // Neon Magenta
  '#38BDF8', // Sky Cyan
  '#34D399', // Emerald Mint
  '#FB7185', // Rose Pink
  '#FBBF24', // Warm Amber
  '#818CF8', // Indigo
  '#F472B6', // Pink
] as const;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

function usernameToInternalEmail(username: string): string {
  if (username.includes('@')) return username;
  return `${username}@spaira.local`;
}

export function validateUsername(raw: string): string | null {
  const clean = normalizeUsername(raw);
  if (clean.length < 3) {
    return 'Логин должен содержать минимум 3 символа (латиница, цифры, . _ -)';
  }
  if (clean.length > 32) {
    return 'Логин не должен превышать 32 символа';
  }
  return null;
}

export async function fetchUserProfile(userId: string): Promise<Profile | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    console.error('Failed to load profile:', error.message);
    return null;
  }
  return data as Profile | null;
}

export async function signInWithUsername(usernameRaw: string, password: string) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase не настроен. Добавьте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env');
  }

  const username = normalizeUsername(usernameRaw);
  const validationError = validateUsername(username);
  if (validationError) throw new Error(validationError);

  if (password.length < 6) {
    throw new Error('Пароль должен содержать минимум 6 символов');
  }

  const email = usernameToInternalEmail(username);
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    if (error.message.includes('Invalid login credentials')) {
      throw new Error('Неверный логин или пароль');
    }
    throw new Error(error.message);
  }

  const profile = data.user ? await fetchUserProfile(data.user.id) : null;
  return { user: data.user, profile };
}

export async function signUpWithUsername(params: {
  usernameRaw: string;
  password: string;
  displayName?: string;
  colorHex: string;
}) {
  if (!isSupabaseConfigured) {
    throw new Error('Supabase не настроен. Добавьте VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в .env');
  }

  const username = normalizeUsername(params.usernameRaw);
  const validationError = validateUsername(username);
  if (validationError) throw new Error(validationError);

  if (params.password.length < 6) {
    throw new Error('Пароль должен содержать минимум 6 символов');
  }

  const displayName = (params.displayName?.trim() || username).slice(0, 32);
  const email = usernameToInternalEmail(username);

  const { data, error } = await supabase.auth.signUp({
    email,
    password: params.password,
    options: {
      data: {
        username,
        display_name: displayName,
        color_hex: params.colorHex,
      },
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes('already registered')) {
      throw new Error('Этот логин уже занят');
    }
    throw new Error(error.message);
  }

  if (!data.user) {
    throw new Error('Не удалось создать аккаунт');
  }

  if (!data.session) {
    throw new Error(
      'Аккаунт создан, но требуется отключение подтверждения email в настройках Supabase Auth (Confirm email = OFF).'
    );
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .upsert({
      id: data.user.id,
      username,
      display_name: displayName,
      color_hex: params.colorHex,
    })
    .select()
    .single();

  if (profileError) {
    throw new Error(`Ошибка сохранения профиля: ${profileError.message}`);
  }

  return { user: data.user, profile: profile as Profile };
}

export async function signOutUser() {
  if (!isSupabaseConfigured) return;
  await supabase.auth.signOut();
}
