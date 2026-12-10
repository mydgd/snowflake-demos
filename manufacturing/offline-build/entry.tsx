import { installMockApi } from './mock-api';
import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/manrope';
import '@fontsource-variable/space-grotesk';
import './tw.css';
import { AgentPopup } from '@/components/agent-popup';
import { AppHeader } from '@/components/app-header';
import { LanguageProvider } from '@/components/language-provider';
import { LiveProvider } from '@/components/live-provider';
import { QueryProvider } from '@/components/query-provider';
import { ThemeProvider } from '@/components/theme-provider';
import { CommandCenter } from '@/app/command-center';
import { ProductionView } from '@/app/production/production-view';
import { MaintenanceView } from '@/app/maintenance/maintenance-view';
import { PredictiveView } from '@/app/predictive/predictive-view';
import { ForecastLab } from '@/app/forecast/forecast-lab';
import { DigitalTwin } from '@/app/twin/digital-twin';
import { Copilot } from '@/app/assistant/copilot';
import { usePathname } from './shims/router';

installMockApi();

const ROUTES: Record<string, React.ComponentType> = {
  '/': CommandCenter, '/production': ProductionView, '/maintenance': MaintenanceView, '/predictive': PredictiveView,
  '/forecast': ForecastLab, '/twin': DigitalTwin, '/assistant': Copilot,
};

function OfflineBadge() {
  return (
    <div className="pointer-events-none fixed bottom-3 left-3 z-50 rounded-full border bg-background/85 px-3 py-1 text-[11px] font-semibold tracking-wide text-muted-foreground shadow backdrop-blur">
      OFFLINE DEMO · embedded snapshot · simulated IoT &amp; agent
    </div>
  );
}

function App() {
  const path = usePathname();
  const View = ROUTES[path] ?? CommandCenter;
  return (
    <ThemeProvider>
      <QueryProvider>
        <LiveProvider>
          <LanguageProvider>
            <AppHeader />
            <Suspense><View key={path} /></Suspense>
            <AgentPopup />
            <OfflineBadge />
          </LanguageProvider>
        </LiveProvider>
      </QueryProvider>
    </ThemeProvider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
