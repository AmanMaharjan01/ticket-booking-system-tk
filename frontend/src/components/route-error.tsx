import { isRouteErrorResponse, useRouteError } from 'react-router';

import { Button } from './ui/button';

/**
 * Route-level error boundary. Also catches failed lazy-chunk loads
 * (e.g. a user on an old tab after a deploy), where a reload fetches the new chunks.
 */
export function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Something went wrong.';

  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 py-24 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="text-slate-600">{message}</p>
      <Button onClick={() => window.location.reload()}>Reload page</Button>
    </div>
  );
}
