import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const ARTIFACT_NAME = /^shared-web-attempt-(\d+)-([0-9a-f]{64})$/;

/** The newest attempt's artifact: a rerun of the whole workflow builds a second one. */
export const pickSharedWeb = (artifacts) => artifacts
  .filter((artifact) => !artifact.expired)
  .map((artifact) => ({ id: artifact.id, match: ARTIFACT_NAME.exec(artifact.name) }))
  .filter(({ match }) => match)
  .map(({ id, match }) => ({ id, attempt: Number(match[1]), digest: match[2] }))
  .sort((left, right) => right.attempt - left.attempt)[0] ?? null;

/**
 * Waits until the producer job of this run succeeds and returns its artifact.
 * A producer that ended any other way stops the wait at once. A request that
 * fails is asked again until the deadline.
 */
export const awaitSharedWeb = async ({ listJobs, listArtifacts, jobName, timeoutMs = 20 * 60_000, pollMs = 10_000, now = Date.now, sleep = delay, log = console.log }) => {
  const deadline = now() + timeoutMs;
  let last = 'no answer from GitHub yet';
  for (;;) {
    let ended = null;
    try {
      const job = (await listJobs()).find((entry) => entry.name === jobName);
      last = job ? `${jobName} is ${job.status}` : `${jobName} is not in this run yet`;
      if (job?.status === 'completed') {
        if (job.conclusion === 'success') {
          const artifact = pickSharedWeb(await listArtifacts());
          if (artifact) return artifact;
          last = `${jobName} succeeded, its artifact is not listed yet`;
        } else {
          ended = job.conclusion;
        }
      }
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    if (ended) throw new Error(`${jobName} ended with ${ended}`);
    if (now() >= deadline) throw new Error(`Shared web assets did not arrive in time: ${last}`);
    log(last);
    await sleep(pollMs);
  }
};

const main = async () => {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN, GITHUB_OUTPUT, JOB_NAME } = process.env;
  const list = async (resource, key) => {
    const entries = [];
    for (let page = 1; ; page += 1) {
      const response = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/${resource}?per_page=100&page=${page}`, {
        headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`GitHub answered ${response.status} for this run's ${resource}`);
      const body = await response.json();
      entries.push(...body[key]);
      if (body[key].length < 100) return entries;
    }
  };
  const { id, digest } = await awaitSharedWeb({
    listJobs: () => list('jobs', 'jobs'),
    listArtifacts: () => list('artifacts', 'artifacts'),
    jobName: JOB_NAME,
  });
  appendFileSync(GITHUB_OUTPUT, `artifact_id=${id}\nweb_digest=${digest}\n`);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
