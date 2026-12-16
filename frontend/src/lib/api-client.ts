import axios, { AxiosError } from 'axios';

import { env } from '@/config/env';

import { getUserId } from './user';

export const apiClient = axios.create({
  baseURL: env.VITE_API_BASE_URL,
  timeout: 10_000,
  headers: { 'Content-Type': 'application/json' },
});

// Users are mocked (no auth in scope): every request carries this browser's user id.
apiClient.interceptors.request.use((config) => {
  config.headers.set('x-user-id', getUserId());
  return config;
});

/** Shape every API error is normalised to, so UI code never digs into AxiosError. */
export class ApiError extends Error {
  /** HTTP status, or null when the request never got a response (offline, timeout). */
  readonly status: number | null;
  /** Machine-readable code from the API, e.g. INSUFFICIENT_INVENTORY. */
  readonly code: string | null;
  readonly details: Record<string, unknown> | undefined;

  constructor(
    message: string,
    status: number | null,
    code: string | null,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** No response at all: the request may or may not have reached the server. */
  get isNetworkError() {
    return this.status === null;
  }
}

interface ErrorBody {
  message?: string;
  code?: string;
  details?: Record<string, unknown>;
}

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (error instanceof AxiosError) {
      const body = error.response?.data as ErrorBody | undefined;
      return Promise.reject(
        new ApiError(
          body?.message ?? error.message,
          error.response?.status ?? null,
          body?.code ?? error.code ?? null,
          body?.details,
        ),
      );
    }
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  },
);
