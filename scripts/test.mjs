import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = readdirSync('dist/test')
  .filter((file) => file.endsWith('.test.js'))
  .sort()
  .map((file) => 'dist/test/' + file);

if (files.length === 0) {
  console.error('No compiled tests found in dist/test.');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
