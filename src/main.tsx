import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { usesFirebaseEmulators } from './lib/firebase';

// Register service worker for Firebase Messaging
if ('serviceWorker' in navigator && !usesFirebaseEmulators) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/firebase-messaging-sw.js')
      .then(registration => {
        console.info('Firebase Messaging SW registered with scope:', registration.scope);
      })
      .catch(err => {
        console.error('Firebase Messaging SW registration failed:', err);
      });
  });
}

export function mountApp(entry: React.ComponentProps<typeof App>) {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App {...entry} />
    </StrictMode>,
  );
}
