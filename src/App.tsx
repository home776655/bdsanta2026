import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { NavShell } from './components/NavShell';
import { PageHeader, type PageAccent } from './components/PageHeader';
import type { AppRoute } from './types';
import { parseRoute, syncRouteToHistory } from './utils/deepLink';
import { BrainResetView, getBrainResetGameTitle } from './views/BrainResetView';
import { HomeView } from './views/HomeView';
import { VuMeterView } from './views/VuMeterView';
import { ZenView, getZenSessionTitle } from './views/ZenView';

const SmorzaUseiView = lazy(() =>
  import('./views/SmorzaUseiView').then((m) => ({ default: m.SmorzaUseiView })),
);
const HoldemView = lazy(() =>
  import('./views/HoldemView').then((m) => ({ default: m.HoldemView })),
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

  const handleMissionChange = useCallback((mission?: string) => {
    setRoute(
      mission ? { view: 'reset', game: 'gargantua', mission } : { view: 'reset', game: 'gargantua' },
    );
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
          initialMission={route.mission}
          onMissionChange={handleMissionChange}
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
    if (route.view === 'holdem') {
      return (
        <Suspense
          fallback={
            <div className="panel mono" style={{ textAlign: 'center', padding: '28px 16px', color: '#D4AF37' }}>
              Caricamento Engineering Hold’em...
            </div>
          }
        >
          <HoldemView />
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
        return getBrainResetGameTitle(route.game, route.mission) ?? 'Brain Reset';
      case 'smorza':
        return 'Smorza Usei™';
      case 'estimator':
        return 'Time Estimator™';
      case 'holdem':
        return 'Engineering Hold’em';
      default:
        return 'VU Meter';
    }
  };

  const pageAccent = (): PageAccent => {
    switch (route.view) {
      case 'zen':
        return 'emerald';
      case 'reset':
        return 'violet';
      case 'smorza':
      case 'estimator':
      case 'holdem':
        return 'gold';
      default:
        return 'cyan';
    }
  };

  const handleBack = () => {
    if (route.view === 'reset' && route.game === 'gargantua') {
      // mission -> Gargantua menu -> Home
      if (route.mission) {
        handleMissionChange(undefined);
      } else {
        handleNavigate({ view: 'home' });
      }
    } else if (route.view === 'reset' && route.game) {
      handleGameChange(undefined);
    } else if (route.view === 'zen' && route.session) {
      handleSessionChange(undefined);
    } else {
      handleNavigate({ view: 'home' });
    }
  };

  return (
    <NavShell route={route} onNavigate={handleNavigate}>
      {route.view !== 'home' && (
        <PageHeader
          title={pageTitle()}
          accent={pageAccent()}
          onBack={handleBack}
        />
      )}
      {renderActiveView()}
    </NavShell>
  );
}

export default App;
