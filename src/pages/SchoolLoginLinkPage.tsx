import { Link, useParams } from 'react-router-dom';
import RouteLoadingFallback from '../components/RouteLoadingFallback';
import { useSchoolLoginLink } from '../hooks/useSchoolLoginLink';

/** `/login/:schoolId`: a school's direct sign-in link, shared by its administrators. */
export default function SchoolLoginLinkPage() {
  const { schoolId = '' } = useParams();
  const { status, retry } = useSchoolLoginLink(schoolId);
  if (status === 'opening') return <RouteLoadingFallback pageLoading={false} />;

  const invalid = status === 'invalid';
  return (
    <main className="school-access-error" role="alert" aria-live="assertive">
      <div className="school-access-error-content">
        <strong>{invalid ? 'This sign-in link isn’t valid' : 'This school’s sign-in couldn’t be opened'}</strong>
        <span>{invalid
          ? 'The school may have changed its link. Ask your school office for the current one, or choose your school.'
          : 'Check your connection and try again. If the problem continues, contact your school office.'}</span>
        {!invalid && <button className="school-access-retry" type="button" onClick={retry}>
          <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M16.2 8A6.5 6.5 0 1 0 16.5 10M16.2 4.5V8h-3.5" />
          </svg>
          Try again
        </button>}
        <Link to="/select-school">Choose your school</Link>
      </div>
    </main>
  );
}
