import { Navigate, type RouteObject } from 'react-router';
import { RequireAuth } from './auth/RequireAuth';
import { Layout } from './components/Layout';
import { ApprovalsPage } from './pages/ApprovalsPage';
import { AuditPage } from './pages/AuditPage';
import { LoginPage } from './pages/LoginPage';
import { MyRequestsPage } from './pages/MyRequestsPage';
import { NewRequestPage } from './pages/NewRequestPage';
import { NotFound } from './pages/NotFound';
import { RouteError } from './pages/RouteError';

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
  {
    // Everything except /login needs a session.
    element: (
      <RequireAuth>
        <Layout />
      </RequireAuth>
    ),
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Navigate to="/requests" replace /> },
      { path: 'requests', element: <MyRequestsPage /> },
      { path: 'requests/new', element: <NewRequestPage /> },
      { path: 'approvals/:id?', element: <ApprovalsPage /> },
      { path: 'admin/audit', element: <AuditPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
];
