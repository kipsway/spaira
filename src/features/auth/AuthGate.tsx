import { useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  USER_COLORS,
  signInWithUsername,
  signUpWithUsername,
} from '@/services/authService';
import { useAppStore } from '@/store/useAppStore';
import './AuthGate.css';

type AuthMode = 'login' | 'register';

export function AuthGate() {
  const setAuth = useAppStore((s) => s.setAuth);

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [colorHex, setColorHex] = useState<string>(USER_COLORS[0]);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleModeSwitch = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        const { user, profile } = await signInWithUsername(username, password);
        setAuth(user, profile);
      } else {
        const { user, profile } = await signUpWithUsername({
          usernameRaw: username,
          password,
          displayName,
          colorHex,
        });
        setAuth(user, profile);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Произошла ошибка входа');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-gate" role="dialog" aria-modal="true" aria-label="Авторизация SPAIRA">
      <div className="auth-container">
        <div className="auth-brand">
          <div className="auth-orb" aria-hidden="true" />
          <h1 className="auth-title">SPAIRA</h1>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            className={`auth-tab ${mode === 'login' ? 'auth-tab--active' : ''}`}
            onClick={() => handleModeSwitch('login')}
          >
            Вход
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={`auth-tab ${mode === 'register' ? 'auth-tab--active' : ''}`}
            onClick={() => handleModeSwitch('register')}
          >
            Регистрация
          </button>
        </div>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-field">
            <input
              type="text"
              className="auth-input"
              placeholder="Логин"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={loading}
              required
            />
          </div>

          <div className="auth-field">
            <div className="auth-input-wrap">
              <input
                type={showPassword ? 'text' : 'password'}
                className="auth-input auth-input--with-icon"
                placeholder="Пароль"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                required
              />
              <button
                type="button"
                className="auth-eye-btn"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {mode === 'register' && (
            <>
              <div className="auth-field">
                <input
                  type="text"
                  className="auth-input"
                  placeholder="Имя в комнате (необязательно)"
                  maxLength={32}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  disabled={loading}
                />
              </div>

              <div className="auth-colors" aria-label="Индивидуальный цвет">
                {USER_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`auth-color-dot ${
                      colorHex === color ? 'auth-color-dot--active' : ''
                    }`}
                    style={{
                      backgroundColor: color,
                      boxShadow: colorHex === color ? `0 0 12px ${color}` : undefined,
                    }}
                    onClick={() => setColorHex(color)}
                    aria-label={`Выбрать цвет ${color}`}
                  />
                ))}
              </div>
            </>
          )}

          {!isSupabaseConfigured && (
            <div className="auth-notice">
              Добавьте <code>VITE_SUPABASE_URL</code> и <code>VITE_SUPABASE_ANON_KEY</code> в{' '}
              <code>.env</code> для входа в систему.
            </div>
          )}

          {error && <div className="auth-error">{error}</div>}

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? 'Загрузка...' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}
          </button>
        </form>
      </div>
    </div>
  );
}
