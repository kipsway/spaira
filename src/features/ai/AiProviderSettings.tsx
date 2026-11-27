import { useEffect, useState, type FormEvent } from 'react';
import {
  DEFAULT_MODELS,
  deleteAiProvider,
  getAiProviderMeta,
  saveAiProvider,
  verifyAiProvider,
  type AiProviderMeta,
  type AiProviderType,
} from '@/services/aiService';
import './AiProviderSettings.css';

interface AiProviderSettingsProps {
  spaceId: string;
  isOwner: boolean;
}

const PROVIDER_LABELS: Record<AiProviderType, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  custom: 'Кастомный URL',
};

export function AiProviderSettings({ spaceId, isOwner }: AiProviderSettingsProps) {
  const [meta, setMeta] = useState<AiProviderMeta | null>(null);
  const [providerType, setProviderType] = useState<AiProviderType>('gemini');
  const [modelName, setModelName] = useState<string>(DEFAULT_MODELS.gemini[0]);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAiProviderMeta(spaceId)
      .then((m) => {
        if (m) {
          setMeta(m);
          setProviderType(m.provider_type);
          setModelName(m.model_name);
          setBaseUrl(m.base_url || '');
        }
      })
      .catch(() => {
        // Edge Function may not be deployed yet in local dev
      });
  }, [spaceId]);

  const handleSelectProvider = (next: AiProviderType) => {
    setProviderType(next);
    setModelName(DEFAULT_MODELS[next][0] || '');
    setError(null);
    setStatusMsg(null);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOwner || !apiKey.trim() || !modelName.trim()) return;
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      const saved = await saveAiProvider({
        spaceId,
        providerType,
        baseUrl: providerType === 'custom' ? baseUrl : undefined,
        modelName,
        apiKey,
      });
      setMeta(saved);
      setApiKey('');
      setStatusMsg('Конфигурация сохранена на сервере (ключ зашифрован).');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setLoading(true);
    setError(null);
    setStatusMsg(null);
    try {
      await verifyAiProvider(spaceId);
      setStatusMsg('Подключение проверено и активно.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Проверка не пройдена');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    setLoading(true);
    try {
      await deleteAiProvider(spaceId);
      setMeta(null);
      setStatusMsg('Провайдер отключён.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось отключить');
    } finally {
      setLoading(false);
    }
  };

  if (!isOwner) {
    return (
      <div className="ai-settings-card">
        <h3 className="ai-settings-title">Нейросеть комнаты</h3>
        <div className="ai-settings-status">
          {meta
            ? `Подключено: ${PROVIDER_LABELS[meta.provider_type]} · ${meta.model_name}`
            : 'Владелец ещё не подключил нейросеть.'}
        </div>
      </div>
    );
  }

  return (
    <form className="ai-settings-card" onSubmit={handleSave}>
      <h3 className="ai-settings-title">Подключение нейросети</h3>

      <div className="ai-settings-chips">
        {(Object.keys(PROVIDER_LABELS) as AiProviderType[]).map((type) => (
          <button
            key={type}
            type="button"
            className={`ai-settings-chip ${providerType === type ? 'ai-settings-chip--active' : ''}`}
            onClick={() => handleSelectProvider(type)}
          >
            {PROVIDER_LABELS[type]}
          </button>
        ))}
      </div>

      {providerType === 'custom' && (
        <input
          type="url"
          className="ai-settings-input"
          placeholder="HTTPS URL (OpenAI-compatible)"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          required
        />
      )}

      <input
        type="text"
        className="ai-settings-input"
        placeholder="Название модели (например, gemini-2.5-flash)"
        value={modelName}
        onChange={(e) => setModelName(e.target.value)}
        list={`models-${providerType}`}
        required
      />
      <datalist id={`models-${providerType}`}>
        {DEFAULT_MODELS[providerType].map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <input
        type="password"
        className="ai-settings-input"
        placeholder={meta ? 'Новый API-ключ (для замены)' : 'API-ключ (хранится только на сервере)'}
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        required={!meta}
      />

      {meta && (
        <div className="ai-settings-status">
          Текущий: {PROVIDER_LABELS[meta.provider_type]} · {meta.model_name} ({meta.validation_status})
        </div>
      )}

      {statusMsg && <div className="ai-settings-status" style={{ color: '#86efac' }}>{statusMsg}</div>}
      {error && <div className="ai-settings-status" style={{ color: '#fca5a5' }}>{error}</div>}

      <div className="ai-settings-actions">
        <button type="submit" className="ai-settings-save" disabled={loading || !apiKey.trim()}>
          Сохранить
        </button>
        {meta && (
          <>
            <button type="button" className="ai-settings-verify" onClick={handleVerify} disabled={loading}>
              Проверить
            </button>
            <button
              type="button"
              className="ai-settings-verify"
              style={{ color: '#fca5a5' }}
              onClick={handleDelete}
              disabled={loading}
            >
              Удалить
            </button>
          </>
        )}
      </div>
    </form>
  );
}
