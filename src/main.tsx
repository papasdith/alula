import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loadSavedUiFontScale } from './core';
import { applyUiFontScaleToDocument } from './components/UiFontScalePicker';
import { App } from './App';
import './index.css';

applyUiFontScaleToDocument(loadSavedUiFontScale());

// 註冊 PWA Service Worker（讓 iPad「加入主畫面」進入真全螢幕無網址列模式，弱 Wi-Fi 下更穩定）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 靜默忽略不支援環境
    });
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
