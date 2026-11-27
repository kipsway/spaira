// Supabase Edge Function: Deterministic Group Game Engine (FSM)
// Enforces secret roles (RLS-isolated in game_private_states), turn validation,
// night/day/voting phases, and win conditions without relying on LLM state.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.47.10';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const rand = new Uint32Array(1);
    crypto.getRandomValues(rand);
    const j = rand[0] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authErr,
    } = jwt ? await userClient.auth.getUser(jwt) : await userClient.auth.getUser();

    if (authErr || !user) {
      return jsonResponse({ error: 'Требуется авторизация' }, 401);
    }

    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const { action, spaceId, sessionId } = body;

    const { data: me } = await userClient
      .from('members')
      .select('id, role, nickname')
      .eq('space_id', spaceId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!me) {
      return jsonResponse({ error: 'Вы не состоите в этой комнате' }, 403);
    }

    if (action === 'start_session') {
      const gameType = body.gameType || 'mafia';
      const { data: members } = await admin
        .from('members')
        .select('id, nickname, color_hex')
        .eq('space_id', spaceId)
        .order('joined_at', { ascending: true });

      const playerList = members || [];
      if (playerList.length < 3) {
        return jsonResponse({ error: 'Для групповой игры нужно минимум 3 участника' }, 400);
      }

      // Close any previous active sessions
      await admin
        .from('game_sessions')
        .update({ status: 'finished', finished_at: new Date().toISOString() })
        .eq('space_id', spaceId)
        .eq('status', 'active');

      const publicState = {
        gameName: gameType === 'mafia' ? 'МАФИЯ' : String(gameType).toUpperCase(),
        round: 1,
        aliveIds: playerList.map((p) => p.id),
        eliminatedIds: [] as string[],
        summary: 'Город засыпает. Игроки получили свои тайные роли.',
      };

      const { data: session, error: sessErr } = await admin
        .from('game_sessions')
        .insert({
          space_id: spaceId,
          status: 'active',
          current_phase: 'night',
          public_state: publicState,
        })
        .select()
        .single();

      if (sessErr) throw new Error(sessErr.message);

      // Assign roles cryptographically
      const shuffled = shuffleArray(playerList);
      const mafiaCount = playerList.length >= 7 ? 2 : 1;
      const privateRows = shuffled.map((p, idx) => {
        let secretRole = 'citizen';
        if (idx < mafiaCount) secretRole = 'mafia';
        else if (idx === mafiaCount) secretRole = 'detective';
        else if (idx === mafiaCount + 1 && playerList.length >= 4) secretRole = 'doctor';

        return {
          session_id: session.id,
          member_id: p.id,
          secret_role: secretRole,
          private_data: {},
        };
      });

      await admin.from('game_private_states').insert(privateRows);

      await admin.from('messages').insert({
        space_id: spaceId,
        sender_id: me.id,
        message_type: 'game_card',
        content: `Игра «${publicState.gameName}» началась! Ночь 1. Откройте панель сверху, чтобы узнать свою роль.`,
      });

      return jsonResponse({ session });
    }

    if (action === 'submit_action') {
      const { targetMemberId } = body;
      const { data: session } = await admin
        .from('game_sessions')
        .select('*')
        .eq('id', sessionId)
        .single();

      if (!session || session.status !== 'active') {
        return jsonResponse({ error: 'Игровая сессия не активна' }, 400);
      }

      const aliveIds = (session.public_state?.aliveIds as string[]) || [];
      if (!aliveIds.includes(me.id)) {
        return jsonResponse({ error: 'Вы уже выбыли из игры' }, 403);
      }
      if (!aliveIds.includes(targetMemberId)) {
        return jsonResponse({ error: 'Недопустимая цель' }, 400);
      }

      const { data: priv } = await admin
        .from('game_private_states')
        .select('*')
        .eq('session_id', sessionId)
        .eq('member_id', me.id)
        .single();

      if (!priv) return jsonResponse({ error: 'Роль не найдена' }, 404);

      if (session.current_phase === 'night' && priv.secret_role === 'citizen') {
        return jsonResponse({ error: 'Мирный житель спит ночью' }, 400);
      }

      await admin
        .from('game_private_states')
        .update({
          private_data: {
            ...(priv.private_data || {}),
            pendingTargetId: targetMemberId,
            phase: session.current_phase,
          },
        })
        .eq('id', priv.id);

      return jsonResponse({ ok: true });
    }

    if (action === 'advance_phase') {
      const { data: session } = await admin
        .from('game_sessions')
        .select('*')
        .eq('id', sessionId)
        .single();

      if (!session || session.status !== 'active') {
        return jsonResponse({ error: 'Сессия не активна' }, 400);
      }

      const { data: privs } = await admin
        .from('game_private_states')
        .select('*')
        .eq('session_id', sessionId);

      const states = privs || [];
      let aliveIds: string[] = [...(session.public_state?.aliveIds || [])];
      let eliminatedIds: string[] = [...(session.public_state?.eliminatedIds || [])];
      let round: number = session.public_state?.round || 1;
      let nextPhase = session.current_phase;
      let summary = '';
      let winnerTeam: string | null = null;

      if (session.current_phase === 'night') {
        const mafiaChoice = states.find(
          (s) => s.secret_role === 'mafia' && s.private_data?.phase === 'night'
        )?.private_data?.pendingTargetId;
        const doctorChoice = states.find(
          (s) => s.secret_role === 'doctor' && s.private_data?.phase === 'night'
        )?.private_data?.pendingTargetId;

        if (mafiaChoice && mafiaChoice !== doctorChoice && aliveIds.includes(mafiaChoice)) {
          aliveIds = aliveIds.filter((id) => id !== mafiaChoice);
          eliminatedIds.push(mafiaChoice);
          summary = 'Наступило утро. Ночью город потерял одного жителя.';
        } else {
          summary = 'Наступило мирное утро — этой ночью никто не пострадал.';
        }

        // Send detective private check result
        const detective = states.find(
          (s) => s.secret_role === 'detective' && s.private_data?.phase === 'night'
        );
        if (detective?.private_data?.pendingTargetId) {
          const checked = states.find((s) => s.member_id === detective.private_data.pendingTargetId);
          await admin
            .from('game_private_states')
            .update({
              private_data: {
                lastCheckResult: checked?.secret_role === 'mafia' ? 'МАФИЯ' : 'НЕ МАФИЯ',
              },
            })
            .eq('id', detective.id);
        }

        nextPhase = 'voting';
      } else if (session.current_phase === 'voting') {
        const votes = new Map<string, number>();
        for (const s of states) {
          if (aliveIds.includes(s.member_id) && s.private_data?.phase === 'voting') {
            const t = s.private_data?.pendingTargetId as string | undefined;
            if (t) votes.set(t, (votes.get(t) || 0) + 1);
          }
        }

        let topTarget: string | null = null;
        let topVotes = 0;
        for (const [targetId, count] of votes.entries()) {
          if (count > topVotes) {
            topVotes = count;
            topTarget = targetId;
          }
        }

        if (topTarget && aliveIds.includes(topTarget)) {
          aliveIds = aliveIds.filter((id) => id !== topTarget);
          eliminatedIds.push(topTarget);
          summary = 'По итогам голосования город исключил подозреваемого.';
        } else {
          summary = 'Голосование не выявило большинства — никто не исключён.';
        }

        round += 1;
        nextPhase = 'night';
      }

      // Check win conditions
      const aliveMafia = states.filter(
        (s) => s.secret_role === 'mafia' && aliveIds.includes(s.member_id)
      ).length;
      const aliveOthers = aliveIds.length - aliveMafia;

      if (aliveMafia === 0) {
        winnerTeam = 'Мирные жители';
        nextPhase = 'finished';
      } else if (aliveMafia >= aliveOthers) {
        winnerTeam = 'Мафия';
        nextPhase = 'finished';
      }

      const nextStatus = winnerTeam ? 'finished' : 'active';
      const updatedPublicState = {
        ...session.public_state,
        round,
        aliveIds,
        eliminatedIds,
        summary: winnerTeam ? `Игра окончена! Победила команда: ${winnerTeam}.` : summary,
      };

      const { data: updatedSession } = await admin
        .from('game_sessions')
        .update({
          status: nextStatus,
          current_phase: nextPhase,
          public_state: updatedPublicState,
          winner_team: winnerTeam,
          finished_at: winnerTeam ? new Date().toISOString() : null,
        })
        .eq('id', sessionId)
        .select()
        .single();

      await admin.from('messages').insert({
        space_id: spaceId,
        sender_id: me.id,
        message_type: 'game_card',
        content: updatedPublicState.summary,
      });

      return jsonResponse({ session: updatedSession });
    }

    if (action === 'end_session') {
      await admin
        .from('game_sessions')
        .update({ status: 'finished', current_phase: 'finished', finished_at: new Date().toISOString() })
        .eq('id', sessionId);
      return jsonResponse({ ok: true });
    }

    return jsonResponse({ error: 'Неизвестное действие движка' }, 400);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Ошибка игрового движка' },
      500
    );
  }
});
