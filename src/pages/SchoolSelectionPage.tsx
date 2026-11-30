import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../styles/pages/login.css';
import '../styles/pages/school-selection.css';
import html from './markup/school-selection.htm?raw';
import { forceLoginPageLightTheme } from '../lib/auth';
import { loadVideoWhenVisible } from '../lib/lazy-video';
import TestModeStamp from '../components/TestModeStamp';
import SchoolDirectory from '../components/SchoolDirectory';
import { schoolRegistrationApi } from '../lib/school-registration-api';
import { useSchoolSelection } from '../hooks/useSchoolSelection';
import { revealOnScroll } from '../lib/reveal-on-scroll';
import { showEdashFavicon } from '../lib/edash-favicon';

function safeMediaUrl(value: string): string | null {
  try {
    const url = new URL(value, window.location.origin);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === window.location.origin)) {
      return url.href;
    }
  } catch {
    return null;
  }
  return null;
}

/** Public homepage: the E-Dash school directory, product information, and school registration requests. */
export default function SchoolSelectionPage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const openRegistration = useRef<() => void>(() => {});
  const [directoryTarget, setDirectoryTarget] = useState<HTMLElement | null>(null);
  const selection = useSchoolSelection();

  useLayoutEffect(() => { setDirectoryTarget(containerRef.current?.querySelector<HTMLElement>('#schoolDirectoryRoot') || null); }, []);

  useEffect(() => {
    forceLoginPageLightTheme();
    document.documentElement.classList.add('school-selection-document');
    const container = containerRef.current;
    const registrationDialog = container?.querySelector<HTMLDialogElement>('#schoolRegistrationDialog');
    const registrationForm = container?.querySelector<HTMLFormElement>('#schoolRegistrationForm');
    const registrationStatus = container?.querySelector<HTMLElement>('#schoolRegistrationStatus');
    const registrationSubmit = container?.querySelector<HTMLButtonElement>('#schoolRegistrationSubmit');
    const registrationSubmitLabel = registrationSubmit?.querySelector<HTMLElement>('[data-label]');
    const registrationSuccess = container?.querySelector<HTMLElement>('#schoolRegistrationSuccess');
    const registrationSuccessTitle = container?.querySelector<HTMLElement>('#schoolRegistrationSuccessTitle');
    const registrationSuccessText = container?.querySelector<HTMLElement>('#schoolRegistrationSuccessText');
    const registrationOpeners = [...(container?.querySelectorAll<HTMLButtonElement>('[data-open-registration]') || [])];
    const registrationClosers = [...(container?.querySelectorAll<HTMLButtonElement>('#schoolRegistrationClose, #schoolRegistrationCancel, [data-close-registration]') || [])];
    const topbar = container?.querySelector<HTMLElement>('.school-home-topbar');
    const media = container?.querySelector<HTMLElement>('#loginSchoolMedia');
    let cleanupVideo = () => {};
    let scrollFrame = 0;
    const mobileViewport = window.matchMedia('(max-width: 860px)');
    const cleanupReveal = container ? revealOnScroll(container) : () => {};

    const onScroll = () => {
      if (scrollFrame) return;
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        if (topbar) topbar.dataset.scrolled = String(window.scrollY > 8);
      });
    };
    const setSubmitting = (submitting: boolean) => {
      if (!registrationSubmit) return;
      registrationSubmit.disabled = submitting;
      registrationSubmit.classList.toggle('is-loading', submitting);
      registrationSubmit.setAttribute('aria-busy', String(submitting));
      if (registrationSubmitLabel) registrationSubmitLabel.textContent = submitting ? 'Sending…' : 'Send request';
    };

    const renderMedia = () => {
      if (!media) return;
      cleanupVideo();
      cleanupVideo = () => {};
      if (mobileViewport.matches) {
        media.replaceChildren();
        return;
      }
      const showMissingVideo = () => {
        const placeholder = document.createElement('div');
        placeholder.className = 'school-video-placeholder school-video-placeholder--missing';
        placeholder.setAttribute('role', 'img');
        placeholder.setAttribute('aria-label', 'Missing video please provide');
        placeholder.textContent = 'Missing video please provide';
        media.replaceChildren(placeholder);
      };
      const videoUrl = safeMediaUrl('/assets/edash/video.mp4');
      if (!videoUrl) {
        showMissingVideo();
        return;
      }
      const video = document.createElement('video');
      video.className = 'school-preview-video';
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('aria-label', 'E-Dash introduction video');
      video.addEventListener('error', showMissingVideo, { once: true });
      media.replaceChildren(video);
      cleanupVideo = loadVideoWhenVisible(video, media, videoUrl);
    };
    const closeRegistrationDialog = () => {
      registrationDialog?.close();
    };
    const onRegistrationDialogClick = (event: MouseEvent) => {
      if (event.target === registrationDialog) closeRegistrationDialog();
    };
    const onRegistrationOpen = () => {
      if (registrationStatus) {
        registrationStatus.hidden = true;
        registrationStatus.textContent = '';
      }
      if (registrationForm) registrationForm.hidden = false;
      if (registrationSuccess) registrationSuccess.hidden = true;
      setSubmitting(false);
      registrationDialog?.showModal();
      registrationForm?.querySelector<HTMLInputElement>('input:not([type="hidden"])')?.focus();
    };
    const onRegistrationSubmit = async (event: SubmitEvent) => {
      event.preventDefault();
      if (!registrationForm?.reportValidity()) return;
      setSubmitting(true);
      if (registrationStatus) {
        registrationStatus.hidden = true;
        registrationStatus.textContent = '';
      }
      const payload = Object.fromEntries(new FormData(registrationForm).entries());
      const email = String(payload.email || '').trim();
      try {
        const result = await schoolRegistrationApi('submitSchoolRegistration', { ...payload, privacyAcknowledged: true });
        registrationForm.reset();
        // textContent only: the email is visitor input.
        if (registrationSuccessTitle) registrationSuccessTitle.textContent = result.duplicate ? 'Already received' : 'Request sent';
        if (registrationSuccessText) {
          registrationSuccessText.textContent = result.duplicate
            ? 'We already have a request for this school and email. Watch for our email, or reply to your invitation.'
            : `We’ll email ${email} after review, with a link to finish your school profile.`;
        }
        registrationForm.hidden = true;
        if (registrationSuccess) registrationSuccess.hidden = false;
        registrationSuccessTitle?.focus();
      } catch (error) {
        console.error('School registration request failed:', error);
        if (registrationStatus) {
          registrationStatus.textContent = error instanceof Error && error.name === 'AbortError'
            ? 'The request timed out. Check your connection and try again.'
            : error instanceof Error ? error.message : 'We could not send your request. Please try again later.';
          registrationStatus.hidden = false;
        }
      } finally {
        setSubmitting(false);
      }
    };

    document.title = 'E-Dash — Find your school';
    // Coming back from a school's sign-in page would otherwise keep that school's logo in the tab.
    showEdashFavicon();
    openRegistration.current = onRegistrationOpen;
    renderMedia();
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    mobileViewport.addEventListener('change', renderMedia);
    registrationOpeners.forEach(button => button.addEventListener('click', onRegistrationOpen));
    registrationClosers.forEach(button => button.addEventListener('click', closeRegistrationDialog));
    registrationForm?.addEventListener('submit', onRegistrationSubmit);
    registrationDialog?.addEventListener('click', onRegistrationDialogClick);

    return () => {
      cleanupVideo();
      cleanupReveal();
      cancelAnimationFrame(scrollFrame);
      openRegistration.current = () => {};
      document.documentElement.classList.remove('school-selection-document');
      window.removeEventListener('scroll', onScroll);
      mobileViewport.removeEventListener('change', renderMedia);
      registrationOpeners.forEach(button => button.removeEventListener('click', onRegistrationOpen));
      registrationClosers.forEach(button => button.removeEventListener('click', closeRegistrationDialog));
      registrationForm?.removeEventListener('submit', onRegistrationSubmit);
      registrationDialog?.removeEventListener('click', onRegistrationDialogClick);
    };
  }, []);

  return (
    <>
      <div ref={containerRef} dangerouslySetInnerHTML={{ __html: html }} />
      {directoryTarget && createPortal(<SchoolDirectory
        schools={selection.schools}
        status={selection.status}
        lastUsedId={selection.lastUsedId}
        openingId={selection.openingId}
        alert={selection.alert}
        onRetry={selection.retry}
        onSelect={school => { void selection.select(school); }}
        onRegister={() => openRegistration.current()}
      />, directoryTarget)}
      <TestModeStamp />
    </>
  );
}
