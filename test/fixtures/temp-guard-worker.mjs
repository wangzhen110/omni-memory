import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'omni-worker-'));
writeFileSync(path.join(dir, 'alive.txt'), 'alive');
process.send?.({ type: 'ready', dir, root: tmpdir(), pid: process.pid });

process.on('message', message => {
  if (message?.type === 'exit') process.exit(0);
});

// Keep the process alive until the parent asks it to exit, so its run root
// cannot be mistaken for a crashed run.
setInterval(() => {}, 1000);
