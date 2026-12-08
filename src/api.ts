import type { Envelope, Game, Outcome } from './model';

export class ApiError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api/' + path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) {
    throw new ApiError(data?.code ?? 'NETWORK', data?.message ?? 'Сервер недоступен. Попробуйте ещё раз.');
  }
  return data as T;
}

export function send(envelope: Envelope) {
  return read<{ game: Game; outcome: Outcome }>('commands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(envelope),
  });
}

export function describeError(error: unknown) {
  return error instanceof ApiError ? error.message : 'Связь с сервером потеряна. Попробуйте ещё раз.';
}
