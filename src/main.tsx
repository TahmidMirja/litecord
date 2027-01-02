import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/globals.css';
import './components/cosmetics/cosmetics.css';
import App from './App';
import { OverlayView } from './features/overlay/OverlayView';
import { RootErrorBoundary, recordCrashSummary } from './components/ui/RootErrorBoundary';
import { installSafeErrorCapture } from './lib/safeDiagnostics';

// Log unexpected async/runtime errors into sanitized ring buffer without blanking the screen.
installSafeErrorCapture();

// Log unexpected async/runtime errors for diagnostics without blanking the screen.
window.addEventListener('error', (event) => {
  if (event.message) recordCrashSummary('window.error', event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
  if (reason) recordCrashSummary('unhandledrejection', reason);
});

// Suppress default WebView2 browser context menu on non-editable UI chrome
// while preserving native editing menus on inputs/textareas/contenteditable,
// Radix ContextMenu triggers, and active text selections inside .selectable.
window.addEventListener('contextmenu', (e) => {
  if (e.defaultPrevented) return;
  const target = e.target instanceof Element ? e.target : null;
  if (!target) {
    e.preventDefault();
    return;
  }
  if (target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]')) {
    return;
  }
  if (target instanceof HTMLElement && target.isContentEditable) {
    return;
  }
  const hasSelection = Boolean(window.getSelection()?.toString().trim());
  if (hasSelection && target.closest('.selectable')) {
    return;
  }
  e.preventDefault();
});

const isOverlayRoute = window.location.hash === '#/overlay';
if (isOverlayRoute) {
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isOverlayRoute ? (
      <OverlayView />
    ) : (
      <RootErrorBoundary>
        <App />
      </RootErrorBoundary>
    )}
  </StrictMode>,
);
