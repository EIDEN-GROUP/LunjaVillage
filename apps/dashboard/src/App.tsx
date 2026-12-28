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
import SupervisionPage from './pages/Supervision';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<RequireAuth />}>
              {/* Eiden Group workspace: its own page, outside the hotel system */}
              <Route path="/eiden" element={<SupervisionPage />} />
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
