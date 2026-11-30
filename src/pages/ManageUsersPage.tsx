import LegacyPage from './LegacyPage';
import '../styles/pages/manage-users.css';
import '../styles/components/student-card-template.css';
import html from './markup/manage-users.htm?raw';
import { requireAuth } from '../lib/auth';
import { initManageUsers } from '../lib/manage-users';
import { initAdminOptions } from '../lib/admin-options';
import { AdminCardTemplateChooser } from './PrintCardPage';
import '../lib/firestore-backup';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import CertificatePreferencesPanel from '../components/CertificatePreferencesPanel';
import RecordDocumentPreferencesPanel from '../components/RecordDocumentPreferencesPanel';
import SignatureLibraryPanel from '../components/SignatureLibraryPanel';
import { isSchoolAdmin } from '../lib/app-config';
import ParentPortalLinkPanel from '../components/ParentPortalLinkPanel';
import SchoolLoginLinkPanel from '../components/SchoolLoginLinkPanel';
import PerformanceIndicatorsPanel from '../components/PerformanceIndicatorsPanel';
import SchoolStructureWorkspace from '../components/SchoolStructureWorkspace';

export default function ManageUsersPage() {
  const [ready, setReady] = useState(false);
  return (
    <LegacyPage
      html={html}
      title="Admin Console"
      portalSelector="#adminCardTemplateChooser"
      children={<><AdminCardTemplateChooser />{ready && <><SchoolStructurePortal /><CertificatePreferencesPortal /><RecordPreferencesPortal /><SignatureLibraryPortal /><SchoolLoginLinkPortal /><ParentPortalLinkPortal /><PerformanceIndicatorsPortal /></>}</>}
      onMount={async () => {
        await requireAuth();
        setReady(isSchoolAdmin());
        await Promise.all([initManageUsers(), initAdminOptions()]);
      }}
    />
  );
}

function SchoolStructurePortal() {
  const target = document.getElementById('adminSchoolStructureRoot');
  return target ? createPortal(<SchoolStructureWorkspace />, target) : null;
}

function PerformanceIndicatorsPortal() {
  const target = document.getElementById('adminPerformanceIndicatorsRoot');
  return target ? createPortal(<PerformanceIndicatorsPanel />, target) : null;
}

function CertificatePreferencesPortal() {
  const target = document.getElementById('adminCertificatePreferencesRoot');
  return target ? createPortal(<CertificatePreferencesPanel />, target) : null;
}

function SchoolLoginLinkPortal() {
  const target = document.getElementById('adminSchoolLoginLinkRoot');
  return target ? createPortal(<SchoolLoginLinkPanel />, target) : null;
}

function ParentPortalLinkPortal() {
  const target = document.getElementById('adminParentPortalLinkRoot');
  return target ? createPortal(<ParentPortalLinkPanel />, target) : null;
}

function RecordPreferencesPortal() {
  const request = document.getElementById('adminSf10PreferencesRoot');
  const envelope = document.getElementById('adminEnvelopePreferencesRoot');
  return <>{request && createPortal(<RecordDocumentPreferencesPanel kind="sf10-request" />, request)}{envelope && createPortal(<RecordDocumentPreferencesPanel kind="outgoing-envelope" />, envelope)}</>;
}

function SignatureLibraryPortal() {
  const target = document.getElementById('adminSignatureLibraryRoot');
  return target ? createPortal(<SignatureLibraryPanel />, target) : null;
}
