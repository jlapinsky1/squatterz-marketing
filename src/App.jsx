import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Commercial from './pages/Commercial';
import PropertyManagementCleanup from './pages/commercial/PropertyManagementCleanup';
import ApartmentCleanouts from './pages/commercial/ApartmentCleanouts';
import EvictionCleanup from './pages/commercial/EvictionCleanup';
import UnitTurnoverCleanout from './pages/commercial/UnitTurnoverCleanout';
import BulkTrashRemoval from './pages/commercial/BulkTrashRemoval';
import IllegalDumpingRemoval from './pages/commercial/IllegalDumpingRemoval';
import ClientPortalPage from './pages/commercial/ClientPortalPage';
import ServiceArea from './pages/commercial/ServiceArea';
import PortalStart from './pages/PortalStart';
import ClientLogin from './pages/ClientLogin';
import ClientPortal from './pages/ClientPortal';
import AdminLogin from './pages/AdminLogin';
import CommercialAdminPage from './pages/CommercialAdminPage';

const CommercialQuotePage = lazy(() => import('./pages/CommercialQuotePage'));

export default function App() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0f0d]" />}>
    <Routes>
      <Route path="/" element={<Commercial />} />
      <Route path="/commercial" element={<Navigate to="/" replace />} />
      <Route path="/commercial/property-management-cleanup" element={<PropertyManagementCleanup />} />
      <Route path="/commercial/apartment-cleanouts" element={<ApartmentCleanouts />} />
      <Route path="/commercial/eviction-cleanup" element={<EvictionCleanup />} />
      <Route path="/commercial/unit-turnover-cleanout" element={<UnitTurnoverCleanout />} />
      <Route path="/commercial/bulk-trash-removal" element={<BulkTrashRemoval />} />
      <Route path="/commercial/illegal-dumping-removal" element={<IllegalDumpingRemoval />} />
      <Route path="/commercial/client-portal" element={<ClientPortalPage />} />
      <Route path="/commercial/service-area" element={<ServiceArea />} />

      <Route path="/portal/start" element={<PortalStart />} />
      <Route path="/portal/login" element={<ClientLogin />} />
      <Route path="/portal" element={<ClientPortal />} />
      <Route path="/commercial/quote/:token" element={<CommercialQuotePage />} />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin" element={<CommercialAdminPage />} />
    </Routes>
    </Suspense>
  );
}
