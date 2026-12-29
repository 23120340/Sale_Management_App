import { useEffect, useState } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import NetworkSetup from './pages/NetworkSetup'
import Dashboard from './pages/Dashboard'
import Products from './pages/Products'
import Suppliers from './pages/Suppliers'
import Customers from './pages/Customers'
import StockIn from './pages/StockIn'
import Sales from './pages/Sales'
import Exports from './pages/Exports'
import Reports from './pages/Reports'
import Settings from './pages/Settings'
import ActivityLog from './pages/ActivityLog'
import DataAudit from './pages/DataAudit'
import StockChecks from './pages/StockChecks'

export default function App(): JSX.Element {
  const [configured, setConfigured] = useState<boolean | null>(null)

  useEffect(() => {
    const refresh = (): void => {
      window.api.network.getConfig().then((cfg) => setConfigured(!!cfg.mode && (cfg.mode === 'standalone' || cfg.paired) && (cfg.mode !== 'client' || !!cfg.serverHost?.trim()))).catch(() => setConfigured(false))
    }
    refresh()
    const unsubscribe = window.api.network.onChanged(refresh)
    return unsubscribe
  }, [])

  if (configured === null) return <div className="min-h-screen bg-ink-900" />
  if (!configured) return <NetworkSetup />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/sales" element={<Sales />} />
        <Route path="/exports" element={<Exports />} />
        <Route path="/products" element={<Products />} />
        <Route path="/stock-in" element={<StockIn />} />
        <Route path="/stock-checks" element={<StockChecks />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/suppliers" element={<Suppliers />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/data-audit" element={<DataAudit />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
        <Route path="/activity" element={<ActivityLog />} />
      </Route>
    </Routes>
  )
}
