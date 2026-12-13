import React from 'react';
import ReactDOM from 'react-dom/client';
import { ViewerApp } from './ViewerApp';
import './viewer.css';

// The shared-link viewer is its own small page: it never opens the workspace's
// local library or session, so viewing a link can't change anything on this device.
const token = decodeURIComponent(window.location.pathname.replace(/^\/view\/?/, '').split('/')[0] || '');

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ViewerApp token={token} />
  </React.StrictMode>
);
