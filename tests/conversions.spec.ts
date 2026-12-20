import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const source = 'https://www.youtube.com/watch?v=abcdefghijk';
const id = '95c0b35b-e54a-433f-b1c1-163046bd688e';
const otherId = '50670c1e-1447-4b22-9e67-8c7fbeec61a0';
const conversions = '/api/uvibe/conversions';
const jobPath = `${conversions}/${id}`;
const resultUrl = `/conversions/${id}/result`;
const fixture = new URL('./fixtures/conversion.mp3', import.meta.url);

function job(state: string, result_url: string | null = null) {
  return {
    id,
    state,
    result_url,
    failure: state === 'failed' ? 'process_failed' : null,
    created_at: '2026-12-01T12:00:00Z',
    updated_at: '2026-12-01T12:00:00Z',
  };
}

async function submit(page: Page) {
  await page.goto('/');
  await page.getByLabel('YouTube URL').fill(source);
  await page.getByRole('button', { name: 'Convert to MP3' }).click();
}

async function acceptSubmission(page: Page) {
  await page.route(conversions, (route) => route.fulfill({ status: 202, json: job('queued') }));
}

test('submits once, tracks a queued job, and downloads the MP3 fixture', async ({ page }) => {
  const expectedBytes = await readFile(fixture);
  const releaseSubmission = Promise.withResolvers<void>();
  const releaseStatus = Promise.withResolvers<void>();
  let submissions = 0;
  let statusChecks = 0;

  await page.route(conversions, async (route) => {
    submissions++;
    const request = route.request();
    expect(request.method()).toBe('POST');
    expect(request.headers()['content-type']).toBe('application/json');
    expect(request.headers()['idempotency-key']).toMatch(/^[a-zA-Z0-9_.:-]{1,128}$/);
    expect(request.postDataJSON()).toEqual({ url: source, operation: 'extract-mp3' });
    await releaseSubmission.promise;
    await route.fulfill({ status: 202, json: job('queued') });
  });
  await page.route(jobPath, async (route) => {
    expect(route.request().method()).toBe('GET');
    statusChecks++;
    if (statusChecks === 1) {
      await releaseStatus.promise;
      await route.fulfill({ json: job('running', resultUrl) });
    } else {
      await route.fulfill({ json: job('succeeded', resultUrl) });
    }
  });
  await page.route(`${jobPath}/result`, async (route) => {
    expect(route.request().method()).toBe('GET');
    await route.fulfill({
      status: 200,
      contentType: 'audio/mpeg',
      headers: {
        'Content-Disposition': 'attachment; filename="conversion.mp3"',
        'Content-Length': String(expectedBytes.length),
      },
      body: expectedBytes,
    });
  });

  await page.clock.install();
  await submit(page);
  try {
    await expect(page.getByRole('status')).toHaveText('Submitting conversion…');
    await expect(page.getByRole('button', { name: 'Converting…' })).toBeDisabled();
    await page.locator('form').dispatchEvent('submit');
  } finally {
    releaseSubmission.resolve();
  }

  const downloadLink = page.getByRole('link', { name: 'Download MP3' });
  await expect(page.getByRole('status')).toHaveText('Conversion queued.');
  await expect(downloadLink).toHaveCount(0);
  try {
    await expect.poll(() => statusChecks).toBe(1);
    await page.clock.fastForward(5_000);
    expect(statusChecks).toBe(1);
  } finally {
    releaseStatus.resolve();
  }

  await expect(page.getByRole('status')).toHaveText('Converting to MP3…');
  await expect(downloadLink).toHaveCount(0);
  await expect(page.getByRole('status')).toHaveText('Your MP3 is ready.');
  await expect(downloadLink).toHaveAttribute('href', `${jobPath}/result`);

  const downloadPromise = page.waitForEvent('download');
  await downloadLink.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('conversion.mp3');
  expect(await readFile(await download.path())).toEqual(expectedBytes);

  await page.clock.fastForward(5_000);
  expect(submissions).toBe(1);
  expect(statusChecks).toBe(2);
});

for (const [label, result] of [
  ['null', null],
  ['another job’s path', `/conversions/${otherId}/result`],
  ['an absolute URL', `https://example.test${resultUrl}`],
] as const) {
  test(`shows an unavailable result and no download for ${label}`, async ({ page }) => {
    await acceptSubmission(page);
    await page.route(jobPath, (route) => route.fulfill({ json: job('succeeded', result) }));

    await submit(page);
    await expect(page.getByRole('status')).toHaveText('Conversion succeeded, but the MP3 is unavailable.');
    await expect(page.getByRole('link', { name: 'Download MP3' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Convert to MP3' })).toBeEnabled();
  });
}

test('shows a failed conversion and stops checking its status', async ({ page }) => {
  let statusChecks = 0;
  await page.clock.install();
  await acceptSubmission(page);
  await page.route(jobPath, (route) => {
    statusChecks++;
    return route.fulfill({ json: job('failed', resultUrl) });
  });

  await submit(page);
  await expect(page.getByRole('status')).toHaveText('Conversion failed. Try again.');
  await expect(page.getByRole('link', { name: 'Download MP3' })).toHaveCount(0);
  await page.clock.fastForward(5_000);
  expect(statusChecks).toBe(1);
});

test('reports a rejected request and reuses its idempotency key when retried', async ({ page }) => {
  const keys: Array<string | undefined> = [];
  await page.route(conversions, (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    return keys.length === 1
      ? route.fulfill({ status: 503 })
      : route.fulfill({ status: 202, json: job('queued') });
  });
  await page.route(jobPath, (route) => route.fulfill({ json: job('succeeded', resultUrl) }));

  await submit(page);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Could not start the conversion (HTTP 503).');
  await page.getByRole('button', { name: 'Convert to MP3' }).click();
  await expect(page.getByRole('link', { name: 'Download MP3' })).toBeVisible();
  expect(keys[0]).toBeTruthy();
  expect(keys).toEqual([keys[0], keys[0]]);
});

test('rejects a mismatched status and resumes tracking without resubmitting', async ({ page }) => {
  let submissions = 0;
  let statusChecks = 0;
  await page.route(conversions, (route) => {
    submissions++;
    return route.fulfill({ status: 202, json: job('queued') });
  });
  await page.route(jobPath, (route) => {
    statusChecks++;
    const status = job('succeeded', resultUrl);
    return route.fulfill({ json: statusChecks === 1 ? { ...status, id: otherId } : status });
  });

  await submit(page);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Could not check conversion status.');
  await expect(page.getByRole('link', { name: 'Download MP3' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Resume status checks' }).click();
  await expect(page.getByRole('link', { name: 'Download MP3' })).toBeVisible();
  expect(submissions).toBe(1);
  expect(statusChecks).toBe(2);
});

test('bounds polling for a conversion that stays queued', async ({ page }) => {
  let statusChecks = 0;
  await page.clock.install();
  await acceptSubmission(page);
  await page.route(jobPath, (route) => {
    statusChecks++;
    return route.fulfill({ json: job('queued') });
  });

  await submit(page);
  await expect.poll(() => statusChecks).toBe(1);
  await page.clock.fastForward(120_000);
  await expect(page.getByRole('main').getByRole('alert')).toHaveText('Conversion status checks timed out.');
  await expect(page.getByRole('button', { name: 'Resume status checks' })).toBeEnabled();
  const finalChecks = statusChecks;
  await page.clock.fastForward(5_000);
  expect(statusChecks).toBe(finalChecks);
});
