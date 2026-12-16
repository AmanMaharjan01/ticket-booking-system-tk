import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';

import { env } from '@/config/env';
import { sampleEvent } from '@/mocks/fixtures';
import { server } from '@/mocks/server';
import { renderApp } from '@/test/render';

const bookingsUrl = `${env.VITE_API_BASE_URL}/bookings`;

async function openEvent() {
  const user = userEvent.setup();
  const app = renderApp(`/events/${sampleEvent.id}`);
  await screen.findByRole('heading', { name: sampleEvent.name });
  return { user, ...app };
}

const increase = (label: string) =>
  screen.getByRole('button', { name: `Increase ${label} quantity` });

describe('Event page', () => {
  it('shows each tier with price and availability', async () => {
    await openEvent();

    expect(screen.getByText('Only 3 left')).toBeInTheDocument(); // VIP
    expect(screen.getByText('Sold out')).toBeInTheDocument(); // Front Row
    expect(screen.getByText('812 of 1,000 available')).toBeInTheDocument(); // GA
    expect(increase('Front Row')).toBeDisabled();
  });

  it('caps quantity at what is in stock and keeps a running total', async () => {
    const { user } = await openEvent();

    for (let i = 0; i < 5; i++) await user.click(increase('VIP'));
    await user.click(increase('General Admission'));

    expect(increase('VIP')).toBeDisabled(); // only 3 VIP left
    expect(screen.getByTestId('order-total')).toHaveTextContent('$310.00'); // 3×$100 + $10
    expect(screen.getByRole('button', { name: /Book 4 tickets · \$310\.00/ })).toBeEnabled();
  });

  it('books tickets and shows the confirmation', async () => {
    const { user, router } = await openEvent();

    await user.click(increase('VIP'));
    await user.click(increase('General Admission'));
    await user.click(increase('General Admission'));
    await user.click(screen.getByRole('button', { name: /Book 3 tickets/ }));

    expect(await screen.findByRole('heading', { name: 'You’re going!' })).toBeInTheDocument();
    expect(router.state.location.pathname).toMatch(/^\/bookings\//);
    const tickets = within(screen.getByRole('region', { name: 'Your tickets' }));
    expect(tickets.getAllByRole('listitem')).toHaveLength(3);
    expect(tickets.getByText('VIP-048')).toBeInTheDocument(); // 47 of 50 sold before
  });

  it('explains a declined payment and lets the buyer try again', async () => {
    const { user } = await openEvent();

    await user.click(increase('VIP'));
    await user.click(screen.getByRole('radio', { name: /0002/ }));
    await user.click(screen.getByRole('button', { name: /Book 1 ticket/ }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Payment declined');
    expect(alert).toHaveTextContent('Your card was not charged');

    // Switching card clears the error and starts a fresh attempt.
    await user.click(screen.getByRole('radio', { name: /4242/ }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Book 1 ticket/ }));
    expect(await screen.findByRole('heading', { name: 'You’re going!' })).toBeInTheDocument();
  });

  it('tells the buyer when tickets sell out mid-checkout', async () => {
    server.use(
      http.post(bookingsUrl, () =>
        HttpResponse.json(
          {
            code: 'INSUFFICIENT_INVENTORY',
            message: 'Not enough VIP tickets left',
            details: { tier: 'VIP', requested: 2, available: 1 },
          },
          { status: 409 },
        ),
      ),
    );
    const { user } = await openEvent();

    await user.click(increase('VIP'));
    await user.click(increase('VIP'));
    await user.click(screen.getByRole('button', { name: /Book 2 tickets/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Only 1 VIP ticket left');
  });

  it('reuses the idempotency key when retrying after a network failure', async () => {
    const keys: (string | null)[] = [];
    let fail = true;
    server.use(
      http.post(bookingsUrl, ({ request }) => {
        keys.push(request.headers.get('idempotency-key'));
        if (fail) {
          fail = false;
          return HttpResponse.error(); // connection dropped: outcome unknown
        }
        return undefined; // fall through to the default (successful) handler
      }),
    );
    const { user } = await openEvent();

    await user.click(increase('General Admission'));
    await user.click(screen.getByRole('button', { name: /Book 1 ticket/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Retrying is safe');

    await user.click(screen.getByRole('button', { name: 'Retry booking' }));
    expect(await screen.findByRole('heading', { name: 'You’re going!' })).toBeInTheDocument();

    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('shows a not-found message for an unknown event', async () => {
    renderApp('/events/00000000-0000-4000-8000-000000000000');
    expect(await screen.findByRole('alert')).toHaveTextContent('Event not found');
  });
});
