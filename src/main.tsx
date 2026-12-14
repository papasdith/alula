import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadSavedUiFontScale } from './core';
import { applyUiFontScaleToDocument } from './components/UiFontScalePicker';
import { App } from './App';
import './index.css';

applyUiFontScaleToDocument(loadSavedUiFontScale());

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
