import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { schoolRegistrationApi, type RegistrationReply } from '../lib/school-registration-api';
import { SCHOOL_TYPES, SCHOOL_TYPE_LABELS } from '../../shared/school-type.mjs';
import { useFormProgress } from '../hooks/useFormProgress';
import RegistrationColorField from '../components/RegistrationColorField';
import '../styles/pages/school-registration.css';

interface FieldProps {
  name: string;
  label: string;
  required?: boolean;
  type?: string;
  maxLength?: number;
  autoComplete?: string;
  defaultValue?: string;
  hint?: string;
  pattern?: string;
  placeholder?: string;
  wide?: boolean;
}

function Field({ name, label, required = false, type = 'text', maxLength = 160, hint, wide = false, ...props }: FieldProps) {
  return <div className={`enrollment-field${wide ? ' enrollment-field--wide' : ''}`}>
    <label htmlFor={name}>{label}{required && <span aria-hidden="true"> *</span>}</label>
    <input id={name} name={name} type={type} maxLength={maxLength} required={required}
      onInput={(event) => event.currentTarget.setCustomValidity('')}
      aria-describedby={hint ? `${name}-hint` : undefined} {...props} />
    {hint && <small id={`${name}-hint`}>{hint}</small>}
  </div>;
}

function readToken(): string {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token') || '';
  return /^[a-f0-9]{64}$/.test(token) ? token : '';
}

const HOME_URL = 'https://www.edash.online/';

const privacy = <p className="enrollment-privacy">By continuing, you acknowledge E-Dash’s{' '}
  <a href="https://www.edash.online/privacy-policy" target="_blank" rel="noopener noreferrer"><strong>Privacy Policy</strong></a>.</p>;

const svg = (children: ReactNode) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const ICONS = {
  school: svg(<path d="M3 21h18M5 21V10l7-5 7 5v11M9 21v-5h6v5" />),
  location: svg(<><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>),
  head: svg(<><circle cx="12" cy="8" r="4" /><path d="M4 21c1.4-3.6 4.2-5.5 8-5.5s6.6 1.9 8 5.5" /></>),
  contact: svg(<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />),
  media: svg(<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>),
  check: svg(<path d="m5 12.5 4.5 4.5L19 7.5" />),
};

type StepState = 'done' | 'current' | 'upcoming';
const STEP_STATE_TEXT: Record<StepState, string> = { done: 'completed', current: 'current step', upcoming: 'upcoming' };

const SECTIONS = [
  { id: 'school', label: 'School', icon: ICONS.school },
  { id: 'location', label: 'Location', icon: ICONS.location },
  { id: 'head', label: 'School head', icon: ICONS.head },
  { id: 'contact', label: 'Contact person', icon: ICONS.contact },
  { id: 'media', label: 'Logo & video', icon: ICONS.media },
] as const;

function legend(id: (typeof SECTIONS)[number]['id']) {
  const section = SECTIONS.find(item => item.id === id)!;
  return <legend><span className="enrollment-legend-icon">{section.icon}</span>{section.label}</legend>;
}

export default function SchoolRegistrationPage() {
  const [token] = useState(readToken);
  const [invitation, setInvitation] = useState<RegistrationReply | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState('');
  const [copied, setCopied] = useState(false);
  const busy = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const showForm = Boolean(invitation && !receipt && !loading);
  const { progress, refresh } = useFormProgress(formRef, showForm);
  const canCopy = typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function';

  useEffect(() => {
    document.title = 'E-Dash — Complete school registration';
    document.querySelector('meta[name="description"]')?.setAttribute('content', 'Complete your school’s E-Dash registration by invitation.');
    const robots = document.createElement('meta');
    robots.name = 'robots'; robots.content = 'noindex, nofollow';
    document.head.append(robots);
    return () => robots.remove();
  }, []);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setLoading(true); setError('');
    schoolRegistrationApi('getSchoolInvitation', { token }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.registrationId) setReceipt(data.registrationId);
        else setInvitation(data);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'We could not check your invitation.');
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [token, retry]);

  useEffect(() => { if (receipt || error) statusRef.current?.focus(); }, [receipt, error]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    const form = event.currentTarget;
    const drive = form.elements.namedItem('driveLink') as HTMLInputElement;
    drive.setCustomValidity('');
    try {
      const url = new URL(drive.value);
      if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com' || url.username || url.password || url.port ||
          !/^\/(?:drive\/(?:u\/\d+\/)?folders|file\/d)\/[A-Za-z0-9_-]+\/?/.test(url.pathname)) {
        drive.setCustomValidity('Enter a Google Drive folder or file sharing link (https://drive.google.com/…).');
      }
    } catch { drive.setCustomValidity('Enter a valid Google Drive sharing link.'); }
    if (!form.reportValidity()) return;
    busy.current = true; setSubmitting(true); setError('');
    const fields = Object.fromEntries(new FormData(form).entries());
    try {
      const data = await schoolRegistrationApi('submitCompleteSchoolRegistration', {
        token, fields, privacyAcknowledged: true, driveSharingConfirmed: true,
      });
      if (!data.registrationId) throw new Error('We could not confirm your submission. Please try again.');
      setReceipt(data.registrationId);
    } catch (failure) {
      setError(failure instanceof Error && failure.name === 'AbortError'
        ? 'We could not confirm your submission in time. Please retry; saved submissions will not be duplicated.'
        : failure instanceof Error ? failure.message : 'Registration could not be saved. Please try again.');
    } finally { busy.current = false; setSubmitting(false); }
  };

  const copyReference = async () => {
    try {
      await navigator.clipboard.writeText(receipt);
      setCopied(true);
    } catch (failure) {
      console.error('Could not copy the registration reference:', failure);
    }
  };

  const steps: Array<{ label: string; state: StepState }> = [
    { label: 'Request sent', state: 'done' },
    { label: 'School profile', state: receipt ? 'done' : 'current' },
    { label: 'Workspace setup', state: receipt ? 'current' : 'upcoming' },
  ];
  const percent = progress && progress.required ? Math.round((progress.filled / progress.required) * 100) : 0;

  return <div className="enrollment-page">
    <header className="enrollment-hero">
      <div className="enrollment-hero-inner">
        <div className="enrollment-topline">
          <a className="enrollment-brand" href={HOME_URL}>
            <img src="/assets/edash/edash.webp" alt="" width="40" height="40" />
            <span>E-Dash</span>
          </a>
          <a className="enrollment-back" href={HOME_URL}>Back to E-Dash</a>
        </div>
        <h1>Register your school</h1>
        <ol className="enrollment-progress" aria-label="Registration progress">
          {steps.map(step => <li key={step.label} className={`is-${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className="enrollment-progress-mark" aria-hidden="true">{step.state === 'done' ? ICONS.check : null}</span>
            <span>{step.label}<span className="visually-hidden"> ({STEP_STATE_TEXT[step.state]})</span></span>
          </li>)}
        </ol>
      </div>
    </header>

    <main className={`enrollment-layout${showForm ? ' has-sections' : ''}`}>
      {showForm && progress && <nav className="enrollment-sections" aria-label="Form sections">
        <ul>
          {SECTIONS.map(section => {
            const status = progress.sections.find(item => item.id === section.id);
            const complete = Boolean(status?.complete);
            return <li key={section.id}>
              <a href={`#section-${section.id}`} className={complete ? 'is-complete' : undefined}>
                <span className="enrollment-section-mark" aria-hidden="true">{complete ? ICONS.check : section.icon}</span>
                <span className="enrollment-section-label">{section.label}</span>
                <span className="enrollment-section-count">{status ? `${status.filled}/${status.required}` : ''}<span className="visually-hidden">{complete ? ', complete' : ' required fields filled'}</span></span>
              </a>
            </li>;
          })}
        </ul>
        <div className="enrollment-meter" role="progressbar" aria-label="Required fields completed"
          aria-valuemin={0} aria-valuemax={progress.required} aria-valuenow={progress.filled}>
          <span style={{ width: `${percent}%` }} />
        </div>
      </nav>}

      <section className="enrollment-card" aria-labelledby="enrollment-title" aria-busy={loading}>
        {loading ? <div role="status" className="enrollment-message enrollment-message--loading">
          <span className="enrollment-spinner" aria-hidden="true" />
          <h2 id="enrollment-title">Checking your invitation…</h2>
        </div>
          : receipt ? <div ref={statusRef} tabIndex={-1} role="status" className="enrollment-message enrollment-receipt">
            <span className="enrollment-success-icon" aria-hidden="true">{ICONS.check}</span>
            <h2 id="enrollment-title">Registration received</h2>
            <p>We’ll set up your workspace and email your contact person when it’s ready. Setup takes several days; access starts after that.</p>
            <div className="enrollment-reference">
              <span>Reference</span>
              <strong>{receipt}</strong>
              {canCopy && <button type="button" className="enrollment-copy" onClick={copyReference}>{copied ? 'Copied' : 'Copy'}</button>}
            </div>
            <a className="enrollment-button" href={HOME_URL}>Back to E-Dash</a>
          </div>
          : !invitation ? <div ref={statusRef} tabIndex={-1} role={error ? 'alert' : undefined} className="enrollment-message">
            <h2 id="enrollment-title">{token ? 'Check your registration link' : 'Have an invitation?'}</h2>
            <p>{error || 'Open the registration link we emailed you. No invitation yet? Request one from the E-Dash homepage.'}</p>
            <div className="enrollment-message-actions">
              {token && <button type="button" className="enrollment-button" onClick={() => setRetry((value) => value + 1)}>Check again</button>}
              <a className={token ? 'enrollment-link' : 'enrollment-button'} href={HOME_URL}>Go to E-Dash</a>
            </div>
            {privacy}
          </div>
          : <form ref={formRef} onSubmit={submit} onInput={refresh} onChange={refresh}>
            <div className="enrollment-form-heading">
              <h2 id="enrollment-title">School profile</h2>
              <p>Invited: <strong>{invitation.schoolName}</strong> · {invitation.schoolId}</p>
              <p className="enrollment-required-note"><span aria-hidden="true">*</span> Required</p>
            </div>
            <fieldset id="section-school" data-progress-section="school" data-progress-label="School" disabled={submitting}>{legend('school')}<div className="enrollment-grid">
              <Field name="name" label="Official school name" required maxLength={120} autoComplete="organization" defaultValue={invitation.schoolName} wide />
              <Field name="officialSchoolId" label="DepEd school ID" required maxLength={30} defaultValue={invitation.schoolId} hint="Your official ID. We assign the workspace ID." />
              <Field name="nickname" label="Short name" required maxLength={64} placeholder="San Roque ES" />
              <div className="enrollment-field"><label htmlFor="schoolType">School type <span aria-hidden="true">*</span></label>
                <select id="schoolType" name="schoolType" required defaultValue="">
                  <option value="" disabled>Choose a school type</option>
                  {SCHOOL_TYPES.map(type => <option key={type} value={type}>{SCHOOL_TYPE_LABELS[type]}</option>)}
                </select>
              </div>
              <Field name="projectName" label="Workspace name" maxLength={120} hint="Shown beside your logo. Optional." />
              <Field name="projectNameMeaning" label="Workspace name meaning" maxLength={160} wide
                placeholder="Electronic Data and Analytics Dashboard"
                hint="Optional. What your workspace name stands for or describes. Shown below it on your sign-in page." />
              <Field name="tagline" label="Tagline" maxLength={240} />
              <Field name="motto" label="Motto" maxLength={240} />
              <RegistrationColorField name="colorGradientTag" label="Brand color" schoolName={invitation.schoolName} defaultValue="#176b5b" />
            </div></fieldset>
            <fieldset id="section-location" data-progress-section="location" data-progress-label="Location" disabled={submitting}>{legend('location')}<div className="enrollment-grid">
              <Field name="region" label="Region" required />
              <Field name="divisionOffice" label="Schools division office" required defaultValue={invitation.division} />
              <Field name="district" label="District" required />
              <Field name="schoolAddr" label="Complete address" required maxLength={300} autoComplete="street-address" wide />
              <Field name="schoolEmail" label="School email" required type="email" maxLength={254} />
              <Field name="contactNumber" label="School phone" required type="tel" maxLength={40} />
              <Field name="fbPage" label="Facebook page" type="url" maxLength={500} placeholder="https://facebook.com/…" hint="Optional." wide />
            </div></fieldset>
            <fieldset id="section-head" data-progress-section="head" data-progress-label="School head" disabled={submitting}>{legend('head')}<div className="enrollment-grid">
              <Field name="headName" label="Full name" required />
              <Field name="headPosition" label="Position" required placeholder="School Principal I" />
              <Field name="headEmail" label="Email" required type="email" maxLength={160} />
              <Field name="headPhoneNumber" label="Phone" required type="tel" maxLength={40} />
            </div></fieldset>
            <fieldset id="section-contact" data-progress-section="contact" data-progress-label="Contact person" disabled={submitting}>{legend('contact')}
              <p className="enrollment-fieldset-note">We’ll email this person when your workspace is ready.</p><div className="enrollment-grid">
              <Field name="contactName" label="Full name" required autoComplete="name" defaultValue={invitation.contactName} />
              <Field name="contactRole" label="Role at school" required placeholder="School ICT Coordinator" />
              <Field name="contactEmail" label="Email" required type="email" maxLength={254} autoComplete="email" defaultValue={invitation.email} />
              <Field name="contactPhone" label="Phone" required type="tel" maxLength={40} autoComplete="tel" defaultValue={invitation.phone} />
            </div></fieldset>
            <fieldset id="section-media" data-progress-section="media" data-progress-label="Logo & video" disabled={submitting}>{legend('media')}
              <Field name="driveLink" label="Google Drive folder link" required type="url" maxLength={1000} placeholder="https://drive.google.com/drive/folders/…"
                hint={'Put your school logo and video in the folder, then share it as “Anyone with the link” (Viewer). Division and district logos are welcome too.'} />
              <p className="enrollment-callout">Tip: open the link in a private window to check it works without signing in.</p>
              <label className="enrollment-check"><input type="checkbox" required name="driveSharingConfirmed" />
                <span>The folder has our logo and video and is shared with “Anyone with the link” as Viewer.</span></label>
            </fieldset>
            <div className="enrollment-trap" aria-hidden="true"><label htmlFor="website">Leave this field empty</label><input id="website" name="website" tabIndex={-1} autoComplete="off" /></div>
            {error && <div ref={statusRef} tabIndex={-1} className="enrollment-error" role="alert">{error}</div>}
            {privacy}
            <div className="enrollment-form-footer">
              {progress && <p><strong>{progress.filled} of {progress.required}</strong> required fields</p>}
              <button className="enrollment-button" type="submit" disabled={submitting}>
                {submitting && <span className="enrollment-spinner" aria-hidden="true" />}
                {submitting ? 'Submitting…' : 'Submit registration'}
              </button>
            </div>
          </form>}
      </section>
    </main>
    <footer className="enrollment-footer">© {new Date().getFullYear()} E-Dash · Courtesy of <a href="https://clentindustries.vercel.app/" target="_blank" rel="noopener noreferrer">ClentIndustries</a></footer>
  </div>;
}
