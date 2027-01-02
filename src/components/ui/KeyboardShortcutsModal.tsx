// Compact Keyboard Shortcuts cheat sheet (Radix Dialog + Obsidian Slate tokens).
import * as Dialog from '@radix-ui/react-dialog';
import { Keyboard, X } from 'lucide-react';

export interface KeyboardShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ShortcutItem {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Quick Switcher' },
      { keys: ['Alt', '↑ / ↓'], label: 'Switch channels' },
      { keys: ['Shift', 'Esc'], label: 'Mark all as read' },
      { keys: ['Ctrl', '/'], label: 'Show keyboard shortcuts' },
      { keys: ['Esc'], label: 'Close dialog or popover' },
    ],
  },
  {
    title: 'Voice & Audio',
    items: [
      { keys: ['Ctrl', 'Shift', 'M'], label: 'Toggle mute' },
      { keys: ['Ctrl', 'Shift', 'D'], label: 'Toggle deafen' },
    ],
  },
  {
    title: 'Messages',
    items: [
      { keys: ['↑'], label: 'Edit last message' },
      { keys: ['Shift', 'Enter'], label: 'Insert new line in composer' },
    ],
  },
];

function KeyCap({ label }: { label: string }) {
  return (
    <kbd
      className="mono-font inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-[6px] text-[11px] font-medium leading-none"
      style={{
        backgroundColor: 'var(--surface-1)',
        border: '1px solid var(--border-default)',
        color: 'var(--text-primary)',
      }}
    >
      {label}
    </kbd>
  );
}

export function KeyboardShortcutsModal({ open, onOpenChange }: KeyboardShortcutsModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-[92]"
          style={{ backgroundColor: 'var(--backdrop-modal)' }}
        />
        <Dialog.Content
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[93] w-[calc(100vw-32px)] max-w-[440px] rounded-[12px] p-5 focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid var(--border-default)',
            boxShadow: 'var(--shadow-popover)',
            color: 'var(--text-primary)',
          }}
        >
          <div
            className="flex items-center justify-between gap-3 pb-3"
            style={{ borderBottom: '1px solid var(--border-subtle)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Keyboard size={18} strokeWidth={1.75} style={{ color: 'var(--text-secondary)' }} className="shrink-0" />
              <Dialog.Title className="text-[15px] font-semibold tracking-[-0.01em] truncate">
                Keyboard Shortcuts
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close keyboard shortcuts"
                className="lc-press flex items-center justify-center w-8 h-8 rounded-[8px] hover:bg-[var(--surface-4)] cursor-pointer shrink-0"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </Dialog.Close>
          </div>

          <div className="mt-4 space-y-4 max-h-[68vh] overflow-y-auto lc-scroll pr-1">
            {SHORTCUT_GROUPS.map((group) => (
              <section key={group.title} className="space-y-1.5">
                <h3
                  className="text-[11px] font-semibold px-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {group.title}
                </h3>
                <div className="space-y-1">
                  {group.items.map((item) => (
                    <div
                      key={`${group.title}-${item.label}`}
                      className="flex items-center justify-between gap-3 h-8 px-2 rounded-[8px]"
                      style={{ backgroundColor: 'var(--surface-2)' }}
                    >
                      <span className="text-[13px] truncate" style={{ color: 'var(--text-secondary)' }}>
                        {item.label}
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        {item.keys.map((k, idx) => (
                          <span key={`${k}-${idx}`} className="inline-flex items-center gap-1">
                            {idx > 0 && (
                              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                +
                              </span>
                            )}
                            <KeyCap label={k} />
                          </span>
                        ))}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
