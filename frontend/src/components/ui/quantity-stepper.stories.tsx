import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';

import { QuantityStepper } from './quantity-stepper';

const meta = {
  title: 'UI/QuantityStepper',
  component: QuantityStepper,
  args: { value: 0, max: 3, label: 'VIP', onChange: () => undefined },
  render: function Render(args) {
    const [value, setValue] = useState(args.value);
    return <QuantityStepper {...args} value={value} onChange={setValue} />;
  },
} satisfies Meta<typeof QuantityStepper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const increase = canvas.getByRole('button', { name: 'Increase VIP quantity' });
    const decrease = canvas.getByRole('button', { name: 'Decrease VIP quantity' });

    await expect(decrease).toBeDisabled();
    await userEvent.click(increase);
    await userEvent.click(increase);
    await userEvent.click(increase);
    await expect(canvas.getByRole('status')).toHaveTextContent('3');
    // Capped at max (3 left in stock).
    await expect(increase).toBeDisabled();
  },
};

export const Disabled: Story = { args: { value: 2, disabled: true } };
