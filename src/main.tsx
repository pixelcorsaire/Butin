import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { seedDefaults } from './db';
import { generateRecurring } from './data';
import { setAfterSync, startAutoSync } from './sync';
import './styles.css';

async function boot() {
  // Demande au navigateur de ne pas effacer les données locales en cas de manque de place.
  void navigator.storage?.persist?.();
  await seedDefaults();
  await generateRecurring();
  setAfterSync(generateRecurring);
  startAutoSync();
}

void boot();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
