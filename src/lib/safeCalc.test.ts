import { describe, expect, it } from 'vitest';
import { evaluateQuickExpression, safeEvaluateMath, sanitizeLanFilename } from './safeCalc';

describe('safeCalc (zero eval/Function)', () => {
  it('evaluates arithmetic with operator precedence & parentheses', () => {
    expect(safeEvaluateMath('= 450 * 12 + 85')).toBe(5485);
    expect(safeEvaluateMath('(1500 / 3) * 1.15')).toBe(575);
    expect(safeEvaluateMath('2 ^ 8')).toBe(256);
    expect(safeEvaluateMath('-5 + 12')).toBe(7);
    expect(safeEvaluateMath('10 / 0')).toBeNull();
  });

  it('rejects code injection & non-math payloads', () => {
    expect(safeEvaluateMath('alert(1)')).toBeNull();
    expect(safeEvaluateMath('process.exit()')).toBeNull();
    expect(safeEvaluateMath('1; window.location')).toBeNull();
    expect(evaluateQuickExpression('general')).toBeNull();
  });

  it('converts offline units & cached currencies', () => {
    expect(evaluateQuickExpression('10 km to mi')?.formatted).toContain('mi');
    expect(evaluateQuickExpression('100 C to F')?.formatted).toBe('212 f');
    expect(evaluateQuickExpression('2048 MB to GB')?.formatted).toBe('2 gb');
    expect(evaluateQuickExpression('10 USD to BDT')?.detail).toContain('cached rate');
  });

  it('sanitizes LAN filenames against path traversal', () => {
    expect(sanitizeLanFilename('../../Windows/System32/cmd.exe')).toBe('cmd.exe');
    expect(sanitizeLanFilename('..\\..\\secret.txt')).toBe('secret.txt');
    expect(sanitizeLanFilename('bad:name*?.png')).toBe('bad_name__.png');
    expect(sanitizeLanFilename('..')).toBe('download.bin');
  });
});
