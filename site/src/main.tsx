import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Shell } from '@/components/shell';
import { ExploreProvider } from '@/state/explore';
import { HomePage } from '@/pages/home';
import { CatalogPage } from '@/pages/catalog';
import { ComingPage } from '@/pages/coming';
import { ViewLoader } from '@/pages/view-loader';
import './index.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
          <ExploreProvider>
          <Routes>
              <Route element={<Shell />}>
                <Route index element={<HomePage />} />
                <Route path="catalog" element={<CatalogPage />} />
                <Route path="v/:id" element={<ViewLoader />} />
                <Route path="*" element={<ComingPage />} />
              </Route>
            </Routes>
          </ExploreProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
