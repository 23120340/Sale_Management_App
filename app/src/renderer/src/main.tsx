import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import { ConfirmProvider } from './components/ConfirmDialog'
import ErrorBoundary from './components/ErrorBoundary'
import { OwnerProvider } from './components/OwnerPin'
import { ToastProvider } from './components/Toast'
import './styles/index.css'

// Cuộn chuột khi con trỏ đang ở ô số sẽ tự đổi số lượng hoặc giá mà không ai hay: bỏ chọn ô để chỉ cuộn trang.
window.addEventListener('wheel', () => {
  const field = document.activeElement
  if (field instanceof HTMLInputElement && field.type === 'number') field.blur()
}, { passive: true, capture: true })

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <ConfirmProvider>
          <OwnerProvider>
            <HashRouter>
              <App />
            </HashRouter>
          </OwnerProvider>
        </ConfirmProvider>
      </ToastProvider>
    </ErrorBoundary>
  </React.StrictMode>
)
