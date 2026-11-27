import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';
import type { Member, Profile, Space, SpaceIndex } from '@/types/database';

export interface AiChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actionLogs?: string[];
}

interface AppState {
  // Auth (Mandatory, no guest mode)
  authReady: boolean;
  user: User | null;
  profile: Profile | null;

  // Navigation (5 vertical spaces, cyclic 1..5)
  activeSpaceIndex: SpaceIndex;
  isGestureLocked: boolean;

  // Active Lobby
  currentSpace: Space | null;
  members: Member[];
  isOnline: boolean;

  // Persistent AI chat history per space across swipes
  aiTurnsBySpace: Record<string, AiChatTurn[]>;

  // Actions
  setAuth: (user: User | null, profile: Profile | null) => void;
  setAuthReady: (ready: boolean) => void;
  setActiveSpaceIndex: (index: SpaceIndex) => void;
  nextSpace: () => void;
  prevSpace: () => void;
  setGestureLocked: (locked: boolean) => void;
  setCurrentSpace: (space: Space | null) => void;
  setMembers: (members: Member[]) => void;
  setIsOnline: (online: boolean) => void;
  appendAiTurn: (spaceId: string, turn: AiChatTurn) => void;
  resetSession: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  authReady: false,
  user: null,
  profile: null,

  activeSpaceIndex: 1,
  isGestureLocked: false,

  currentSpace: null,
  members: [],
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  aiTurnsBySpace: {},

  setAuth: (user, profile) => set({ user, profile }),
  setAuthReady: (authReady) => set({ authReady }),

  setActiveSpaceIndex: (activeSpaceIndex) => set({ activeSpaceIndex }),
  nextSpace: () =>
    set((state) => ({
      activeSpaceIndex: (state.activeSpaceIndex === 5 ? 1 : state.activeSpaceIndex + 1) as SpaceIndex,
    })),
  prevSpace: () =>
    set((state) => ({
      activeSpaceIndex: (state.activeSpaceIndex === 1 ? 5 : state.activeSpaceIndex - 1) as SpaceIndex,
    })),

  setGestureLocked: (isGestureLocked) => set({ isGestureLocked }),
  setCurrentSpace: (currentSpace) => set({ currentSpace }),
  setMembers: (members) => set({ members }),
  setIsOnline: (isOnline) => set({ isOnline }),
  appendAiTurn: (spaceId, turn) =>
    set((state) => ({
      aiTurnsBySpace: {
        ...state.aiTurnsBySpace,
        [spaceId]: [...(state.aiTurnsBySpace[spaceId] || []), turn],
      },
    })),
  resetSession: () =>
    set({
      user: null,
      profile: null,
      currentSpace: null,
      members: [],
      activeSpaceIndex: 1,
      isGestureLocked: false,
      aiTurnsBySpace: {},
    }),
}));
