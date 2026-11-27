import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

// Fuentes locales (offline): Plus Jakarta Sans empaquetada con Vite,
// sin depender de Google Fonts ni de ninguna CDN externa.
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';

createRoot(document.getElementById('root')).render(<App />);