import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';

import { OrderSummary } from './order-summary';

const meta = {
  title: 'Bookings/OrderSummary',
  component: OrderSummary,
  decorators: [
    (Story) => (
      <div className="max-w-sm rounded-xl border border-slate-200 bg-white p-5">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof OrderSummary>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithTickets: Story = {
  args: {
    lines: [
      { tier: 'VIP', quantity: 1, unitPriceCents: 100_00 },
      { tier: 'FRONT_ROW', quantity: 2, unitPriceCents: 50_00 },
      { tier: 'GA', quantity: 4, unitPriceCents: 10_00 },
    ],
    totalCents: 240_00,
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('order-total')).toHaveTextContent('$240.00');
  },
};

export const Empty: Story = { args: { lines: [], totalCents: 0 } };
