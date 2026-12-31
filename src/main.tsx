import "@fontsource-variable/inter";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import "./index.css";
import { Layout } from "./layout";
import { DoctorPage } from "./pages/doctor";
import { DoctorsPage } from "./pages/doctors";
import { FinancePage } from "./pages/finance";
import { JoinPage } from "./pages/join";
import { PatientPage } from "./pages/patient";
import { PatientsPage } from "./pages/patients";
import { SchedulePage } from "./pages/schedule";
import { ServicesPage } from "./pages/services";
import { SettingsPage } from "./pages/settings";
import { SoonPage } from "./pages/soon";
import { Toaster } from "./ui/toast";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL as string);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ConvexProvider client={convex}>
      <BrowserRouter>
        <Routes>
          <Route path="/join/:id" element={<JoinPage />} />
          <Route element={<Layout />}>
            <Route path="/schedule" element={<SchedulePage />} />
            <Route path="/patients" element={<PatientsPage />} />
            <Route path="/patients/:id" element={<PatientPage />} />
            <Route path="/doctors" element={<DoctorsPage />} />
            <Route path="/doctors/:id" element={<DoctorPage />} />
            <Route path="/services" element={<ServicesPage />} />
            <Route path="/finance" element={<FinancePage />} />
            <Route
              path="/analytics"
              element={<SoonPage title="Аналитика" text="Здесь будут загрузка врачей, посещаемость и выручка клиники." />}
            />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/schedule" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <Toaster />
    </ConvexProvider>
  </StrictMode>,
);
