import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import SubmitPage from './SubmitPage';
import '../index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SubmitPage />
  </StrictMode>,
);
