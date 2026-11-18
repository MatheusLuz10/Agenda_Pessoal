import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ligarCorrecaoAutomatica } from './lib/correcaoAutomatica'

// Ponto de entrada da aplicação: monta o componente <App /> dentro da
// <div id="root"> definida em index.html. StrictMode ativa verificações
// extras do React em desenvolvimento (não afeta o build de produção).
// App que abre sem internet: o service worker (gerado no build, ver
// pwa/sw.template.js) guarda os arquivos do app no aparelho.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  })
}

// correção automática da escrita em todos os campos de texto
ligarCorrecaoAutomatica()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
