import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import './index.css';
import { App } from './app/App';
// After App, so the look's rules come after every component's own styles.
import './styles/elevenlabs.css';
import { syncStatusBar } from './features/appearance/palette';
import { backUpReading } from './services/readingBackup';
import { forgetOldBookSettings } from './features/reader/hooks/useReaderEnvironment';

syncStatusBar();
forgetOldBookSettings();
// Leaving the app is the last sure moment before Android may close it.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') void backUpReading();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
