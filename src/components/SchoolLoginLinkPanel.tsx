import { APP_CONFIG } from '../lib/app-config';
import { schoolLoginUrl } from '../lib/school-login-links';
import SchoolLinkField from './SchoolLinkField';

export default function SchoolLoginLinkPanel() {
  return <SchoolLinkField
    id="schoolLoginLink"
    label="School-specific sign-in link"
    description="Share this link or use it for a QR code. Staff go directly to your school’s sign-in page without choosing a school."
    url={schoolLoginUrl(APP_CONFIG.schoolId)}
    copiedMessage="Sign-in link copied. Share it with your school’s staff."
    openLabel="Open sign-in"
    note="Anyone with the link sees only the sign-in page. Staff still need their own school account."
  />;
}
