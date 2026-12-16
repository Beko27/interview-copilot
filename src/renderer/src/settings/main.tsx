import { createRoot } from 'react-dom/client'
import '../tokens.css'
import './settings.css'
import { SettingsApp } from './SettingsApp'

createRoot(document.getElementById('root')!).render(<SettingsApp />)
