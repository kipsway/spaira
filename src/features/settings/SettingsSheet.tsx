import { useState } from 'react';
import { Copy, RefreshCw, Trash2, UserMinus, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import { AiProviderSettings } from '@/features/ai/AiProviderSettings';
import { USER_COLORS, signOutUser } from '@/services/authService';
import {
  buildInviteUrl,
  deleteSpaceCompletely,
  kickMemberFromSpace,
  leaveSpace,
  regenerateInviteCode,
  toggleInvitesEnabled,
  updateMemberAppearance,
  updateSpaceSplash,
} from '@/services/spaceService';
import { useAppStore } from '@/store/useAppStore';
import type { Member } from '@/types/database';
import './SettingsSheet.css';

const SPLASH_PRESETS = [
  ['particles_ring', 'Кольца'],
  ['heart', 'Сердце'],
  ['rose', 'Роза'],
  ['stardust', 'Звёзды'],
  ['snow', 'Снег'],
  ['none', 'Только имя'],
] as const;

interface SettingsSheetProps {
  onClose: () => void;
}

export function SettingsSheet({ onClose }: SettingsSheetProps) {
  const {
    user,
    currentSpace,
    members,
    setCurrentSpace,
    setMembers,
    resetSession,
  } = useAppStore();

  const myMember = members.find((m) => m.user_id === user?.id) ?? null;
  const isOwner = Boolean(currentSpace && user && currentSpace.owner_id === user.id);

  const [nickname, setNickname] = useState(myMember?.nickname || '');
  const [colorHex, setColorHex] = useState(myMember?.color_hex || USER_COLORS[0]);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!currentSpace || !user || !myMember) return null;

  const handleSaveProfile = async () => {
    setBusy(true);
    try {
      await updateMemberAppearance({
        memberId: myMember.id,
        userId: user.id,
        nickname,
        colorHex,
      });
      setMembers(
        members.map((m) =>
          m.id === myMember.id ? { ...m, nickname: nickname.trim() || m.nickname, color_hex: colorHex } : m
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    const link = buildInviteUrl(currentSpace.invite_code);
    if (navigator.share) {
      try {
        await navigator.share({ title: currentSpace.title, url: link });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleRegenerate = async () => {
    const nextCode = await regenerateInviteCode(currentSpace.id);
    setCurrentSpace({ ...currentSpace, invite_code: nextCode, invites_enabled: true });
  };

  const handleToggleInvites = async () => {
    const next = !(currentSpace.invites_enabled ?? true);
    await toggleInvitesEnabled(currentSpace.id, next);
    setCurrentSpace({ ...currentSpace, invites_enabled: next });
  };

  const handleKick = async (target: Member) => {
    await kickMemberFromSpace(currentSpace, target);
    setMembers(members.filter((m) => m.id !== target.id));
  };

  const handleLeave = async () => {
    await leaveSpace(currentSpace, user.id);
    setCurrentSpace(null);
    setMembers([]);
    onClose();
  };

  const handleDeleteRoom = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    await deleteSpaceCompletely(currentSpace.id);
    setCurrentSpace(null);
    setMembers([]);
    onClose();
  };

  const handleSignOut = async () => {
    await signOutUser();
    resetSession();
    onClose();
  };

  return (
    <Portal>
      <div className="settings-overlay" onClick={onClose}>
      <div className="settings-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <span style={{ fontWeight: 600, fontSize: '1rem' }}>Настройки · {currentSpace.title}</span>
          <button type="button" onClick={onClose} aria-label="Закрыть настройки">
            <X size={20} color="#a1a1aa" />
          </button>
        </div>

        {/* Profile */}
        <section className="settings-section">
          <span className="settings-label">Мой профиль</span>
          <div className="settings-row">
            <input
              type="text"
              className="ai-settings-input"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={32}
            />
            <button type="button" className="settings-btn-chip" onClick={handleSaveProfile} disabled={busy}>
              Сохранить
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 4 }}>
            {USER_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColorHex(c)}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: '50%',
                  backgroundColor: c,
                  border: colorHex === c ? '2px solid #fff' : '2px solid transparent',
                }}
                aria-label={`Цвет ${c}`}
              />
            ))}
          </div>
        </section>

        {/* Invites */}
        <section className="settings-section">
          <span className="settings-label">Приглашения ({members.length} / 10)</span>
          <div className="settings-row">
            <code style={{ fontSize: '0.9375rem', color: '#a855f7' }}>{currentSpace.invite_code}</code>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="settings-btn-chip" onClick={handleCopyInvite}>
                <Copy size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                {copied ? 'Скопировано' : 'Ссылка'}
              </button>
              {isOwner && (
                <button type="button" className="settings-btn-chip" onClick={handleRegenerate}>
                  <RefreshCw size={12} />
                </button>
              )}
            </div>
          </div>
          {isOwner && (
            <button type="button" className="settings-btn-chip" onClick={handleToggleInvites}>
              {(currentSpace.invites_enabled ?? true) ? 'Отключить ссылку' : 'Включить ссылку'}
            </button>
          )}
        </section>

        {/* Members */}
        <section className="settings-section">
          <span className="settings-label">Участники</span>
          {members.map((m) => (
            <div key={m.id} className="settings-member-row">
              <span style={{ color: m.color_hex }}>
                {m.nickname} {m.role === 'owner' ? '· владелец' : ''}
              </span>
              {isOwner && m.user_id !== user.id && (
                <button
                  type="button"
                  onClick={() => handleKick(m)}
                  aria-label={`Исключить ${m.nickname}`}
                  style={{ color: '#fca5a5' }}
                >
                  <UserMinus size={15} />
                </button>
              )}
            </div>
          ))}
        </section>

        {/* Splash animation preset (owner) */}
        {isOwner && (
          <section className="settings-section">
            <span className="settings-label">Заставка (Экран №1)</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SPLASH_PRESETS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`settings-btn-chip ${
                    currentSpace.splash_animation_type === id ? 'settings-btn-chip--active' : ''
                  }`}
                  onClick={async () => {
                    await updateSpaceSplash(currentSpace.id, id, {});
                    setCurrentSpace({ ...currentSpace, splash_animation_type: id });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* AI Provider */}
        <AiProviderSettings spaceId={currentSpace.id} isOwner={isOwner} />

        {/* Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="settings-btn-chip"
            style={{ height: 40, borderRadius: 14 }}
            onClick={() => {
              setCurrentSpace(null);
              setMembers([]);
              onClose();
            }}
          >
            Сменить комнату
          </button>

          <button type="button" className="settings-danger-btn" onClick={handleLeave}>
            Покинуть комнату
          </button>

          {isOwner && (
            <button type="button" className="settings-danger-btn" onClick={handleDeleteRoom}>
              <Trash2 size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              {confirmDelete ? 'Нажмите ещё раз для удаления комнаты' : 'Удалить комнату'}
            </button>
          )}

          <button
            type="button"
            className="settings-btn-chip"
            style={{ height: 38, color: '#71717a' }}
            onClick={handleSignOut}
          >
            Выйти из аккаунта
          </button>
        </div>
      </div>
    </div>
    </Portal>
  );
}
