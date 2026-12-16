import type { Meta, StoryObj } from '@storybook/react-vite';

import { sampleEvent, secondEvent } from '@/mocks/fixtures';

import { EventCard } from './event-card';

const meta = {
  title: 'Events/EventCard',
  component: EventCard,
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof EventCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnSale: Story = { args: { event: sampleEvent } };

export const SoldOut: Story = { args: { event: secondEvent } };
