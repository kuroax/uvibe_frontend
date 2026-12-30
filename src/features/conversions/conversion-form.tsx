'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  ConversionRequestError,
  getConversion,
  submitConversion,
  type ConversionStatus,
} from './conversion-api';
import styles from './conversion-form.module.css';

const pollIntervalMs = 1_000;
const pollTimeoutMs = 240_000;

const statusMessages: Record<ConversionStatus['state'], string> = {
  queued: 'Conversion queued.',
  running: 'Converting to MP3…',
  retryable: 'Waiting for the conversion to retry…',
  succeeded: 'Your MP3 is ready.',
  failed: 'Conversion failed. Try again.',
  cancelled: 'Conversion was cancelled.',
};

type Attempt = { url: string; key: string; job?: ConversionStatus };

function isPending({ state }: ConversionStatus) {
  return state === 'queued' || state === 'running' || state === 'retryable';
}

function waitForPoll(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, pollIntervalMs);

    function abort() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }

    signal.addEventListener('abort', abort, { once: true });
  });
}

export function ConversionForm() {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ConversionStatus>();
  const [error, setError] = useState<{ message: string; canResume: boolean }>();
  const active = useRef<AbortController>(null);
  const attempt = useRef<Attempt>(null);

  useEffect(() => () => active.current?.abort(), []);

  async function convert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const source = url.trim();
    if (active.current || !source) return;

    const controller = new AbortController();
    const deadline = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(undefined);
    setStatus(undefined);
    let deadlineTimer: number | undefined;

    try {
      const current = attempt.current?.url === source
        ? attempt.current
        : { url: source, key: crypto.randomUUID() };
      attempt.current = current;

      let job = current.job ?? await submitConversion(source, current.key, controller.signal);
      controller.signal.throwIfAborted();
      current.job = job;
      setStatus(job);

      deadlineTimer = window.setTimeout(() => deadline.abort(), pollTimeoutMs);
      const signal = AbortSignal.any([controller.signal, deadline.signal]);
      while (isPending(job)) {
        await waitForPoll(signal);
        job = await getConversion(job.id, signal);
        signal.throwIfAborted();
        current.job = job;
        setStatus(job);
      }

      attempt.current = null;
    } catch (cause) {
      if (controller.signal.aborted) return;

      const canResume = attempt.current?.job !== undefined;
      const httpStatus = cause instanceof ConversionRequestError ? cause.status : undefined;
      let message = canResume ? 'Could not check conversion status' : 'Could not start the conversion';
      if (deadline.signal.aborted) {
        message = 'Conversion status checks timed out.';
      } else if (httpStatus === 422 && !canResume) {
        message = 'The conversion service could not accept this YouTube link.';
      } else {
        message += httpStatus === undefined ? '.' : ` (HTTP ${httpStatus}).`;
      }

      if (!canResume && httpStatus === 409) attempt.current = null;
      if (!deadline.signal.aborted) setStatus(undefined);
      setError({ message, canResume });
    } finally {
      window.clearTimeout(deadlineTimer);
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const message = status?.state === 'succeeded' && !status.downloadUrl
    ? 'Conversion succeeded, but the MP3 is unavailable.'
    : status && statusMessages[status.state];

  return (
    <section className={styles.panel} aria-labelledby="conversion-heading">
      <h2 id="conversion-heading">YouTube to MP3</h2>
      <form onSubmit={convert}>
        <label htmlFor="youtube-url">YouTube URL</label>
        <input
          id="youtube-url"
          type="url"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setStatus(undefined);
            setError(undefined);
          }}
          placeholder="https://www.youtube.com/watch?v=…"
          required
          disabled={busy}
        />
        <button type="submit" disabled={busy}>
          {busy ? 'Converting…' : error?.canResume ? 'Resume status checks' : 'Convert to MP3'}
        </button>
      </form>
      <p role="status">{message ?? (busy ? 'Submitting conversion…' : '')}</p>
      {error && <p role="alert">{error.message}</p>}
      {status?.downloadUrl && <a href={status.downloadUrl}>Download MP3</a>}
    </section>
  );
}
