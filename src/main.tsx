import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';
import './app/theme.ts';
import { App } from './App.tsx';
import { runMigrations } from './storage/migrations.ts';

// Local data is migrated before the first render (a verified backup is kept first); a failure keeps the previous
// state and is explained on the Storage page. Nothing is uploaded at startup.
void runMigrations().catch(() => undefined).finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
