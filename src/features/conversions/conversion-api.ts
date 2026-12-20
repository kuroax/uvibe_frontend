const apiPrefix = '/api/uvibe';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const states = ['queued', 'running', 'retryable', 'succeeded', 'failed', 'cancelled'] as const;
const failures = [
  'process_failed', 'deadline_exceeded', 'storage_unavailable', 'invalid_output',
  'attempt_stalled', 'dispatch_unavailable', 'unsupported_media', 'resource_exhausted',
] as const;

type ConversionState = typeof states[number];

export type ConversionStatus = {
  id: string;
  state: ConversionState;
  downloadUrl: string | null;
};

export class ConversionRequestError extends Error {
  constructor(readonly status: number) {
    super(`Conversion request returned HTTP ${status}`);
  }
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return values.some((candidate) => candidate === value);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

async function requestStatus(
  path: string,
  expectedStatus: number,
  signal: AbortSignal,
  init?: RequestInit,
  expectedId?: string,
): Promise<ConversionStatus> {
  const response = await fetch(`${apiPrefix}${path}`, {
    ...init,
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    cache: 'no-store',
    redirect: 'error',
  });

  if (response.status !== expectedStatus) {
    throw new ConversionRequestError(response.status);
  }

  const data: unknown = await response.json();
  if (typeof data !== 'object' || data === null) {
    throw new Error('Invalid conversion response');
  }

  const { id, state, result_url, failure, created_at, updated_at } = data as Record<string, unknown>;
  if (
    typeof id !== 'string' || !uuid.test(id) || (expectedId !== undefined && id !== expectedId) ||
    !isOneOf(states, state) || (failure !== null && !isOneOf(failures, failure)) ||
    !isTimestamp(created_at) || !isTimestamp(updated_at) ||
    (result_url !== null && typeof result_url !== 'string')
  ) {
    throw new Error('Invalid conversion response');
  }

  const resultPath = `/conversions/${id}/result`;
  return {
    id,
    state,
    downloadUrl: state === 'succeeded' && result_url === resultPath ? `${apiPrefix}${resultPath}` : null,
  };
}

export function submitConversion(url: string, key: string, signal: AbortSignal) {
  return requestStatus('/conversions', 202, signal, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ url, operation: 'extract-mp3' }),
  });
}

export function getConversion(id: string, signal: AbortSignal) {
  return requestStatus(`/conversions/${id}`, 200, signal, undefined, id);
}
