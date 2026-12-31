import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import './styles/own-themes.css';
import { App } from './App';
import { startUiScale } from './lib/uiScale';

// The app was called Pergel until 2026-12-30. Keep the layout choices saved under that name.
for (const oldKey of Object.keys(window.localStorage)) {
  if (!oldKey.startsWith('pergel.')) continue;
  const key = oldKey.replace('pergel.', 'kumpanya.');
  const value = window.localStorage.getItem(oldKey);
  if (value !== null && window.localStorage.getItem(key) === null) {
    window.localStorage.setItem(key, value);
  }
  window.localStorage.removeItem(oldKey);
}

startUiScale();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found.');
}

createRoot(rootEl).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
