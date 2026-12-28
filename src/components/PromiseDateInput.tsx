'use client';

import { useState } from 'react';
import { isValidPromiseDate } from '@/lib/format';

interface PromiseDateInputProps {
  value?: string;
  onSave: (nextDate: string) => void;
  ariaLabel?: string;
  className?: string;
}

export function PromiseDateInput({
  value = '',
  onSave,
  ariaLabel = 'Promise date',
  className = '',
}: PromiseDateInputProps) {
  const safeValue = value && isValidPromiseDate(value) ? value : '';
  const [editingDraft, setEditingDraft] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const displayValue = editingDraft ?? safeValue;

  const commitValue = (candidate: string) => {
    setEditingDraft(null);
    if (candidate === '') {
      if (safeValue !== '') {
        onSave('');
        setJustSaved(true);
        setTimeout(() => setJustSaved(false), 1500);
      }
      return;
    }
    if (isValidPromiseDate(candidate) && candidate !== safeValue) {
      onSave(candidate);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1500);
    }
  };

  const isDirty = editingDraft !== null && editingDraft !== safeValue;
  const canSave = isDirty && (editingDraft === '' || isValidPromiseDate(editingDraft));

  return (
    <div className="inline-flex items-center gap-1">
      <input
        type="date"
        min="2000-01-01"
        max="2100-12-31"
        value={displayValue}
        aria-label={ariaLabel}
        onFocus={() => setEditingDraft(safeValue)}
        onChange={(e) => setEditingDraft(e.target.value)}
        onBlur={() => {
          if (editingDraft !== null) {
            commitValue(editingDraft);
          }
        }}
        className={className}
      />
      {canSave && editingDraft !== null && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => commitValue(editingDraft)}
          className="px-2 py-0.5 bg-teal-700 text-white rounded text-[10px] font-bold"
        >
          Save
        </button>
      )}
      {justSaved && !canSave && (
        <span className="text-[10px] font-bold text-emerald-700">Saved ✓</span>
      )}
    </div>
  );
}
