import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { I18nProvider } from './i18n';
import { Layout } from './components/Layout';
import ActivitiesPage from './pages/Activities';
import BookPage from './pages/Book';
import BookingViewPage from './pages/BookingView';
import CheckoutPage from './pages/Checkout';
import ContactPage from './pages/Contact';
import ExperiencesPage from './pages/Experiences';
import GalleryPage from './pages/Gallery';
import HomePage from './pages/Home';
import LegalPage from './pages/Legal';
import ManagePage from './pages/Manage';
import NotFoundPage from './pages/NotFound';
import StayPage from './pages/Stay';
import StayDetailPage from './pages/StayDetail';

export default function App() {
  return (
    <I18nProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="stay" element={<StayPage />} />
            <Route path="stay/:slug" element={<StayDetailPage />} />
            <Route path="experiences" element={<ExperiencesPage />} />
            <Route path="activities" element={<ActivitiesPage />} />
            <Route path="gallery" element={<GalleryPage />} />
            <Route path="contact" element={<ContactPage />} />
            <Route path="book" element={<BookPage />} />
            <Route path="book/checkout" element={<CheckoutPage />} />
            <Route path="booking/:token" element={<BookingViewPage />} />
            <Route path="manage" element={<ManagePage />} />
            <Route path="legal" element={<Navigate to="/legal/terms" replace />} />
            <Route path="legal/:page" element={<LegalPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </I18nProvider>
  );
}
