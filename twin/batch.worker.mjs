// Web Worker: runs the journey-level engine off the UI thread.
import { runBatch, ablation, validation } from './meso.mjs';
onmessage = e => {
  const { id, kind, args } = e.data;
  try {
    const t0 = performance.now();
    let result;
    if (kind === 'batch') result = runBatch({ ...args, onProgress: p => postMessage({ id, progress: p }) });
    else if (kind === 'ablation') result = ablation(args);
    else if (kind === 'validation') result = validation(args);
    postMessage({ id, result, ms: performance.now() - t0 });
  } catch (err) { postMessage({ id, error: String(err?.stack ?? err) }); }
};
