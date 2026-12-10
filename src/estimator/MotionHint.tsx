import { Smartphone } from 'lucide-react';

/** Tiny hint line: shake is always on (iOS asks silently on the first tap). */
export function MotionHint({ label }: { label: string }) {
  return (
    <div className="est-hint">
      <Smartphone size={12} />
      {label}
    </div>
  );
}
