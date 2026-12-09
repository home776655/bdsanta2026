import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { NavShell } from './components/NavShell';
import type { AppRoute } from './types';
import { parseRoute, syncRouteToHistory } from './utils/deepLink';
import { BrainResetView } from './views/BrainResetView';
import { HomeView } from './views/HomeView';
import { VuMeterView } from './views/VuMeterView';
import { ZenView } from './views/ZenView';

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
              Caricamento Smorza Usei Compressor™...
            </div>
          }
        >
          <SmorzaUseiView onBack={() => handleNavigate({ view: 'home' })} />
        </Suspense>
      );
    }
    if (route.view === 'estimator') {
      return (
        <Suspense
          fallback={
            <div className="panel mono" style={{ textAlign: 'center', padding: '28px 16px', color: '#00E6FF' }}>
              Caricamento BDsound Time Estimator™...
            </div>
          }
        >
          <TimeEstimatorView onBack={() => handleNavigate({ view: 'home' })} />
        </Suspense>
      );
    }
    return <VuMeterView onNavigate={handleNavigate} />;
  };

  return (
    <NavShell activeView={route.view} onNavigate={handleNavigate}>
      {renderActiveView()}
    </NavShell>
  );
}

export default App;
