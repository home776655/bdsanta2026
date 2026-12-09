import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';

export type PageAccent = 'cyan' | 'emerald' | 'violet' | 'gold';

export interface PageHeaderProps {
  title: string;
  accent?: PageAccent;
  onBack: () => void;
  right?: ReactNode;
}

export function PageHeader({ title, accent = 'gold', onBack, right }: PageHeaderProps) {
  return (
    <div className={`page-header page-accent-${accent}`}>
      <button
        type="button"
        className="page-header-back"
        onClick={onBack}
        aria-label="Indietro"
        title="Indietro"
      >
        <ArrowLeft size={20} aria-hidden="true" />
      </button>
      <h2 className="page-header-title" title={title}>
        <span className="page-header-title-text">{title}</span>
      </h2>
      <div id="page-header-slot" className="page-header-slot" />
      {right ? <div className="page-header-right">{right}</div> : null}
    </div>
  );
}
