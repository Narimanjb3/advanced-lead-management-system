import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const root = mkdtempSync(join(tmpdir(), 'sazacrm-config-'));
const privateDir = join(root, 'crm-private');
const src = join(privateDir, 'src');
mkdirSync(src, { recursive: true });
for (const name of ['common.php', 'Database.php', 'TransactionLock.php', 'SessionStore.php']) copyFileSync(join(source, name), join(src, name));
const current = join(privateDir, 'config.local.php');
const legacy = join(root, 'config.local.php');
const other = join(root, 'override.php');
const php = process.env.PHP_BINARY || 'php';
const script = 'require $argv[1]; try { echo json_encode(appConfig()); } catch (ApiFailure $e) { echo "ERROR:".$e->getCode(); }';
function run(override) {
  const env = { ...process.env };
  delete env.SAZACRM_CONFIG_PATH;
  if (override !== undefined) env.SAZACRM_CONFIG_PATH = override;
  const result = spawnSync(php, ['-r', script, join(src, 'common.php')], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
try {
  assert.equal(run(), 'ERROR:503');
  writeFileSync(legacy, "<?php return ['source'=>'legacy'];");
  assert.equal(run(), '{"source":"legacy"}');
  writeFileSync(current, "<?php return ['source'=>'current'];");
  assert.equal(run(), '{"source":"current"}');
  writeFileSync(other, "<?php return ['source'=>'override'];");
  assert.equal(run(other), '{"source":"override"}');
  assert.equal(run(join(root, 'missing.php')), 'ERROR:503');
  writeFileSync(current, '<?php return false;');
  assert.equal(run(), 'ERROR:503');
  console.log('Configuration resolution: 6 cases passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}
