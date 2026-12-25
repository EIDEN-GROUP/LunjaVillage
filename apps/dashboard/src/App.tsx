import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { ToastProvider } from './components/overlays';
import { Gate, RequireAuth, Shell } from './components/Shell';
import AllocationPage from './pages/Allocation';
import CalendarPage from './pages/Calendar';
import ChannelPanelPage from './pages/ChannelPanel';
import ContactMessagesPage from './pages/ContactMessages';
import DistributionPage from './pages/Distribution';
import FinancePage from './pages/Finance';
import FrontDeskPage from './pages/FrontDesk';
import GuestDetailPage from './pages/GuestDetail';
import GuestsPage from './pages/Guests';
import HousekeepingPage from './pages/Housekeeping';
import InventoryPage from './pages/Inventory';
import LoginPage from './pages/Login';
import MaintenancePage from './pages/Maintenance';
import NotFoundPage from './pages/NotFound';
import OverviewPage from './pages/Overview';
import RatesPage from './pages/Rates';
import ReportsPage from './pages/Reports';
import ReservationDetailPage from './pages/ReservationDetail';
import ReservationsPage from './pages/Reservations';
import SettingsPage from './pages/Settings';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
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
                  path="housekeeping"
                  element={
                    <Gate permission="housekeeping:read">
                      <HousekeepingPage />
                    </Gate>
                  }
                />
                <Route
                  path="maintenance"
                  element={
                    <Gate permission="maintenance:read">
                      <MaintenancePage />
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
                  path="guests"
                  element={
                    <Gate permission="guests:read">
                      <GuestsPage />
                    </Gate>
                  }
                />
                <Route
                  path="guests/:id"
                  element={
                    <Gate permission="guests:read">
                      <GuestDetailPage />
                    </Gate>
                  }
                />
                <Route
                  path="rates"
                  element={
                    <Gate permission="rates:read">
                      <RatesPage />
                    </Gate>
                  }
                />
                <Route
                  path="inventory"
                  element={
                    <Gate permission="inventory:read">
                      <InventoryPage />
                    </Gate>
                  }
                />
                <Route
                  path="finance"
                  element={
                    <Gate permission="finance:read">
                      <FinancePage />
                    </Gate>
                  }
                />
                <Route
                  path="distribution"
                  element={
                    <Gate permission="channels:read">
                      <DistributionPage />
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
                  path="reports"
                  element={
                    <Gate permission="reports:read">
                      <ReportsPage />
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
