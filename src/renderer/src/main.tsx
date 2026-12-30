import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles/app.css'
import AppRoot from './components/AppRoot'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppRoot />
  </React.StrictMode>
)
