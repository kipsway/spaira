import { useState } from 'react';
import { Copy, RefreshCw, Trash2, UserMinus, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import { AiProviderSettings } from '@/features/ai/AiProviderSettings';
import { signOutUser } from '@/services/authService';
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
        colorHex: '#FFFFFF',
      });
      setMembers(
        members.map((m) =>
          m.id === myMember.id
            ? { ...m, nickname: nickname.trim() || m.nickname, color_hex: '#FFFFFF' }
            : m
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
            <span className="settings-title">{currentSpace.title}</span>
            <button type="button" onClick={onClose} aria-label="Закрыть настройки">
              <X size={20} color="#a1a1aa" />
            </button>
          </div>

          <section className="settings-section">
            <span className="settings-label">Имя в комнате</span>
            <div className="settings-row">
              <input
                type="text"
                className="ai-settings-input"
                style={{ flex: 1, minWidth: 0 }}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={32}
              />
              <button
                type="button"
                className="settings-btn-chip"
                onClick={handleSaveProfile}
                disabled={busy}
              >
                Сохранить
              </button>
            </div>
          </section>

          <section className="settings-section">
            <span className="settings-label">Приглашения ({members.length} / 10)</span>
            <div className="settings-row">
              <code style={{ fontSize: '0.9375rem', color: '#ffffff', letterSpacing: '0.08em' }}>
                {currentSpace.invite_code}
              </code>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="settings-btn-chip" onClick={handleCopyInvite}>
                  <Copy size={13} />
                  {copied ? 'Скопировано' : 'Ссылка'}
                </button>
                {isOwner && (
                  <button
                    type="button"
                    className="settings-btn-chip"
                    onClick={handleRegenerate}
                    aria-label="Обновить код"
                  >
                    <RefreshCw size={13} />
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

          <section className="settings-section">
            <span className="settings-label">Участники</span>
            {members.map((m) => (
              <div key={m.id} className="settings-member-row">
                <span>
                  {m.nickname}
                  {m.role === 'owner' ? ' · владелец' : ''}
                </span>
                {isOwner && m.user_id !== user.id && (
                  <button
                    type="button"
                    onClick={() => handleKick(m)}
                    aria-label={`Исключить ${m.nickname}`}
                    style={{ color: '#f87171' }}
                  >
                    <UserMinus size={16} />
                  </button>
                )}
              </div>
            ))}
          </section>

          {isOwner && (
            <section className="settings-section">
              <span className="settings-label">Заставка</span>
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

          <AiProviderSettings spaceId={currentSpace.id} isOwner={isOwner} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6 }}>
            <button
              type="button"
              className="settings-btn-chip"
              style={{ height: 'var(--ctrl-h)', width: '100%' }}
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
                <Trash2 size={15} />
                {confirmDelete ? 'Нажмите ещё раз для удаления' : 'Удалить комнату'}
              </button>
            )}

            <button
              type="button"
              className="settings-btn-chip"
              style={{ height: 'var(--ctrl-h)', width: '100%', color: '#71717a' }}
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
