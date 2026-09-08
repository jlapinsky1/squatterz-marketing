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

export default function App() {
  return (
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
    </Routes>
  );
}
