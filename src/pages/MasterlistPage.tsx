import LegacyPage from './LegacyPage';
import markup from './markup/masterlist.htm?raw';
import { requireAuth } from '../lib/auth';
import { initLearnerListPage, refreshLearnersFromLive } from '../lib/learner-list';
import { useState } from 'react';
import StudentImportLauncher from '../components/StudentImportLauncher';
import AttendanceImportLauncher from '../components/AttendanceImportLauncher';
import { APP_CONFIG } from '../lib/app-config';
import { dropoutTerms, localizeDropoutMarkup } from '../lib/dropout-terms';

const html = localizeDropoutMarkup(markup, dropoutTerms(APP_CONFIG.schoolType));

function refreshImportedLearners() { void refreshLearnersFromLive(); }

export default function MasterlistPage() {
  const [ready, setReady] = useState(false);
  return (
    <LegacyPage
      html={html}
      title="Learner Masterlist"
      portalSelector="#masterlistImportRoot"
      children={ready ? <><StudentImportLauncher onComplete={refreshImportedLearners} /><AttendanceImportLauncher onComplete={refreshImportedLearners} /></> : null}
      onMount={async () => {
        await requireAuth();
        await initLearnerListPage({ program: "", activeNavKey: "masterlist", title: "Learner Masterlist" });
        setReady(true);
      }}
    />
  );
}
