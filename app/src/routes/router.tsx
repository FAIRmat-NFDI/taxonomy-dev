import { createBrowserRouter, Navigate } from 'react-router';
import { AppLayout } from '@/components/layout/AppLayout';
import { AUTH_CALLBACK_PATH } from '@/config';
import { AuthCallbackPage, DocPage, GraphPage, NotFoundPage, RouteErrorPage, VocabPage } from '@/pages';
import { paths, routeHandles } from './paths';

/**
 * Path routing (HOST/doc/, HOST/graph/). Deep links are served by core, which answers every
 * HTML request for an unknown path with the app (SPA fallback).
 */
export const router = createBrowserRouter(
  [
    {
      element: <AppLayout />,
      errorElement: <RouteErrorPage />,
      children: [
        { index: true, element: <Navigate to={paths.doc} replace /> },
        { path: paths.doc, element: <DocPage />, handle: routeHandles.doc },
        { path: paths.graph, element: <GraphPage />, handle: routeHandles.graph },
        { path: paths.vocab, element: <VocabPage />, handle: routeHandles.vocab },
        { path: `${paths.vocab}/:term`, element: <VocabPage />, handle: routeHandles.vocab },
        { path: AUTH_CALLBACK_PATH, element: <AuthCallbackPage /> },
        { path: '*', element: <NotFoundPage /> },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
);
