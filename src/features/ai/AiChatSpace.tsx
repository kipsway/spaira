import { useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, Sparkles } from 'lucide-react';
import { askSpairaCore } from '@/core/spairaCore';
import { useAppStore, type AiChatTurn } from '@/store/useAppStore';
import './AiChatSpace.css';

export function AiChatSpace() {
  const { user, currentSpace, members, activeSpaceIndex, aiTurnsBySpace, appendAiTurn } =
    useAppStore();

  const myMember = useMemo(
    () => members.find((m) => m.user_id === user?.id) ?? null,
    [members, user?.id]
  );

  const turns = currentSpace ? aiTurnsBySpace[currentSpace.id] || [] : [];
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = () => {
    requestAnimationFrame(() => {
      if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentSpace || !myMember || !input.trim() || loading) return;

    const userText = input.trim();
    setInput('');

    const userTurn: AiChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: userText,
    };

    const nextTurns = [...turns, userTurn];
    appendAiTurn(currentSpace.id, userTurn);
    setLoading(true);
    scrollToBottom();

    try {
      const { replyText, actionLogs } = await askSpairaCore({
        space: currentSpace,
        members,
        currentMember: myMember,
        activeSpaceIndex,
        history: nextTurns.map((t) => ({ role: t.role, content: t.content })),
      });

      appendAiTurn(currentSpace.id, {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: replyText,
        actionLogs,
      });
    } catch (err) {
      appendAiTurn(currentSpace.id, {
        id: `e-${Date.now()}`,
        role: 'assistant',
        content: err instanceof Error ? err.message : 'Не удалось получить ответ от ИИ',
      });
    } finally {
      setLoading(false);
      scrollToBottom();
    }
  };

  return (
    <div className="ai-space">
      <div className="ai-topbar">
        <div className="ai-pill-header">
          <Sparkles size={13} color="#a855f7" />
          <span>SPAIRA Core</span>
        </div>
      </div>

      <div ref={listRef} className="ai-messages" data-scroll-container="true">
        {turns.length === 0 ? (
          <div className="ai-empty">
            <Sparkles size={24} color="#a855f7" />
            <span>
              Спросите о чём угодно, попросите создать мини-игру, анимацию или запустить игру для
              всей комнаты.
            </span>
          </div>
        ) : (
          turns.map((turn) => (
            <div
              key={turn.id}
              className={`ai-msg ${turn.role === 'user' ? 'ai-msg--user' : 'ai-msg--assistant'}`}
            >
              {turn.content}
              {turn.actionLogs && turn.actionLogs.length > 0 && (
                <div className="ai-action-note">{turn.actionLogs.join(' · ')}</div>
              )}
            </div>
          ))
        )}
        {loading && (
          <div className="ai-msg ai-msg--assistant" style={{ color: '#a1a1aa' }}>
            Думаю...
          </div>
        )}
      </div>

      <form className="ai-input-bar" onSubmit={handleSubmit}>
        <input
          type="text"
          className="ai-input"
          placeholder="Написать нейросети..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading}
        />
        <button type="submit" className="ai-send-btn" disabled={!input.trim() || loading}>
          <ArrowUp size={18} />
        </button>
      </form>
    </div>
  );
}
