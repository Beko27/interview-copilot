import { createRoot } from 'react-dom/client'
import '../tokens.css'
import './overlay.css'
import { startCapture, stopCapture } from '../audio'
import { Overlay } from './Overlay'

window.__startCapture = () => startCapture()
window.__stopCapture = stopCapture

createRoot(document.getElementById('root')!).render(<Overlay />)
