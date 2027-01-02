// Centralized global modal state so `...` dropdown menu items & shortcuts
// mount cleanly at the App root — NEVER trapped inside `<header>` or Radix focus scopes!
import { create } from 'zustand';

export type GlobalModalId =
  | 'whiteboard'
  | 'watch'
  | 'vault'
  | 'pomodoro'
  | 'clip-recorder'
  | 'guest-invite'
  | 'replay'
  | 'lfg'
  | null;

export interface LfgModalInit {
  game?: string;
  modeRank?: string;
  slotsTotal?: number;
  note?: string;
}

interface ModalStoreState {
  activeModal: GlobalModalId;
  lfgInit: LfgModalInit | null;
  openModal: (modal: Exclude<GlobalModalId, null>, opts?: { lfgInit?: LfgModalInit | null }) => void;
  closeModal: () => void;
}

export const useModalStore = create<ModalStoreState>((set) => ({
  activeModal: null,
  lfgInit: null,
  openModal: (modal, opts) =>
    set({
      activeModal: modal,
      lfgInit: modal === 'lfg' ? (opts?.lfgInit ?? null) : null,
    }),
  closeModal: () => set({ activeModal: null, lfgInit: null }),
}));
