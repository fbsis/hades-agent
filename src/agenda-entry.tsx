import React, { Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import AgendaView from './components/AgendaView';
import './styles/agenda.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={<main className="agenda-view"><div className="agenda-loading">Carregando agenda…</div></main>}>
      <AgendaView />
    </Suspense>
  </React.StrictMode>,
);
