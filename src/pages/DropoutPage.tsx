import LegacyPage from './LegacyPage';
import markup from './markup/dropout.htm?raw';
import { requireAuth } from '../lib/auth';
import { initDropout } from '../lib/dropout';
import { APP_CONFIG } from '../lib/app-config';
import { dropoutTerms, localizeDropoutMarkup } from '../lib/dropout-terms';

const terms = dropoutTerms(APP_CONFIG.schoolType);
const html = localizeDropoutMarkup(markup, terms);

export default function DropoutPage() {
  return (
    <LegacyPage
      html={html}
      title={terms.info}
      onMount={async () => {
        await requireAuth();
    await initDropout();
        
      }}
    />
  );
}
