import { z } from 'zod';

/**
 * Validate env vars once at startup so a misconfigured build fails loudly
 * instead of sending requests to `undefined/api/...`.
 */
const envSchema = z.object({
  VITE_API_BASE_URL: z.string().url().default('http://localhost:4000/api'),
  VITE_ENABLE_MOCKS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export const env = envSchema.parse(import.meta.env);
