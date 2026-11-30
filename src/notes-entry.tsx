import React from 'react';
import { createRoot } from 'react-dom/client';
import NotesView from './components/NotesView';
import './styles/notes.css';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <NotesView />
  </React.StrictMode>,
);
