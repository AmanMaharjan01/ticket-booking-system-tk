import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { env } from '@/config/env';
import { sampleEvent, secondEvent } from '@/mocks/fixtures';
import { server } from '@/mocks/server';
import { renderApp } from '@/test/render';

describe('Events page', () => {
  it('lists events with per-tier availability', async () => {
    renderApp('/');

    expect(await screen.findByRole('heading', { name: sampleEvent.name })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: secondEvent.name })).toBeInTheDocument();
    expect(screen.getByText('3 left')).toBeInTheDocument();
    expect(screen.getByText('812 left')).toBeInTheDocument();
  });

  it('navigates to an event', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/');

    await user.click(
      await screen.findByRole('link', { name: `Get tickets for ${sampleEvent.name}` }),
    );

    await waitFor(() => expect(router.state.location.pathname).toBe(`/events/${sampleEvent.id}`));
  });

  it('offers a retry when loading fails', async () => {
    server.use(
      http.get(`${env.VITE_API_BASE_URL}/events`, () =>
        HttpResponse.json({ code: 'INTERNAL', message: 'boom' }, { status: 500 }),
      ),
    );
    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load events');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
