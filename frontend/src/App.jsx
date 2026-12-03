import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import Navbar from "./components/Navbar";
import { AuthProvider } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { AuthGate } from "./components/Shared";
import HomePage from "./pages/HomePage";
import AboutPage from "./pages/AboutPage";
import MembershipPage from "./pages/MembershipPage";
import JoinPage from "./pages/JoinPage";
import { LoginPage, RegisterPage, VerifyEmailPage } from "./pages/AuthPages";
import {
  CoachesPage,
  CoachProfilePage,
  BecomeCoachPage,
} from "./pages/CoachesPages";
import EquipmentPage from "./pages/EquipmentPage";
import LocationsPage from "./pages/LocationsPage";
import ContactPage from "./pages/ContactPage";
import { ShopPage, ProductPage } from "./pages/ShopPages";
import CartPage from "./pages/CartPage";
import DashboardPage from "./pages/DashboardPage";
import MyMembershipPage from "./pages/MyMembershipPage";
import DigitalCardPage from "./pages/DigitalCardPage";
import PhysicalCardPage from "./pages/PhysicalCardPage";
import AttendancePage from "./pages/AttendancePage";
import RenewalPage from "./pages/RenewalPage";
import CoachRequestsPage from "./pages/CoachRequestsPage";
import OrdersPage from "./pages/OrdersPage";
import PaymentReturnPage from "./pages/PaymentReturnPage";
import FaqChatWidget from "./components/FaqChatWidget";
import "./index.css";
const AdminAttendancePage = lazy(() => import("./pages/AdminAttendancePage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
function Layout() {
  return (
    <>
      <Navbar />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/membership" element={<MembershipPage />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/coaches" element={<CoachesPage />} />
        <Route path="/coaches/:slug" element={<CoachProfilePage />} />
        <Route path="/become-coach" element={<BecomeCoachPage />} />
        <Route path="/equipment" element={<EquipmentPage />} />
        <Route path="/locations" element={<LocationsPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/shop" element={<ShopPage />} />
        <Route path="/shop/:id" element={<ProductPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/admin" element={<AuthGate><Suspense fallback={<div className="page-shell">Loading staff workspace…</div>}><AdminPage /></Suspense></AuthGate>} />
        <Route
          path="/payment/return"
          element={
            <AuthGate>
              <PaymentReturnPage />
            </AuthGate>
          }
        />
        <Route
          path="/admin/attendance"
          element={
            <AuthGate>
              <Suspense fallback={<div className="page-shell">Loading attendance desk…</div>}>
                <AdminAttendancePage />
              </Suspense>
            </AuthGate>
          }
        />
        <Route
          path="/dashboard"
          element={
            <AuthGate>
              <DashboardPage />
            </AuthGate>
          }
        />
        <Route
          path="/membership/my"
          element={
            <AuthGate>
              <MyMembershipPage />
            </AuthGate>
          }
        />
        <Route
          path="/membership/card"
          element={
            <AuthGate>
              <DigitalCardPage />
            </AuthGate>
          }
        />
        <Route
          path="/membership/physical-card"
          element={
            <AuthGate>
              <PhysicalCardPage />
            </AuthGate>
          }
        />
        <Route
          path="/attendance"
          element={
            <AuthGate>
              <AttendancePage />
            </AuthGate>
          }
        />
        <Route
          path="/membership/renew"
          element={
            <AuthGate>
              <RenewalPage />
            </AuthGate>
          }
        />
        <Route
          path="/coach-requests"
          element={
            <AuthGate>
              <CoachRequestsPage />
            </AuthGate>
          }
        />
        <Route
          path="/orders"
          element={
            <AuthGate>
              <OrdersPage />
            </AuthGate>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <FaqChatWidget />
    </>
  );
}
export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <BrowserRouter>
          <Layout />
        </BrowserRouter>
      </CartProvider>
    </AuthProvider>
  );
}
