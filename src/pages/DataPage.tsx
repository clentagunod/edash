import LegacyPage from './LegacyPage';
import markup from './markup/data.htm?raw';
import { requireAuth } from '../lib/auth';
import { initDataPage } from '../lib/data';
import { APP_CONFIG } from '../lib/app-config';
import { dropoutTerms, localizeDropoutMarkup } from '../lib/dropout-terms';

const html = localizeDropoutMarkup(markup, dropoutTerms(APP_CONFIG.schoolType));

export default function DataPage() {
  return (
    <LegacyPage
      html={html}
      title="Data"
      onMount={async () => {
        await requireAuth();
    await initDataPage();
        
      }}
    />
  );
}
