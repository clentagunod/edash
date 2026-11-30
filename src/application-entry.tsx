import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './styles/global.css';
// Install the Firestore-backed LPSApi overrides (getMyProfile, getUsers, ...)
// before the app renders. Every module — including sheets-api and auth — is
// fully loaded by this point, so the patch is applied exactly once, reliably.
// This also guarantees the login page uses the Firestore profile lookup even
// though no page module imports firestore-api directly.
import { initFirestoreApi } from './lib/firestore-api';
import { APP_CONFIG, appDocumentTitle, updateSchoolFavicon } from './lib/app-config';
import { installTooltips } from './lib/tooltips';
import { isSchoolNeutralPath, showEdashFavicon } from './lib/edash-favicon';
import { installAssetImageFallback } from './lib/asset-images';

initFirestoreApi();
// One shared hover/focus tooltip for every page (data-tip, icon-only buttons, titles).
installTooltips();
// Local images prefer .webp and fall back to the original .png/.jpg when a WebP file is missing.
installAssetImageFallback();
document.title = appDocumentTitle(APP_CONFIG.branding.schoolName);
// E-Dash pages (homepage, privacy policy) use the E-Dash icon, not the last school's logo.
if (isSchoolNeutralPath()) showEdashFavicon();
else updateSchoolFavicon();
document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute(
  'content',
  APP_CONFIG.branding.description,
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
