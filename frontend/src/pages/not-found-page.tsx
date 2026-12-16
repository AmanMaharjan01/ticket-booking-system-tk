import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <section className="space-y-4 py-24 text-center">
      <h1 className="text-2xl font-bold">Page not found</h1>
      <Link to="/" className="font-medium text-indigo-600 hover:underline">
        Back to concerts
      </Link>
    </section>
  );
}
