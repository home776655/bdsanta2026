import { ArrowLeft } from 'lucide-react';
import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { NavShell } from './components/NavShell';
import { PageHeader } from './components/PageHeader';
import type { AppRoute } from './types';
import { parseRoute, syncRouteToHistory } from './utils/deepLink';
import { BrainResetView, getBrainResetGameTitle } from './views/BrainResetView';
import { HomeView } from './views/HomeView';
import { VuMeterView } from './views/VuMeterView';
import { ZenView, getZenSessionTitle } from './views/ZenView';

const SmorzaUseiView = lazy(() =>
  import('./views/SmorzaUseiView').then((m) => ({ default: m.SmorzaUseiView })),
);
const TimeEstimatorView = lazy(() =>
  import('./views/TimeEstimatorView').then((m) => ({ default: m.TimeEstimatorView })),
);

function readInitialRoute(): AppRoute {
  if (typeof window === 'undefined') {
    return { view: 'home' };
  }
  return parseRoute(window.location.search);
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(readInitialRoute);

  useEffect(() => {
    syncRouteToHistory(route);
  }, [route]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    const handlePopState = () => {
      setRoute(parseRoute(window.location.search));
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleNavigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
  }, []);

  const handleSessionChange = useCallback((sessionId?: string) => {
    setRoute(sessionId ? { view: 'zen', session: sessionId } : { view: 'zen' });
  }, []);

  const handleGameChange = useCallback((gameId?: string) => {
    setRoute(gameId ? { view: 'reset', game: gameId } : { view: 'reset' });
  }, []);

  const renderActiveView = () => {
    if (route.view === 'home') {
      return <HomeView onNavigate={handleNavigate} />;
    }
    if (route.view === 'zen') {
      return (
        <ZenView
          initialSessionId={route.session}
          onSessionChange={handleSessionChange}
        />
      );
    }
    if (route.view === 'reset') {
      return (
        <BrainResetView
          initialGameId={route.game}
          onGameChange={handleGameChange}
        />
      );
    }
    if (route.view === 'smorza') {
      return (
        <Suspense
          fallback={
            <div className="panel mono" style={{ textAlign: 'center', padding: '28px 16px', color: '#D4AF37' }}>
              Caricamento Smorza Usei...
            </div>
          }
        >
          <SmorzaUseiView />
        </Suspense>
      );
    }
    if (route.view === 'estimator') {
      return (
        <Suspense
          fallback={
            <div className="panel mono" style={{ textAlign: 'center', padding: '28px 16px', color: '#00E6FF' }}>
              Caricamento BdSound Time Estimator™...
            </div>
          }
        >
          <TimeEstimatorView />
        </Suspense>
      );
    }
    return <VuMeterView onNavigate={handleNavigate} />;
  };

  const pageTitle = (): string => {
    switch (route.view) {
      case 'zen':
        return getZenSessionTitle(route.session) ?? 'Zen';
      case 'reset':
        return getBrainResetGameTitle(route.game) ?? 'Brain Reset';
      case 'smorza':
        return 'Smorza Usei Compressor™';
      case 'estimator':
        return 'BdSound Time Estimator™';
      default:
        return 'VU Meter';
    }
  };

  const headerRight =
    route.view === 'reset' && getBrainResetGameTitle(route.game) ? (
      <button
        type="button"
        className="page-header-games"
        onClick={() => handleGameChange(undefined)}
        aria-label="Torna all'elenco dei giochi"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Giochi</span>
      </button>
    ) : undefined;

  return (
    <NavShell onNavigate={handleNavigate}>
      {route.view !== 'home' && (
        <PageHeader
          title={pageTitle()}
          onHome={() => handleNavigate({ view: 'home' })}
          right={headerRight}
        />
      )}
      {renderActiveView()}
    </NavShell>
  );
}

export default App;
