// Dual Smooth Spring Caret Engine (STRICTLY Rich Mode only!)
// - <SmoothInput />: Single-line spring caret (stiffness 500, damping 30, mass 0.5) via hidden measure span
// - <SmoothTextarea />: Multi-line 2D (X, Y) spring caret (stiffness 520, damping 32, mass 0.45) via mirror div
// In Ultra-Potato / Game / reduced-motion mode, renders 100% pure native <input>/<textarea> with zero overhead!
// Bangla IME & selection safe: hides custom caret during compositionstart..compositionend or active text selection.
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { motion, useSpring } from 'motion/react';
import { useRichMotion } from '../../hooks/useRichMotion';

const SINGLE_SPRING = { stiffness: 500, damping: 30, mass: 0.5 };
const MULTI_SPRING = { stiffness: 520, damping: 32, mass: 0.45 };

function copyTypographyStyles(src: HTMLElement, dst: HTMLElement) {
  const cs = window.getComputedStyle(src);
  dst.style.fontFamily = cs.fontFamily;
  dst.style.fontSize = cs.fontSize;
  dst.style.fontWeight = cs.fontWeight;
  dst.style.fontStyle = cs.fontStyle;
  dst.style.letterSpacing = cs.letterSpacing;
  dst.style.wordSpacing = cs.wordSpacing;
  dst.style.lineHeight = cs.lineHeight;
  dst.style.textTransform = cs.textTransform;
  dst.style.textIndent = cs.textIndent;
  dst.style.tabSize = cs.tabSize;
}

export interface SmoothInputProps extends InputHTMLAttributes<HTMLInputElement> {
  wrapperClassName?: string;
}

export const SmoothInput = forwardRef<HTMLInputElement, SmoothInputProps>(function SmoothInput(
  {
    wrapperClassName = '',
    className = '',
    style,
    onFocus,
    onBlur,
    onChange,
    onSelect,
    onScroll,
    onCompositionStart,
    onCompositionEnd,
    ...rest
  },
  forwardedRef,
) {
  const rich = useRichMotion();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const measureRef = useRef<HTMLSpanElement | null>(null);
  useImperativeHandle(forwardedRef, () => inputRef.current as HTMLInputElement);

  const [focused, setFocused] = useState(false);
  const [composing, setComposing] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [caretH, setCaretH] = useState(18);
  const [caretVisible, setCaretVisible] = useState(false);

  const caretX = useSpring(0, SINGLE_SPRING);

  const syncCaret = useCallback(() => {
    if (!rich) return;
    const el = inputRef.current;
    const measure = measureRef.current;
    if (!el || !measure) return;

    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start !== end) {
      setHasSelection(true);
      setCaretVisible(false);
      return;
    }
    setHasSelection(false);

    const cs = window.getComputedStyle(el);
    copyTypographyStyles(el, measure);
    const padLeft = parseFloat(cs.paddingLeft) || 0;
    const padRight = parseFloat(cs.paddingRight) || 0;
    const fs = parseFloat(cs.fontSize) || 13;
    const h = Math.max(14, Math.round(fs * 1.32));
    setCaretH(h);

    const before = el.value.slice(0, start);
    const measuredText = el.type === 'password' ? '•'.repeat(before.length) : before;
    measure.textContent = measuredText || '\u200b';
    const measuredW = measuredText ? measure.getBoundingClientRect().width : 0;
    const rawX = padLeft + measuredW - el.scrollLeft;
    const maxX = Math.max(padLeft, el.clientWidth - padRight - 2);
    const clampedX = Math.max(padLeft, Math.min(maxX, rawX));
    caretX.set(clampedX);
    setCaretVisible(document.activeElement === el && !composing);
  }, [rich, caretX, composing]);

  useEffect(() => {
    if (!rich || !focused) return;
    syncCaret();
    const el = inputRef.current;
    if (!el) return;
    const onSel = () => {
      if (document.activeElement === el) syncCaret();
    };
    document.addEventListener('selectionchange', onSel);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCaret()) : null;
    ro?.observe(el);
    let cancelled = false;
    void document.fonts?.ready?.then(() => {
      if (!cancelled) syncCaret();
    });
    return () => {
      cancelled = true;
      document.removeEventListener('selectionchange', onSel);
      ro?.disconnect();
    };
  }, [rich, focused, syncCaret, rest.value]);

  if (!rich) {
    return (
      <input
        ref={inputRef}
        className={className}
        style={style}
        onFocus={onFocus}
        onBlur={onBlur}
        onChange={onChange}
        onSelect={onSelect}
        onScroll={onScroll}
        onCompositionStart={onCompositionStart}
        onCompositionEnd={onCompositionEnd}
        {...rest}
      />
    );
  }

  const showCustom = focused && caretVisible && !composing && !hasSelection;
  // Chromium/WebView2 returns null for selectionStart on type="email"; use text + inputMode="email" while rich caret is active.
  const effectiveType = rest.type === 'email' ? 'text' : rest.type;
  const effectiveInputMode = rest.inputMode ?? (rest.type === 'email' ? 'email' : undefined);

  return (
    <div className={`relative flex items-center min-w-0 ${wrapperClassName || 'flex-1'}`}>
      <input
        ref={inputRef}
        className={`w-full ${className}`}
        style={{
          ...style,
          caretColor: showCustom ? 'transparent' : undefined,
        }}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
          window.requestAnimationFrame(syncCaret);
        }}
        onBlur={(e) => {
          setFocused(false);
          setCaretVisible(false);
          onBlur?.(e);
        }}
        onChange={(e) => {
          onChange?.(e);
          window.requestAnimationFrame(syncCaret);
        }}
        onSelect={(e) => {
          onSelect?.(e);
          syncCaret();
        }}
        onScroll={(e) => {
          onScroll?.(e);
          syncCaret();
        }}
        onCompositionStart={(e) => {
          setComposing(true);
          setCaretVisible(false);
          onCompositionStart?.(e);
        }}
        onCompositionEnd={(e) => {
          setComposing(false);
          onCompositionEnd?.(e);
          window.requestAnimationFrame(syncCaret);
        }}
        {...rest}
        type={effectiveType}
        inputMode={effectiveInputMode}
      />
      <span
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none fixed -top-[9999px] left-0 whitespace-pre opacity-0"
      />
      {showCustom && (
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 z-20 rounded-full"
          style={{
            x: caretX,
            y: '-50%',
            width: 2,
            height: caretH,
            backgroundColor: 'var(--accent)',
          }}
        />
      )}
    </div>
  );
});

export interface SmoothTextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  wrapperClassName?: string;
}

export const SmoothTextarea = forwardRef<HTMLTextAreaElement, SmoothTextareaProps>(
  function SmoothTextarea(
    {
      wrapperClassName = '',
      className = '',
      style,
      onFocus,
      onBlur,
      onChange,
      onSelect,
      onScroll,
      onKeyUp,
      onClick,
      onCompositionStart,
      onCompositionEnd,
      ...rest
    },
    forwardedRef,
  ) {
    const rich = useRichMotion();
    const taRef = useRef<HTMLTextAreaElement | null>(null);
    const mirrorRef = useRef<HTMLDivElement | null>(null);
    useImperativeHandle(forwardedRef, () => taRef.current as HTMLTextAreaElement);

    const [focused, setFocused] = useState(false);
    const [composing, setComposing] = useState(false);
    const [hasSelection, setHasSelection] = useState(false);
    const [caretH, setCaretH] = useState(20);
    const [caretInBounds, setCaretInBounds] = useState(false);

    const caretX = useSpring(0, MULTI_SPRING);
    const caretY = useSpring(4, MULTI_SPRING);

    const syncCaret = useCallback(() => {
      if (!rich) return;
      const el = taRef.current;
      const mirror = mirrorRef.current;
      if (!el || !mirror) return;

      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      if (start !== end || composing) {
        setHasSelection(start !== end);
        setCaretInBounds(false);
        return;
      }
      setHasSelection(false);

      const cs = window.getComputedStyle(el);
      copyTypographyStyles(el, mirror);
      mirror.style.width = `${el.clientWidth}px`;
      mirror.style.paddingTop = cs.paddingTop;
      mirror.style.paddingRight = cs.paddingRight;
      mirror.style.paddingBottom = cs.paddingBottom;
      mirror.style.paddingLeft = cs.paddingLeft;
      mirror.style.boxSizing = 'border-box';
      mirror.style.whiteSpace = 'pre-wrap';
      mirror.style.overflowWrap = 'break-word';
      mirror.style.wordBreak = 'break-word';

      const beforeText = el.value.slice(0, start);
      mirror.textContent = beforeText;
      const marker = document.createElement('span');
      marker.setAttribute('data-caret-marker', '1');
      marker.textContent = '\u200b';
      mirror.appendChild(marker);

      const rawX = marker.offsetLeft - el.scrollLeft;
      const rawY = marker.offsetTop - el.scrollTop;
      const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 15) * 1.4;
      const h = Math.max(16, Math.round(lh - 2));
      setCaretH(h);

      const padLeft = parseFloat(cs.paddingLeft) || 0;
      const padRight = parseFloat(cs.paddingRight) || 0;
      const maxX = Math.max(padLeft, el.clientWidth - padRight - 2);
      const maxY = Math.max(0, el.clientHeight - h);
      const inView = rawY + h > 0 && rawY < el.clientHeight;
      const clampedX = Math.max(padLeft, Math.min(maxX, rawX));
      const clampedY = Math.max(0, Math.min(maxY, rawY + 1));

      caretX.set(clampedX);
      caretY.set(clampedY);
      setCaretInBounds(document.activeElement === el && inView);
    }, [rich, composing, caretX, caretY]);

    useEffect(() => {
      if (!rich || !focused) return;
      syncCaret();
      const el = taRef.current;
      if (!el) return;
      const onSel = () => {
        if (document.activeElement === el) syncCaret();
      };
      document.addEventListener('selectionchange', onSel);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncCaret()) : null;
      ro?.observe(el);
      let cancelled = false;
      void document.fonts?.ready?.then(() => {
        if (!cancelled) syncCaret();
      });
      return () => {
        cancelled = true;
        document.removeEventListener('selectionchange', onSel);
        ro?.disconnect();
      };
    }, [rich, focused, syncCaret, rest.value]);

    if (!rich) {
      return (
        <textarea
          ref={taRef}
          className={className}
          style={style}
          onFocus={onFocus}
          onBlur={onBlur}
          onChange={onChange}
          onSelect={onSelect}
          onScroll={onScroll}
          onKeyUp={onKeyUp}
          onClick={onClick}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
          {...rest}
        />
      );
    }

    const showCustom = focused && caretInBounds && !composing && !hasSelection;

    return (
      <div className={`relative flex-1 min-w-0 flex items-stretch ${wrapperClassName}`}>
        <textarea
          ref={taRef}
          className={className}
          style={{
            ...style,
            caretColor: showCustom ? 'transparent' : undefined,
          }}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
            window.requestAnimationFrame(syncCaret);
          }}
          onBlur={(e) => {
            setFocused(false);
            setCaretInBounds(false);
            onBlur?.(e);
          }}
          onChange={(e) => {
            onChange?.(e);
            window.requestAnimationFrame(syncCaret);
          }}
          onSelect={(e) => {
            onSelect?.(e);
            syncCaret();
          }}
          onScroll={(e) => {
            onScroll?.(e);
            syncCaret();
          }}
          onKeyUp={(e) => {
            onKeyUp?.(e);
            syncCaret();
          }}
          onClick={(e) => {
            onClick?.(e);
            syncCaret();
          }}
          onCompositionStart={(e) => {
            setComposing(true);
            setCaretInBounds(false);
            onCompositionStart?.(e);
          }}
          onCompositionEnd={(e) => {
            setComposing(false);
            onCompositionEnd?.(e);
            window.requestAnimationFrame(syncCaret);
          }}
          {...rest}
        />
        <div
          ref={mirrorRef}
          aria-hidden="true"
          className="pointer-events-none fixed -top-[9999px] left-0 invisible overflow-hidden"
        />
        {showCustom && (
          <motion.span
            aria-hidden="true"
            data-testid="smooth-textarea-caret"
            className="pointer-events-none absolute top-0 left-0 rounded-full"
            style={{
              x: caretX,
              y: caretY,
              width: 2,
              height: caretH,
              backgroundColor: 'var(--accent)',
            }}
          />
        )}
      </div>
    );
  },
);
