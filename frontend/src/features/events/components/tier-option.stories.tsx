import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';

import { TierOption } from './tier-option';

const meta = {
  title: 'Events/TierOption',
  component: TierOption,
  args: {
    tier: { tier: 'GA', priceCents: 10_00, capacity: 1000, available: 812 },
    quantity: 0,
    maxPerOrder: 10,
    onQuantityChange: () => undefined,
  },
  render: function Render(args) {
    const [quantity, setQuantity] = useState(args.quantity);
    return (
      <ul className="max-w-xl">
        <TierOption {...args} quantity={quantity} onQuantityChange={setQuantity} />
      </ul>
    );
  },
} satisfies Meta<typeof TierOption>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Available: Story = {};

export const LowStock: Story = {
  args: { tier: { tier: 'VIP', priceCents: 100_00, capacity: 50, available: 3 }, quantity: 1 },
};

export const SoldOut: Story = {
  args: { tier: { tier: 'FRONT_ROW', priceCents: 50_00, capacity: 150, available: 0 } },
};
