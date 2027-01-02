// Standalone Offline / Local LAN Workspace (Zero server or internet required!).
import { useState } from 'react';
import { Gamepad2, NotebookPen, PenTool, Server, Wifi } from 'lucide-react';
import { BrandMark } from '../../components/ui/BrandMark';
import { ViewErrorBoundary } from '../../components/ui/ViewErrorBoundary';
import WhiteboardStudio from '../whiteboard/WhiteboardStudio';
import { setStandaloneOfflineMode } from '../../lib/serverConfig';
import { useOfflineStore } from '../../stores/useOfflineStore';

export function OfflineWorkspace({ onOpenSetup }: { onOpenSetup: () => void }) {
  const setScratchpadOpen = useOfflineStore((s) => s.setScratchpadOpen);
  const setLanModalOpen = useOfflineStore((s) => s.setLanModalOpen);
  const setGamesModalOpen = useOfflineStore((s) => s.setGamesModalOpen);
  const [boardOpen, setBoardOpen] = useState(false);

  return (
    <div
      className="fixed inset-0 pt-[28px] flex flex-col items-center justify-center p-6"
      style={{
        background:
          'radial-gradient(ellipse 75% 50% at 50% 0%, rgba(35,165,89,0.12), transparent 60%), var(--surface-0, #0C0E12)',
        color: 'var(--text-primary, #EEF0F4)',
      }}
    >
      <div className="w-full max-w-[660px] space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandMark size={40} />
            <div>
              <h1 className="text-[19px] font-semibold">LiteCord Offline &amp; Local LAN</h1>
              <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
                Zero server · Zero internet · 100% local on your PC or Wi-Fi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setStandaloneOfflineMode(false);
              onOpenSetup();
            }}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-3 rounded-[8px] text-[12px] font-semibold cursor-pointer shrink-0"
            style={{ backgroundColor: 'var(--accent)', color: '#FFFFFF' }}
          >
            <Server size={13} />
            <span>Connect a Server</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => setLanModalOpen(true)}
            className="lc-press p-4 rounded-[14px] text-left space-y-1.5 cursor-pointer hover:border-[#23A559]"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
          >
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Wifi size={17} style={{ color: '#4ADE80' }} />
              <span>Local LAN Mode</span>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Chat &amp; transfer files (up to 25 MB) with another PC on the same Wi-Fi/hotspot using a 4-digit PIN.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setBoardOpen(true)}
            className="lc-press p-4 rounded-[14px] text-left space-y-1.5 cursor-pointer hover:border-[var(--accent)]"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
          >
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <PenTool size={17} style={{ color: '#6D93F6' }} />
              <span>Whiteboard Studio</span>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Sketch, plan mind maps, add sticky notes &amp; export PNG/SVG offline.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setScratchpadOpen(true)}
            className="lc-press p-4 rounded-[14px] text-left space-y-1.5 cursor-pointer hover:border-[var(--accent)]"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
          >
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <NotebookPen size={17} style={{ color: '#FBBF24' }} />
              <span>Scratchpad Notes</span>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Personal Markdown &amp; checklist notes in English or বাংলা, auto-saved locally.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setGamesModalOpen(true)}
            className="lc-press p-4 rounded-[14px] text-left space-y-1.5 cursor-pointer hover:border-[var(--accent)]"
            style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)' }}
          >
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Gamepad2 size={17} style={{ color: '#C084FC' }} />
              <span>Offline Mini-Games</span>
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-secondary)' }}>
              Typing Test (EN/BN), 2048 with Undo, and Tic-Tac-Toe vs smart AI.
            </p>
          </button>
        </div>
      </div>

      {boardOpen && (
        <ViewErrorBoundary name="Whiteboard Studio" onReset={() => setBoardOpen(false)}>
          <WhiteboardStudio
            channelId="offline-local-board"
            channelName="Offline Whiteboard"
            onClose={() => setBoardOpen(false)}
          />
        </ViewErrorBoundary>
      )}
    </div>
  );
}
