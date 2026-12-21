import { create } from 'zustand';

import { fetchRankingNickname } from '@/lib/ranking-api';

interface NicknameGateState {
  // A restored session can have a token but no profile yet.
  userId: number | null | undefined;
  result: 'unknown' | 'registered' | 'unregistered';
  check: (userId: number | null | undefined) => Promise<void>;
  markRegistered: () => void;
}

export const useNicknameGateStore = create<NicknameGateState>((set, get) => ({
  userId: undefined,
  result: 'unknown',
  check: async (userId) => {
    if (get().userId === userId) return;
    set({ userId, result: 'unknown' });
    if (userId === undefined) return;

    const pending = get();
    try {
      const nickname = await fetchRankingNickname();
      // A save or session change supersedes this request.
      if (get() === pending) {
        set({ result: nickname === null ? 'unregistered' : 'registered' });
      }
    } catch {
      // Fail open for this session, including on subsequent route changes.
    }
  },
  markRegistered: () => set({ result: 'registered' }),
}));
