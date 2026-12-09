import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import UpdatePage from './UpdatePage';
import '../index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UpdatePage />
  </StrictMode>,
);
