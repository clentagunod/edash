import LegacyPage from './LegacyPage';
import html from './markup/reports.htm?raw';
import { requireAuth } from '../lib/auth';
import { initReports } from '../lib/reports';

export default function ReportsPage() {
  return (
    <LegacyPage
      html={html}
      title="Statistics"
      onMount={async () => {
        await requireAuth();
    await initReports();
        
      }}
    />
  );
}
