import { Navigate, Route, Routes } from "react-router-dom";
import Header from "./components/Header.jsx";
import ToastHost from "./components/ToastHost.jsx";
import Verify from "./pages/Verify.jsx";
import Admin from "./pages/Admin.jsx";
import Manufacturer from "./pages/Manufacturer.jsx";
import Distributor from "./pages/Distributor.jsx";
import Pharmacy from "./pages/Pharmacy.jsx";
import SecurityTest from "./pages/SecurityTest.jsx";

export default function App() {
  return (
    <div className="min-h-screen">
      <Header />
      <ToastHost />
      <main className="mx-auto max-w-6xl px-3 py-6 sm:px-6 sm:py-8">
        <Routes>
          <Route path="/" element={<Navigate to="/verify" replace />} />
          <Route path="/verify" element={<Verify />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/manufacturer" element={<Manufacturer />} />
          <Route path="/distributor" element={<Distributor />} />
          <Route path="/pharmacy" element={<Pharmacy />} />
          <Route path="/security-test" element={<SecurityTest />} />
          <Route path="*" element={<Navigate to="/verify" replace />} />
        </Routes>
      </main>
    </div>
  );
}
