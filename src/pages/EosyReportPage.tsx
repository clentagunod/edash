import LegacyPage from './LegacyPage';
import markup from './markup/eosy-report.htm?raw';
import { requireAuth } from '../lib/auth';
import { initEosyReport } from '../lib/eosy-report';
import { APP_CONFIG } from '../lib/app-config';
import { dropoutTerms, localizeDropoutMarkup } from '../lib/dropout-terms';

const html = localizeDropoutMarkup(markup, dropoutTerms(APP_CONFIG.schoolType));

export default function EosyReportPage() {
  return (
    <LegacyPage
      html={html}
      title="EOSY Status Report"
      onMount={async () => {
        await requireAuth();
    await initEosyReport();
        
      }}
    />
  );
}
