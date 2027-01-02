// Offline-First Engine State: network detector, outbox count, Scratchpad, LAN, and Mini-Games hosts.
import { create } from 'zustand';

interface OfflineState {
  isOffline: boolean;
  outboxCount: number;
  scratchpadOpen: boolean;
  lanModalOpen: boolean;
  gamesModalOpen: boolean;
  setIsOffline: (v: boolean) => void;
  setOutboxCount: (n: number) => void;
  setScratchpadOpen: (v: boolean) => void;
  setLanModalOpen: (v: boolean) => void;
  setGamesModalOpen: (v: boolean) => void;
}

export const useOfflineStore = create<OfflineState>((set) => ({
  isOffline: typeof navigator !== 'undefined' ? !navigator.onLine : false,
  outboxCount: 0,
  scratchpadOpen: false,
  lanModalOpen: false,
  gamesModalOpen: false,
  setIsOffline: (isOffline) => set({ isOffline }),
  setOutboxCount: (outboxCount) => set({ outboxCount }),
  setScratchpadOpen: (scratchpadOpen) => set({ scratchpadOpen }),
  setLanModalOpen: (lanModalOpen) => set({ lanModalOpen }),
  setGamesModalOpen: (gamesModalOpen) => set({ gamesModalOpen }),
}));
