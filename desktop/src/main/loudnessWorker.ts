import { parentPort } from 'node:worker_threads';
import { measureMp3, type Loudness } from './loudness';

/** Runs in its own thread, so the app stays responsive while songs are decoded. */
export type MeasureReply = { loudness: Loudness | null; error: string | null };

parentPort!.on('message', async (path: string) => {
  let reply: MeasureReply;
  try {
    reply = { loudness: await measureMp3(path), error: null };
  } catch (error) {
    reply = { loudness: null, error: error instanceof Error ? error.message : String(error) };
  }
  parentPort!.postMessage(reply);
});
