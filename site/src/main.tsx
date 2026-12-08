import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Shell } from '@/components/shell';
import { ExploreProvider } from '@/state/explore';
import { HomePage } from '@/pages/home';
import { MinePage } from '@/pages/mine';
import { FullViewPage } from '@/pages/full-view';
import { NotFoundPage } from '@/pages/coming';
import { ViewLoader } from '@/pages/view-loader';
import './index.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

/** Old links to /mine keep working. */
function ToDashboard() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: '/dashboard', search }} replace />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ExploreProvider>
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<HomePage />} />
              <Route path="dashboard" element={<MinePage />} />
              <Route path="mine" element={<ToDashboard />} />
              <Route path="view/:key" element={<FullViewPage />} />
              <Route path="v/:id" element={<ViewLoader />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Routes>
        </ExploreProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
