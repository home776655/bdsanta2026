import { Smartphone } from 'lucide-react';
import type { MotionState } from './hooks';

interface Props {
  state: MotionState;
  onRequest: () => void;
  label: string;
}

/** Hint line: shake instruction, or the iOS permission button. */
export function MotionHint({ state, onRequest, label }: Props) {
  if (state === 'needs-permission') {
    return (
      <button type="button" className="est-perm" onClick={onRequest}>
        <Smartphone size={14} /> Attiva lo scuotimento
      </button>
    );
  }
  return (
    <div className="est-hint">
      <Smartphone size={13} />
      {state === 'granted' ? label : 'Tocca per provare'}
    </div>
  );
}
