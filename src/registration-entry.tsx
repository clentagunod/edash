import React from 'react';
import ReactDOM from 'react-dom/client';
import SchoolRegistrationPage from './pages/SchoolRegistrationPage';
import { showEdashFavicon } from './lib/edash-favicon';
import { installAssetImageFallback } from './lib/asset-images';

installAssetImageFallback();
showEdashFavicon();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><SchoolRegistrationPage /></React.StrictMode>,
);
