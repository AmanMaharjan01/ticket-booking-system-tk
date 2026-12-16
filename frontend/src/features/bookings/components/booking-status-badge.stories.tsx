import type { Meta, StoryObj } from '@storybook/react-vite';

import { BookingStatusBadge } from './booking-status-badge';

const meta = {
  title: 'Bookings/BookingStatusBadge',
  component: BookingStatusBadge,
  args: { status: 'CONFIRMED' },
} satisfies Meta<typeof BookingStatusBadge>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllStatuses: Story = {
  render: () => (
    <div className="flex gap-2">
      <BookingStatusBadge status="CONFIRMED" />
      <BookingStatusBadge status="PENDING" />
      <BookingStatusBadge status="FAILED" />
      <BookingStatusBadge status="EXPIRED" />
    </div>
  ),
};
