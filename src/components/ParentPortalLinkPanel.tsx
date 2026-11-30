import { APP_CONFIG } from '../lib/app-config';
import { parentPortalUrl } from '../lib/parent-portal-links';
import SchoolLinkField from './SchoolLinkField';

export default function ParentPortalLinkPanel() {
  return <SchoolLinkField
    id="schoolParentPortalLink"
    label="School-specific parent portal link"
    description="Use this link for your school’s QR code. Parents go directly to the learner lookup without selecting a school or signing in."
    url={parentPortalUrl(APP_CONFIG.schoolId)}
    copiedMessage="Parent portal link copied. Use it as the destination for your school’s QR code."
    openLabel="Open portal"
    note="Parent Portal access must be enabled for families to view records."
  />;
}
