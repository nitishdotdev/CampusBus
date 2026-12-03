import React, { useEffect, lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { flushPendingLogoutV1 } from "./services/v1/auth";
import { AppProvider } from "./store/AppContext";
import { AppShell } from "./components/layout/AppShell";
import { LandingPage } from "./pages/LandingPage";
import  StudentSchedules  from "./pages/student/StudentSchedules";
import StudentComplaints from "./pages/student/StudentComplaints";
import AdminSchedules from "./pages/admin/AdminSchedules";
import AdminComplaints from "./pages/admin/AdminComplaints";

// Route-level code splitting: each role loads only its own pages.
const NotFoundPage = lazy(() => import("./pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })));
const LoginPage = lazy(() => import("./pages/auth/LoginPage").then((m) => ({ default: m.LoginPage })));
const RoleSelectPage = lazy(() => import("./pages/auth/RoleSelectPage").then((m) => ({ default: m.RoleSelectPage })));
const StudentDashboard = lazy(() => import("./pages/student/StudentDashboard").then((m) => ({ default: m.StudentDashboard })));
const StudentLiveBuses = lazy(() => import("./pages/student/StudentLiveBuses").then((m) => ({ default: m.StudentLiveBuses })));
const StudentRoutes = lazy(() => import("./pages/student/StudentRoutes").then((m) => ({ default: m.StudentRoutes })));
const StudentNotifications = lazy(() => import("./pages/student/StudentNotifications").then((m) => ({ default: m.StudentNotifications })));
const StudentProfile = lazy(() => import("./pages/student/StudentProfile").then((m) => ({ default: m.StudentProfile })));
const DriverDashboard = lazy(() => import("./pages/driver/DriverDashboard").then((m) => ({ default: m.DriverDashboard })));
const DriverHistory = lazy(() => import("./pages/driver/DriverHistory").then((m) => ({ default: m.DriverHistory })));
const DriverProfile = lazy(() => import("./pages/driver/DriverProfile").then((m) => ({ default: m.DriverProfile })));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard").then((m) => ({ default: m.AdminDashboard })));
const AdminLiveFleet = lazy(() => import("./pages/admin/AdminLiveFleet").then((m) => ({ default: m.AdminLiveFleet })));
const AdminBuses = lazy(() => import("./pages/admin/AdminBuses").then((m) => ({ default: m.AdminBuses })));
const AdminRoutes = lazy(() => import("./pages/admin/AdminRoutes").then((m) => ({ default: m.AdminRoutes })));
const AdminDirectory = lazy(() => import("./pages/admin/AdminDirectory").then((m) => ({ default: m.AdminDirectory })));
const AdminAlerts = lazy(() => import("./pages/admin/AdminAlerts").then((m) => ({ default: m.AdminAlerts })));
const AdminAnalytics = lazy(() => import("./pages/admin/AdminAnalytics").then((m) => ({ default: m.AdminAnalytics })));
const AdminSettings = lazy(() => import("./pages/admin/AdminSettings").then((m) => ({ default: m.AdminSettings })));
const DriverRoute = lazy(() => import("./pages/driver/DriverRoute").then((m) => ({ default: m.DriverRoute })));
const DriverNotifications = lazy(() => import("./pages/driver/DriverNotifications").then((m) => ({ default: m.DriverNotifications })));
const AdminAssignments = lazy(() => import("./pages/admin/AdminAssignments").then((m) => ({ default: m.AdminAssignments })));

export default function App() {
  // Retry any logout that failed to reach the server in an earlier page load.
  useEffect(() => { void flushPendingLogoutV1(); }, []);
  return (
    <AppProvider>
      <BrowserRouter>
<Suspense fallback={<div role="status" aria-live="polite" className="p-6 text-sm text-slate-600">Loading page…</div>}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/roles" element={<RoleSelectPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route element={<AppShell />}>
            <Route path="/student" element={<StudentDashboard />} />
            <Route path="/student/live" element={<StudentLiveBuses />} />
            <Route path="/student/routes" element={<StudentRoutes />} />
            <Route path="/student/schedules" element={<StudentSchedules />} />
            <Route path="/student/complaints" element={<StudentComplaints />} />
            <Route
              path="/student/notifications"
              element={<StudentNotifications />}
            />
            <Route path="/student/profile" element={<StudentProfile />} />
            <Route path="/driver" element={<DriverDashboard />} />
            <Route path="/driver/route" element={<DriverRoute />} />
            <Route path="/driver/history" element={<DriverHistory />} />
            <Route path="/driver/notifications" element={<DriverNotifications />} />
            <Route path="/driver/profile" element={<DriverProfile />} />
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="/admin/fleet" element={<AdminLiveFleet />} />
            <Route path="/admin/buses" element={<AdminBuses />} />
            <Route path="/admin/routes" element={<AdminRoutes />} />
            <Route path="/admin/assignments" element={<AdminAssignments />} />
            <Route path="/admin/directory" element={<AdminDirectory />} />
            <Route path="/admin/alerts" element={<AdminAlerts />} />
            <Route path="/admin/analytics" element={<AdminAnalytics />} />
            <Route path="/admin/settings" element={<AdminSettings />} />
            <Route path="/admin/schedules" element={<AdminSchedules />} />
            <Route path="/admin/complaints" element={<AdminComplaints />} />
          </Route>
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AppProvider>
  );
}
