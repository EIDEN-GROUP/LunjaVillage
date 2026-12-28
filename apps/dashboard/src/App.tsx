import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { ToastProvider } from './components/overlays';
import { Gate, RequireAuth, Shell } from './components/Shell';
import AllocationPage from './pages/Allocation';
import CalendarPage from './pages/Calendar';
import ChannelPanelPage from './pages/ChannelPanel';
import ContactMessagesPage from './pages/ContactMessages';
import FrontDeskPage from './pages/FrontDesk';
import LoginPage from './pages/Login';
import NotFoundPage from './pages/NotFound';
import OverviewPage from './pages/Overview';
import ReservationDetailPage from './pages/ReservationDetail';
import ReservationsPage from './pages/Reservations';
import SettingsPage from './pages/Settings';

const lazyPart = <K extends string>(name: K) =>
  lazy(() => import('./pages/Eiden').then((m) => ({ default: (m as unknown as Record<K, React.ComponentType>)[name] })));
const Eiden = {
  EidenLogin: lazyPart('EidenLogin'),
  EidenGate: lazyPart('EidenGate'),
  EidenDashboard: lazyPart('EidenDashboard'),
  EidenSales: lazyPart('EidenSales'),
  EidenJournal: lazyPart('EidenJournal'),
  EidenTeam: lazyPart('EidenTeam'),
  EidenPerson: lazyPart('EidenPerson'),
  EidenSecurity: lazyPart('EidenSecurity'),
  EidenReports: lazyPart('EidenReports'),
  EidenNotFound: lazyPart('EidenNotFound'),
};

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            {/* Eiden Group workspace: private, its own login and pages, loaded only when opened */}
            <Route path="/eiden/login" element={<Suspense fallback={<div className="min-h-screen bg-white" />}><Eiden.EidenLogin /></Suspense>} />
            <Route path="/eiden" element={<Suspense fallback={<div className="min-h-screen bg-canvas" />}><Eiden.EidenGate /></Suspense>}>
              <Route index element={<Eiden.EidenDashboard />} />
              <Route path="ventes" element={<Eiden.EidenSales />} />
              <Route path="journal" element={<Eiden.EidenJournal />} />
              <Route path="equipe" element={<Eiden.EidenTeam />} />
              <Route path="equipe/:id" element={<Eiden.EidenPerson />} />
              <Route path="securite" element={<Eiden.EidenSecurity />} />
              <Route path="rapports" element={<Eiden.EidenReports />} />
              <Route path="*" element={<Eiden.EidenNotFound />} />
            </Route>
            <Route element={<RequireAuth />}>
              <Route element={<Shell />}>
                <Route
                  index
                  element={
                    <Gate permission="overview:read">
                      <OverviewPage />
                    </Gate>
                  }
                />
                <Route
                  path="frontdesk"
                  element={
                    <Gate permission="frontdesk:read">
                      <FrontDeskPage />
                    </Gate>
                  }
                />
                <Route
                  path="reservations"
                  element={
                    <Gate permission="reservations:read">
                      <ReservationsPage />
                    </Gate>
                  }
                />
                <Route
                  path="reservations/calendar"
                  element={
                    <Gate permission="reservations:read">
                      <CalendarPage />
                    </Gate>
                  }
                />
                <Route
                  path="reservations/:id"
                  element={
                    <Gate permission="reservations:read">
                      <ReservationDetailPage />
                    </Gate>
                  }
                />
                <Route
                  path="canaux/:channel"
                  element={
                    <Gate permission="reservations:read">
                      <ChannelPanelPage />
                    </Gate>
                  }
                />
                <Route
                  path="allocation"
                  element={
                    <Gate permission="allocations:read">
                      <AllocationPage />
                    </Gate>
                  }
                />
                <Route
                  path="contact-messages"
                  element={
                    <Gate permission="overview:read">
                      <ContactMessagesPage />
                    </Gate>
                  }
                />
                <Route
                  path="settings"
                  element={
                    <Gate permission={['settings:manage', 'users:manage', 'audit:read']}>
                      <SettingsPage />
                    </Gate>
                  }
                />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
