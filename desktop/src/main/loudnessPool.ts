import { availableParallelism } from 'node:os';
import type { Worker } from 'node:worker_threads';
import createWorker from './loudnessWorker?nodeWorker';
import type { MeasureReply } from './loudnessWorker';

/** A third of the processor at most, so the PC stays usable. */
const THREADS = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 3)));
/** An hour-long mix takes well under a minute; past this, the decoder is stuck on a damaged file. */
const TIMEOUT_MS = 3 * 60_000;

function ask(worker: Worker, path: string): Promise<MeasureReply> {
  return new Promise((resolve, reject) => {
    const finish = (action: () => void) => {
      clearTimeout(timer);
      // Only our own listeners: removeAllListeners() would also cut the thread's internal ones,
      // and it would never answer again.
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
      action();
    };
    const onMessage = (reply: MeasureReply) => finish(() => resolve(reply));
    const onError = (error: Error) => finish(() => reject(error));
    const onExit = () => finish(() => reject(new Error('Measuring stopped unexpectedly.')));
    const timer = setTimeout(
      () => finish(() => reject(new Error('Measuring took too long. The file may be damaged.'))),
      TIMEOUT_MS,
    );
    worker.on('message', onMessage);
    worker.on('error', onError);
    worker.on('exit', onExit);
    worker.postMessage(path);
  });
}

/**
 * Measures several songs at once and hands over each result as it's ready.
 * `cancelled` is checked before each song; songs already started are finished.
 */
export async function measureAll(
  songs: { id: string; path: string }[],
  cancelled: () => boolean,
  onResult: (songId: string, reply: MeasureReply) => Promise<void>,
): Promise<void> {
  let next = 0;
  async function run(): Promise<void> {
    let worker: Worker | null = null;
    try {
      while (next < songs.length && !cancelled()) {
        const { id, path } = songs[next++];
        worker ??= createWorker({});
        let reply: MeasureReply;
        try {
          reply = await ask(worker, path);
        } catch (error) {
          // Start the next song with a fresh thread.
          await worker.terminate();
          worker = null;
          reply = { loudness: null, error: (error as Error).message };
        }
        await onResult(id, reply);
      }
    } finally {
      await worker?.terminate();
    }
  }
  await Promise.all(Array.from({ length: Math.min(THREADS, songs.length) }, run));
}
