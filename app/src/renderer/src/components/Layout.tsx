import { Outlet } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'

export default function Layout(): JSX.Element {
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <main className="flex flex-1 flex-col overflow-hidden py-4 pr-4">
        <Topbar />
        <div className="flex-1 overflow-y-auto pr-1">
          <div className="animate-fade-in pb-6">
            <Outlet />
          </div>
        </div>
      </main>
    </div>
  )
}
