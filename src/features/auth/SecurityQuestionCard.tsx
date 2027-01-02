// Password Recovery Security Question card for Settings -> My Account.
// Allows existing users (who registered before security questions existed)
// to set or update their recovery question & bcrypt-hashed answer anytime.
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldAlert } from 'lucide-react';
import { getCurrentSessionUser, getSupabase } from '../../lib/supabase';

const SECURITY_QUESTION_PRESETS = [
  'What was the name of your first pet?',
  'What city were you born in?',
  'What was the name of your favorite school teacher?',
  'What is your favorite childhood game?',
  'What was your first nickname?',
] as const;

export function SecurityQuestionCard({ onSaved }: { onSaved?: () => void }) {
  const [loading, setLoading] = useState(true);
  const [currentQuestion, setCurrentQuestion] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const [selectedPreset, setSelectedPreset] = useState<string>(SECURITY_QUESTION_PRESETS[0]);
  const [customQuestion, setCustomQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [showAnswer, setShowAnswer] = useState(false);

  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadCurrent = async () => {
      setLoading(true);
      try {
        const sb = getSupabase();
        const user = await getCurrentSessionUser();
        if (!sb || !user?.email) {
          if (!cancelled) {
            setCurrentQuestion(null);
            setEditing(true);
          }
          return;
        }
        const { data } = await sb.rpc('get_security_question_by_email', {
          p_email: user.email,
        });
        if (cancelled) return;
        const q = typeof data === 'string' && data.trim().length > 0 ? data.trim() : null;
        setCurrentQuestion(q);
        setEditing(!q);
        if (q) {
          if ((SECURITY_QUESTION_PRESETS as readonly string[]).includes(q)) {
            setSelectedPreset(q);
            setCustomQuestion('');
          } else {
            setSelectedPreset('__custom__');
            setCustomQuestion(q);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setCurrentQuestion(null);
          setEditing(true);
          setError(err instanceof Error ? err.message : 'Could not load current recovery question.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void loadCurrent();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const chosenQ = (selectedPreset === '__custom__' ? customQuestion : selectedPreset).trim();
    const cleanAns = answer.trim();

    if (chosenQ.length < 6 || chosenQ.length > 160) {
      setError('Security question must be between 6 and 160 characters.');
      return;
    }
    if (cleanAns.length < 2 || cleanAns.length > 120) {
      setError('Answer must be between 2 and 120 characters.');
      return;
    }

    const sb = getSupabase();
    if (!sb) {
      setError('Not connected to LiteCord server.');
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const { error: rpcErr } = await sb.rpc('set_security_question', {
        p_question: chosenQ,
        p_answer: cleanAns,
      });
      if (rpcErr) {
        setError(rpcErr.message || 'Could not save security question.');
        return;
      }
      setCurrentQuestion(chosenQ);
      setAnswer('');
      setEditing(false);
      setSuccess('Recovery question saved securely.');
      onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save security question.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section
      aria-label="Password recovery question"
      className="p-4 rounded-[12px] space-y-3"
      style={{
        backgroundColor: 'var(--surface-2)',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <KeyRound size={16} strokeWidth={1.8} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
                Password Recovery Question
              </h3>
              {!loading && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold"
                  style={{
                    backgroundColor: currentQuestion
                      ? 'rgba(35,165,89,0.16)'
                      : 'rgba(240,178,50,0.16)',
                    color: currentQuestion ? 'var(--status-online)' : '#F0B232',
                  }}
                >
                  {currentQuestion ? (
                    <>
                      <CheckCircle2 size={11} />
                      <span>Configured</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert size={11} />
                      <span>Not Set</span>
                    </>
                  )}
                </span>
              )}
            </div>
            <p className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Reset your password from the login screen even if you forget it. Answers are bcrypt-hashed.
            </p>
          </div>
        </div>

        {!loading && currentQuestion && !editing && (
          <button
            type="button"
            onClick={() => {
              setEditing(true);
              setError(null);
              setSuccess(null);
            }}
            className="lc-press h-8 px-3 rounded-[7px] text-[12.5px] font-medium cursor-pointer hover:bg-[var(--surface-4)] shrink-0"
            style={{
              backgroundColor: 'var(--surface-3)',
              color: 'var(--text-primary)',
              border: '1px solid var(--border-default)',
            }}
          >
            Change Question
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-[12.5px] py-2" style={{ color: 'var(--text-muted)' }}>
          <Loader2 size={14} className="animate-spin" />
          <span>Checking recovery status…</span>
        </div>
      ) : (
        <>
          {currentQuestion && !editing && (
            <div
              className="px-3 py-2.5 rounded-[8px] text-[12.5px]"
              style={{
                backgroundColor: 'var(--surface-1)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <span className="text-[11px] font-semibold uppercase tracking-wide block mb-0.5" style={{ color: 'var(--text-muted)' }}>
                Active Question
              </span>
              <span style={{ color: 'var(--text-primary)' }}>{currentQuestion}</span>
            </div>
          )}

          {editing && (
            <form onSubmit={(e) => void handleSave(e)} className="space-y-3 pt-1">
              <label className="block space-y-1.5 text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Security question</span>
                <select
                  value={selectedPreset}
                  onChange={(e) => setSelectedPreset(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-[8px] text-[13px]"
                  style={{
                    backgroundColor: 'var(--surface-0)',
                    border: '1px solid var(--border-default)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {SECURITY_QUESTION_PRESETS.map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                  <option value="__custom__">Write my own question…</option>
                </select>
              </label>

              {selectedPreset === '__custom__' && (
                <label className="block space-y-1.5 text-[12px]">
                  <span style={{ color: 'var(--text-secondary)' }}>Custom question</span>
                  <input
                    type="text"
                    required
                    minLength={6}
                    maxLength={160}
                    value={customQuestion}
                    onChange={(e) => setCustomQuestion(e.target.value)}
                    placeholder="Enter your own recovery question (6–160 chars)"
                    className="w-full h-9 px-3 rounded-[8px] text-[13px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                    style={{
                      backgroundColor: 'var(--surface-0)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                </label>
              )}

              <label className="block space-y-1.5 text-[12px]">
                <span style={{ color: 'var(--text-secondary)' }}>Secret answer (case-insensitive)</span>
                <div className="relative">
                  <input
                    type={showAnswer ? 'text' : 'password'}
                    required
                    minLength={2}
                    maxLength={120}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    placeholder="Type an answer you will remember"
                    className="w-full h-9 pl-3 pr-9 rounded-[8px] text-[13px] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]"
                    style={{
                      backgroundColor: 'var(--surface-0)',
                      border: '1px solid var(--border-default)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowAnswer((v) => !v)}
                    aria-label={showAnswer ? 'Hide answer' : 'Show answer'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded cursor-pointer hover:bg-[var(--surface-3)]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {showAnswer ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </label>

              <div className="flex items-center justify-end gap-2 pt-1">
                {currentQuestion && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false);
                      setAnswer('');
                      setError(null);
                    }}
                    className="lc-press h-8 px-3.5 rounded-[7px] text-[12.5px] font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--surface-3)', color: 'var(--text-secondary)' }}
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="lc-press inline-flex items-center gap-1.5 h-8 px-4 rounded-[7px] text-[12.5px] font-semibold cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
                >
                  {saving && <Loader2 size={13} className="animate-spin" />}
                  <span>{currentQuestion ? 'Update Question' : 'Save Recovery Question'}</span>
                </button>
              </div>
            </form>
          )}

          {error && (
            <div className="text-[12px] px-3 py-2 rounded-[7px]" style={{ backgroundColor: 'rgba(218,55,60,0.12)', color: '#F59B9B' }}>
              {error}
            </div>
          )}
          {success && (
            <div className="text-[12px] px-3 py-2 rounded-[7px]" style={{ backgroundColor: 'rgba(35,165,89,0.14)', color: 'var(--status-online)' }}>
              {success}
            </div>
          )}
        </>
      )}
    </section>
  );
}
