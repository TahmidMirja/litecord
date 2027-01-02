// Suspicious / Phishing Link Detector & Safe Confirm Dialog
// Global button order strictly honored: Cancel / Go Back LEFT, Open Anyway RIGHT.
import * as Dialog from '@radix-ui/react-dialog';
import { AlertTriangle, ExternalLink, X } from 'lucide-react';
import { openSafeUrl } from '../../lib/tauri';

const SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'rb.gy',
  'is.gd',
  'shorturl.at',
]);

export interface LinkSafetyAssessment {
  suspicious: boolean;
  reasons: string[];
}

export function assessLinkSafety(href: string, label?: string): LinkSafetyAssessment {
  const reasons: string[] = [];
  let parsed: URL | null = null;
  try {
    parsed = new URL(href);
  } catch {
    return { suspicious: true, reasons: ['Malformed URL'] };
  }

  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:') {
    reasons.push('Unencrypted HTTP link (not HTTPS)');
  }
  if (/^xn--/i.test(host) || host.includes('.xn--')) {
    reasons.push('Possible lookalike punycode domain');
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    reasons.push('Direct raw IP address link');
  }
  if (parsed.username || parsed.password || href.includes('@')) {
    reasons.push('Contains deceptive "@" userinfo segment');
  }
  if (SHORTENER_HOSTS.has(host)) {
    reasons.push(`Shortened URL (${host}) hides the real destination`);
  }
  if (label && /^https?:\/\//i.test(label.trim())) {
    try {
      const labelHost = new URL(label.trim()).hostname.toLowerCase();
      if (labelHost && labelHost !== host) {
        reasons.push(`Display text says "${labelHost}" but link goes to "${host}"`);
      }
    } catch {
      // ignore non-URL display text
    }
  }

  return { suspicious: reasons.length > 0, reasons };
}

export function SafeLinkDialog({
  url,
  reasons,
  onClose,
}: {
  url: string | null;
  reasons: string[];
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={Boolean(url)} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[105]" style={{ backgroundColor: 'rgba(10,12,16,0.68)' }} />
        <Dialog.Content
          role="alertdialog"
          aria-describedby={undefined}
          className="lc-pop-in fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[106] w-[92vw] max-w-[420px] rounded-[14px] p-5 space-y-4 focus:outline-none"
          style={{
            backgroundColor: 'var(--surface-3)',
            border: '1px solid rgba(229,160,48,0.45)',
            boxShadow: 'var(--shadow-popover)',
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className="w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'rgba(229,160,48,0.16)', color: 'var(--status-idle)' }}
              >
                <AlertTriangle size={18} />
              </div>
              <Dialog.Title className="text-[15.5px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Leave LiteCord safely?
              </Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close warning"
                className="w-7 h-7 rounded-[6px] flex items-center justify-center hover:bg-[var(--surface-4)] cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X size={15} />
              </button>
            </Dialog.Close>
          </div>

          <div className="space-y-2 text-[12.5px]">
            <p style={{ color: 'var(--text-secondary)' }}>
              This external link triggered a safety check before opening:
            </p>
            <div
              className="mono-font text-[11.5px] px-3 py-2 rounded-[8px] break-all"
              style={{ backgroundColor: 'var(--surface-1)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              {url}
            </div>
            <ul className="list-disc pl-5 space-y-1" style={{ color: 'var(--status-idle)' }}>
              {reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <Dialog.Close asChild>
              <button
                type="button"
                className="lc-press h-9 px-4 rounded-[8px] text-[13px] font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--surface-2)', border: '1px solid var(--border-default)', color: 'var(--text-primary)' }}
              >
                Cancel / Go Back
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={() => {
                if (url) void openSafeUrl(url);
                onClose();
              }}
              className="lc-press inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: 'var(--status-idle)' }}
            >
              <ExternalLink size={14} />
              <span>Open Anyway</span>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
