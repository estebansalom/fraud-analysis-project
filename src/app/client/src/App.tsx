import { createBrowserRouter, RouterProvider, Link, NavLink, Outlet, useLocation } from 'react-router';
import { ErrorBoundary } from './ErrorBoundary';
import { useState } from 'react';
import {
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  useIsMobile,
} from '@databricks/appkit-ui/react';
import { FileQuestionMark, Menu, ShieldAlert, Activity, Search, ClipboardCheck, Network, History } from 'lucide-react';
import OverviewPage from './pages/OverviewPage';
import LivePage from './pages/LivePage';
import ExplorePage from './pages/ExplorePage';
import ReviewPage from './pages/ReviewPage';
import MulePage from './pages/MulePage';
import HistoryPage from './pages/HistoryPage';
import { LiveStreamProvider } from './lib/live-stream';
import { DatasetProvider } from './lib/dataset';

const NAV = [
  { to: '/', label: 'Overview', icon: ShieldAlert, end: true },
  { to: '/live', label: 'Real-time scoring', icon: Activity, end: false },
  { to: '/explore', label: 'Explore', icon: Search, end: false },
  { to: '/review', label: 'Manual review', icon: ClipboardCheck, end: false },
  { to: '/history', label: 'History', icon: History, end: false },
  { to: '/mule-risk', label: 'Mule risk', icon: Network, end: false },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
    isActive
      ? 'bg-primary text-primary-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
  }`;

const mobileNavLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors ${
    isActive
      ? 'bg-primary text-primary-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground'
  }`;

type NavLinkClassFn = (props: { isActive: boolean }) => string;

function NavLinks({
  className,
  linkClass,
  onClick,
}: {
  className?: string;
  linkClass: NavLinkClassFn;
  onClick?: () => void;
}) {
  return (
    <nav className={className}>
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={linkClass} onClick={onClick}>
          <Icon className="h-4 w-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function Layout() {
  const isMobile = useIsMobile();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const location = useLocation();

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="sticky top-0 z-30 border-b bg-card/90 backdrop-blur supports-[backdrop-filter]:bg-card/75 shadow-sm px-4 md:px-6 py-3 flex items-center gap-4">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldAlert className="h-5 w-5" />
          </span>
          <h1 className="text-base font-semibold text-foreground">Fraud Analyst Console</h1>
        </div>
        <NavLinks className="hidden md:flex gap-1" linkClass={navLinkClass} />
        <div className="ml-auto md:hidden">
          <Sheet open={mobileNavOpen && isMobile} onOpenChange={setMobileNavOpen}>
            <Button variant="ghost" size="icon" onClick={() => setMobileNavOpen(true)}>
              <Menu className="h-5 w-5" />
              <span className="sr-only">Open navigation</span>
            </Button>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>Navigation</SheetTitle>
              </SheetHeader>
              <NavLinks
                className="mt-4 flex flex-col gap-1"
                linkClass={mobileNavLinkClass}
                onClick={() => setMobileNavOpen(false)}
              />
            </SheetContent>
          </Sheet>
        </div>
      </header>

      <main className="flex-1 p-4 md:p-6 max-w-[1400px] w-full mx-auto">
        {/* Per-route boundary: a crash on one page stays contained and clears
            automatically when the user navigates, so the nav and other pages
            keep working instead of white-screening the whole console. */}
        <ErrorBoundary resetKey={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
}

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <OverviewPage /> },
      { path: '/live', element: <LivePage /> },
      { path: '/explore', element: <ExplorePage /> },
      { path: '/review', element: <ReviewPage /> },
      { path: '/history', element: <HistoryPage /> },
      { path: '/mule-risk', element: <MulePage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);

export default function App() {
  return (
    <DatasetProvider>
      <LiveStreamProvider>
        <RouterProvider router={router} />
      </LiveStreamProvider>
    </DatasetProvider>
  );
}

function NotFoundPage() {
  const { pathname } = useLocation();
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileQuestionMark />
        </EmptyMedia>
        <EmptyTitle>Page not found</EmptyTitle>
        <EmptyDescription>
          There is no page at <code className="break-all">{pathname}</code>
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild>
          <Link to="/">Back to overview</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
