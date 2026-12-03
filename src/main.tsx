import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  const isEditableTarget = (el: EventTarget | null): boolean => {
    if (!(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
  };

  window.addEventListener('contextmenu', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('dragstart', (e) => {
    if (e.target instanceof HTMLImageElement || e.target instanceof HTMLAnchorElement) {
      e.preventDefault();
    }
  });

  window.addEventListener('copy', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('cut', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('selectstart', (e) => {
    if (!isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  window.addEventListener('keydown', (e) => {
    const key = e.key.toUpperCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    if (
      e.key === 'F12' ||
      (ctrlOrMeta && e.shiftKey && (key === 'I' || key === 'J' || key === 'C' || key === 'K')) ||
      (ctrlOrMeta && (key === 'U' || key === 'S' || key === 'P')) ||
      (ctrlOrMeta && key === 'A' && !isEditableTarget(e.target))
    ) {
      e.preventDefault();
    }
  });
}

createRoot(document.getElementById('root')!).render(<App />);
