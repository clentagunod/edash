import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, Routes, Route, Navigate, matchPath, useLocation, useNavigate } from 'react-router-dom';
import LoginPage from './pages/LoginPage';
import SchoolSelectionPage from './pages/SchoolSelectionPage';
import RouteErrorBoundary from './components/RouteErrorBoundary';
import PrintableAccessGate from './components/PrintableAccessGate';
import RouteLoadingFallback from './components/RouteLoadingFallback';
import MaintenancePage from './pages/MaintenancePage';
import { APP_CONFIG, isVisitorSession } from './lib/app-config';
import { auth } from './lib/firebase';
import { resolveMaintenanceMode, startModeSettingsListener, useModeSettings } from './lib/mode-settings';
import { clearTenantSession } from './lib/tenant-session';
import { handlePageLinkClick } from './lib/page-navigation';
import { canonicalPagePath } from './lib/page-paths';
import { clearStoredSchool, getRegisteredSchool, getRegisteredSchools, getStoredSchool, sameSchoolRegistration, storeActiveSchool, storeParentPortalSchool } from './lib/school-registry';
import { replaceWithParentPortal } from './lib/parent-portal-links';

const initialTenantSchool = getStoredSchool();

function EduAiAvailabilityNotice({ schoolId }: { schoolId: string }) {
  const [visible, setVisible] = useState(() => {
    try {
      return sessionStorage.getItem(`edash.eduaiNoticeSeen.${schoolId}`) !== 'true';
    } catch (error) {
      console.error('Could not read EduAI announcement state:', error);
      return true;
    }
  });

  useEffect(() => {
    if (!visible) return;
    try {
      sessionStorage.setItem(`edash.eduaiNoticeSeen.${schoolId}`, 'true');
    } catch (error) {
      console.error('Could not save EduAI announcement state:', error);
    }
  }, [schoolId, visible]);

  if (!visible) return null;
  return (
    <aside className="eduai-availability-notice" role="status" aria-live="polite" aria-label="EduAI is Available">
      <span className="eduai-availability-art" aria-hidden="true">
        <svg viewBox="0 0 48 48" fill="none">
          <path d="M24 4.5 27.7 18l13.8 4.5-13.8 4.1L24 40.5l-3.7-13.9L6.5 22.5 20.3 18 24 4.5Z" />
          <path d="m38 5 .9 3.1L42 9l-3.1.9L38 13l-.9-3.1L34 9l3.1-.9L38 5Z" />
        </svg>
      </span>
      <div className="eduai-availability-copy">
        <span className="eduai-availability-eyebrow">A new school sidekick</span>
        <strong>EduAI is Available</strong>
        <p>A little more help for planning, teaching, and learner support.</p>
        <Link
          className="eduai-availability-link"
          to="/pages/eduai"
          onClick={() => setVisible(false)}
        >
          Meet EduAI
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M4 10h12m-5-5 5 5-5 5" />
          </svg>
        </Link>
      </div>
      <button
        className="eduai-availability-close"
        type="button"
        aria-label="Dismiss EduAI availability announcement"
        onClick={() => setVisible(false)}
      >
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="m5 5 10 10M15 5 5 15" />
        </svg>
      </button>
    </aside>
  );
}

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const ParentPortalPage = lazy(() => import('./pages/ParentPortalPage'));
const MasterlistPage = lazy(() => import('./pages/MasterlistPage'));
const ParentListPage = lazy(() => import('./pages/ParentListPage'));
const Program4psPage = lazy(() => import('./pages/Program4psPage'));
const ProgramIpPage = lazy(() => import('./pages/ProgramIpPage'));
const ProgramSnedPage = lazy(() => import('./pages/ProgramSnedPage'));
const ProgramAralPage = lazy(() => import('./pages/ProgramAralPage'));
const ProgramMuslimPage = lazy(() => import('./pages/ProgramMuslimPage'));
const CustomProgramPage = lazy(() => import('./pages/CustomProgramPage'));
const EnrollmentDataPage = lazy(() => import('./pages/EnrollmentDataPage'));
const DataPage = lazy(() => import('./pages/DataPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const EosyReportPage = lazy(() => import('./pages/EosyReportPage'));
const GradesProfilePage = lazy(() => import('./pages/GradesProfilePage'));
const PrintCardPage = lazy(() => import('./pages/PrintCardPage'));
const PrintablesPage = lazy(() => import('./pages/PrintablesPage'));
const PrintCertificatePage = lazy(() => import('./pages/PrintCertificatePage'));
const ReadingProfilePage = lazy(() => import('./pages/ReadingProfilePage'));
const MathProfilePage = lazy(() => import('./pages/MathProfilePage'));
const NutritionalStatusPage = lazy(() => import('./pages/NutritionalStatusPage'));
const TransferInfoPage = lazy(() => import('./pages/TransferInfoPage'));
const DropoutPage = lazy(() => import('./pages/DropoutPage'));
const PromotionPage = lazy(() => import('./pages/PromotionPage'));
const RetentionPage = lazy(() => import('./pages/RetentionPage'));
const AuditLogPage = lazy(() => import('./pages/AuditLogPage'));
const FeedbackPage = lazy(() => import('./pages/FeedbackPage'));
const TrashPage = lazy(() => import('./pages/TrashPage'));
const UtilitiesPage = lazy(() => import('./pages/UtilitiesPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const ManageUsersPage = lazy(() => import('./pages/ManageUsersPage'));
const DeveloperConsolePage = lazy(() => import('./pages/DeveloperConsolePage'));
const EduaiPage = lazy(() => import('./pages/EduaiPage'));
const PreferencesPage = lazy(() => import('./pages/PreferencesPage'));
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicyPage'));
const SchoolLoginLinkPage = lazy(() => import('./pages/SchoolLoginLinkPage'));

export function SchoolRegistrationGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const parentSchoolId = matchPath('/parent/:schoolId', location.pathname)?.params.schoolId;
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<'checking' | 'active' | 'denied' | 'unavailable'>('checking');
  const [verifiedPath, setVerifiedPath] = useState<string | null>(null);
  const [eduAiEnabled, setEduAiEnabled] = useState(false);
  // A school sign-in link resolves its own school, so the stored school must not redirect it.
  const isPublicRoute = location.pathname === '/' ||
    location.pathname === '/select-school' ||
    location.pathname === '/privacy-policy' ||
    matchPath('/login/:schoolId', location.pathname) !== null;

  useEffect(() => {
    if (isPublicRoute) {
      setStatus('checking');
      setVerifiedPath(null);
      return;
    }
    let disposed = false;
    let verificationRun = 0;
    setStatus('checking');
    setVerifiedPath(null);

    const verifyRegistration = async () => {
      const run = ++verificationRun;
      if (parentSchoolId !== undefined) {
        try {
          const registeredSchool = await getRegisteredSchool(parentSchoolId);
          if (disposed || run !== verificationRun) return;
          if (!registeredSchool) {
            setStatus('denied');
            setVerifiedPath(location.pathname);
            return;
          }
          const storedSchool = getStoredSchool();
          if (!initialTenantSchool || !storedSchool ||
            !sameSchoolRegistration(initialTenantSchool, registeredSchool) ||
            !sameSchoolRegistration(storedSchool, registeredSchool)) {
            // Tenant SDKs initialize at module load. Never render this portal
            // against the previous school's Firebase instances.
            clearTenantSession();
            storeParentPortalSchool(registeredSchool);
            replaceWithParentPortal(registeredSchool.id);
            return;
          }
          storeParentPortalSchool(registeredSchool);
          setStatus('active');
          setVerifiedPath(location.pathname);
        } catch (error) {
          if (disposed || run !== verificationRun) return;
          setStatus('unavailable');
          setVerifiedPath(location.pathname);
          console.error('Could not open the school parent portal:', error);
        }
        return;
      }
      const school = getStoredSchool();
      if (!school || !initialTenantSchool || !sameSchoolRegistration(initialTenantSchool, school)) {
        if (!school) clearStoredSchool();
        clearTenantSession();
        try {
          await auth.signOut();
        } catch (error) {
          console.error('Could not sign out after the selected school changed:', error);
        }
        if (!disposed && run === verificationRun) {
          setStatus('denied');
          setVerifiedPath(location.pathname);
        }
        return;
      }
      try {
        const registeredSchools = await getRegisteredSchools();
        if (disposed || run !== verificationRun) return;
        const latestSchool = getStoredSchool();
        if (!latestSchool || !sameSchoolRegistration(initialTenantSchool, latestSchool) ||
          !sameSchoolRegistration(school, latestSchool)) {
          clearTenantSession();
          try {
            await auth.signOut();
          } catch (error) {
            console.error('Could not sign out after the selected school changed:', error);
          }
          if (!disposed && run === verificationRun) {
            setStatus('denied');
            setVerifiedPath(location.pathname);
          }
          return;
        }
        const registeredSchool = registeredSchools.find((registered) => registered.id === school.id);
        if (registeredSchool && sameSchoolRegistration(registeredSchool, school)) {
          setEduAiEnabled(registeredSchool.canUseEduAI === true);
          if (registeredSchool.colorGradientTag !== school.colorGradientTag ||
            registeredSchool.projectName !== school.projectName ||
            registeredSchool.projectNameMeaning !== school.projectNameMeaning) {
            storeActiveSchool(registeredSchool);
            if (location.pathname === '/login') {
              window.location.reload();
              return;
            }
          }
          setStatus('active');
          setVerifiedPath(location.pathname);
          return;
        }
        if (registeredSchool) {
          clearTenantSession();
          try {
            await auth.signOut();
          } catch (error) {
            console.error('Could not sign out after school registration settings changed:', error);
            if (!disposed) {
              if (run !== verificationRun) return;
              setStatus('unavailable');
              setVerifiedPath(location.pathname);
            }
            return;
          }
          if (disposed || run !== verificationRun) return;
          storeActiveSchool(registeredSchool);
          window.location.reload();
          return;
        }
        clearStoredSchool();
        clearTenantSession();
        try {
          await auth.signOut();
        } catch (error) {
          console.error('Could not sign out after school registration was revoked:', error);
        }
        if (disposed || run !== verificationRun) return;
        setStatus('denied');
        setVerifiedPath(location.pathname);
      } catch (error) {
        if (!disposed && run === verificationRun) {
          setStatus('unavailable');
          setVerifiedPath(location.pathname);
          console.error('Could not verify school registration:', error);
        }
      }
    };

    const onStorageChange = (event: StorageEvent) => {
      if (event.key !== null && event.key !== 'edash.activeSchool') return;
      setStatus('checking');
      setVerifiedPath(null);
      void verifyRegistration();
    };

    void verifyRegistration();
    const interval = window.setInterval(() => void verifyRegistration(), 35_000);
    window.addEventListener('storage', onStorageChange);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener('storage', onStorageChange);
    };
  }, [isPublicRoute, location.pathname, parentSchoolId, retry]);

  if (isPublicRoute) return children;
  const routeStatus = verifiedPath === location.pathname ? status : 'checking';
  if (routeStatus === 'active') {
    const activeSchool = getStoredSchool();
    const showEduAiNotice = eduAiEnabled &&
      location.pathname.startsWith('/pages/') &&
      location.pathname !== '/pages/eduai' &&
      !isVisitorSession();
    return (
      <>
        {children}
        {showEduAiNotice && activeSchool && <EduAiAvailabilityNotice key={activeSchool.id} schoolId={activeSchool.id} />}
      </>
    );
  }
  if (routeStatus === 'denied' && parentSchoolId === undefined) return <Navigate to="/select-school" replace />;

  if (routeStatus === 'checking') {
    return <RouteLoadingFallback pageLoading={location.pathname.startsWith('/pages/')} />;
  }

  return (
    <main className="school-access-error" role="alert" aria-live="assertive">
      <div className="school-access-error-content">
        <strong>{parentSchoolId !== undefined ? 'This school’s parent portal is unavailable' : 'School access could not be verified'}</strong>
        <span>{parentSchoolId !== undefined ? 'Check the school link or try again. If the problem continues, contact your school office.' : 'The school directory is temporarily unavailable. Access is paused to protect school data.'}</span>
        <button className="school-access-retry" type="button" onClick={() => setRetry((value) => value + 1)}>
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M16.2 8A6.5 6.5 0 1 0 16.5 10M16.2 4.5V8h-3.5" />
          </svg>
          Try again
        </button>
        {parentSchoolId !== undefined && <Link to="/select-school">Choose another school</Link>}
      </div>
    </main>
  );
}

/** Page routes use extensionless paths; legacy addresses are replaced before gating. */
export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [modeSettingsRetry, setModeSettingsRetry] = useState(0);
  const modeSettings = useModeSettings();

  useEffect(() => startModeSettingsListener(), [modeSettingsRetry]);

  useEffect(() => {
    const onPageLinkClick = (event: MouseEvent) => handlePageLinkClick(event, navigate);
    document.addEventListener('click', onPageLinkClick);
    return () => document.removeEventListener('click', onPageLinkClick);
  }, [navigate]);

  const canonicalPath = canonicalPagePath(location.pathname);
  if (canonicalPath !== location.pathname) {
    return <Navigate to={`${canonicalPath}${location.search}${location.hash}`} state={location.state} replace />;
  }

  if (resolveMaintenanceMode(modeSettings.isMaintenanceMode)) {
    return <MaintenancePage />;
  }
  if (modeSettings.status === 'loading') {
    return <RouteLoadingFallback pageLoading={false} />;
  }
  if (modeSettings.status === 'error') {
    return (
      <main className="school-access-error" role="alert" aria-live="assertive">
        <div className="school-access-error-content">
          <strong>Mode settings could not be loaded</strong>
          <span>The centralized E-Dash settings are temporarily unavailable.</span>
          <button className="school-access-retry" type="button" onClick={() => setModeSettingsRetry((value) => value + 1)}>
            Try again
          </button>
        </div>
      </main>
    );
  }
  const isPageRoute = location.pathname.startsWith('/pages/');
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<RouteLoadingFallback pageLoading={isPageRoute} />}>
        <SchoolRegistrationGate>
          <Routes>
          <Route path="/" element={<SchoolSelectionPage />} />
          <Route path="/select-school" element={<SchoolSelectionPage />} />
          <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/login/:schoolId" element={<SchoolLoginLinkPage />} />
          <Route path="/parent" element={<ParentPortalPage />} />
          <Route path="/parent/:schoolId" element={<ParentPortalPage />} />

          <Route path="/pages/dashboard" element={<DashboardPage />} />
          <Route path="/pages/masterlist" element={<MasterlistPage />} />
          <Route path="/pages/parent-list" element={<ParentListPage />} />
          <Route path="/pages/program-4ps" element={<Program4psPage />} />
          <Route path="/pages/program-ip" element={<ProgramIpPage />} />
          <Route path="/pages/program-sned" element={<ProgramSnedPage />} />
          <Route path="/pages/program-aral" element={<ProgramAralPage />} />
          <Route path="/pages/program-muslim" element={<ProgramMuslimPage />} />
          <Route path="/pages/program-custom/:programId" element={<CustomProgramPage />} />
          <Route path="/pages/enrollment-data" element={<EnrollmentDataPage />} />
          <Route path="/pages/data" element={<DataPage />} />
          <Route path="/pages/reports" element={<ReportsPage />} />
          <Route path="/pages/eosy-report" element={<EosyReportPage />} />
          <Route path="/pages/grades-profile" element={<GradesProfilePage />} />
          <Route path="/pages/print-card" element={<PrintableAccessGate kind="student-card"><PrintCardPage /></PrintableAccessGate>} />
          <Route path="/pages/student-card" element={<PrintableAccessGate kind="student-card"><PrintablesPage key="student-card" kind="student-card" /></PrintableAccessGate>} />
          <Route path="/pages/good-moral" element={<PrintableAccessGate kind="good-moral"><PrintablesPage key="good-moral" kind="good-moral" /></PrintableAccessGate>} />
          <Route path="/pages/certificate-of-enrollment" element={<PrintableAccessGate kind="enrollment"><PrintablesPage key="enrollment" kind="enrollment" /></PrintableAccessGate>} />
          <Route path="/pages/print-good-moral" element={<PrintableAccessGate kind="good-moral"><PrintCertificatePage key="good-moral" kind="good-moral" /></PrintableAccessGate>} />
          <Route path="/pages/print-enrollment" element={<PrintableAccessGate kind="enrollment"><PrintCertificatePage key="enrollment" kind="enrollment" /></PrintableAccessGate>} />
          <Route path="/pages/request-permanent-records" element={<PrintableAccessGate kind="sf10-request"><PrintablesPage key="sf10-request" kind="sf10-request" /></PrintableAccessGate>} />
          <Route path="/pages/outgoing-records-envelope" element={<PrintableAccessGate kind="outgoing-envelope"><PrintablesPage key="outgoing-envelope" kind="outgoing-envelope" /></PrintableAccessGate>} />
          <Route path="/pages/print-sf10-request" element={<PrintableAccessGate kind="sf10-request"><PrintCertificatePage key="sf10-request" kind="sf10-request" /></PrintableAccessGate>} />
          <Route path="/pages/print-outgoing-envelope" element={<PrintableAccessGate kind="outgoing-envelope"><PrintCertificatePage key="outgoing-envelope" kind="outgoing-envelope" /></PrintableAccessGate>} />
          <Route path="/pages/reading-profile" element={<ReadingProfilePage />} />
          <Route path="/pages/math-profile" element={<MathProfilePage />} />
          <Route path="/pages/nutritional-status" element={<NutritionalStatusPage />} />
          <Route path="/pages/transfer-info" element={<TransferInfoPage />} />
          <Route path="/pages/dropout" element={<DropoutPage />} />
          <Route path="/pages/promotion" element={<PromotionPage />} />
          <Route path="/pages/retention" element={<RetentionPage />} />
          <Route path="/pages/audit-log" element={<AuditLogPage />} />
          <Route path="/pages/feedback" element={<FeedbackPage />} />
          <Route path="/pages/trash" element={<TrashPage />} />
          <Route path="/pages/utilities" element={<UtilitiesPage />} />
          <Route path="/pages/settings" element={<SettingsPage />} />
          <Route path="/pages/preferences" element={<PreferencesPage />} />
          <Route path="/pages/manage-users" element={<ManageUsersPage />} />
          <Route path="/pages/developer-console" element={<DeveloperConsolePage />} />
          <Route path="/pages/eduai" element={<EduaiPage />} />

          <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </SchoolRegistrationGate>
      </Suspense>
    </RouteErrorBoundary>
  );
}
