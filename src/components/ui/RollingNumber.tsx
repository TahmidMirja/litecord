// Compact Rolling Digits wrapper powered by @number-flow/react (STRICTLY Rich Mode only!)
// Zero animation overhead in Ultra-Potato / Game / reduced-motion mode: renders plain text span.
import NumberFlow, { type Format } from '@number-flow/react';
import { useRichMotion } from '../../hooks/useRichMotion';

export function RollingNumber({
  value,
  format,
  suffix = '',
  className = '',
}: {
  value: number;
  format?: Format;
  suffix?: string;
  className?: string;
}) {
  const rich = useRichMotion();
  if (!rich) {
    const formatted =
      format?.minimumIntegerDigits && format.minimumIntegerDigits > 1
        ? String(Math.trunc(value)).padStart(format.minimumIntegerDigits, '0')
        : String(value);
    return (
      <span className={`tabular-nums ${className}`}>
        {formatted}
        {suffix}
      </span>
    );
  }
  return (
    <span className={`inline-flex items-baseline tabular-nums ${className}`}>
      <NumberFlow value={value} format={format} />
      {suffix}
    </span>
  );
}
