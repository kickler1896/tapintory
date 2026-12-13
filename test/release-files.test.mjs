import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';

test('release shell scripts parse in POSIX sh', async () => {
  for (const file of await readdir('scripts')) {
    if (file.endsWith('.sh')) execFileSync('sh', ['-n', `scripts/${file}`]);
  }
});
test('installer keeps public ports on localhost by default',async()=>{const compose=await readFile('compose.public.yaml','utf8');assert.match(compose,/TAPINTORY_BIND:-127\.0\.0\.1/);assert.match(compose,/SPOOLMAN_BIND:-127\.0\.0\.1/)});
test('upgrade has backup, health check, and runtime rollback guards',async()=>{const script=await readFile('scripts/upgrade.sh','utf8');assert.match(script,/backup-install\.sh/);assert.match(script,/api\/health/);assert.match(script,/tapintory-runtime-rollback/);assert.match(script,/--no-build/)});
test('restore requires explicit confirmation and preserves replaced data',async()=>{const script=await readFile('scripts/restore-install.sh','utf8');assert.match(script,/ANSWER.*RESTORE/s);assert.match(script,/before-restore/);assert.ok(script.indexOf('tar -xzf') < script.indexOf('stop tapintory spoolman'))});
test('release packaging uses committed files and excludes machine data',async()=>{const script=await readFile('scripts/package-release.sh','utf8');assert.match(script,/git archive/);assert.match(script,/release:check/);assert.doesNotMatch(script,/data\/\*/)});
test('AGPL license and corresponding source are shipped in the container',async()=>{const [license,dockerfile,app]=await Promise.all([readFile('LICENSE','utf8'),readFile('Dockerfile','utf8'),readFile('public/app.js','utf8')]);assert.match(license,/GNU AFFERO GENERAL PUBLIC LICENSE/);assert.match(dockerfile,/tapintory-source\.tar\.gz/);assert.match(dockerfile,/LICENSE\.txt/);assert.match(app,/Download source/);assert.match(app,/GNU AGPL version 3/)});


test('PWA upgrades the app shell and precaches the versioned entry assets', async () => {
  const [index,worker]=await Promise.all([readFile('public/index.html','utf8'),readFile('public/sw.js','utf8')]);
  const version=worker.match(/CACHE='tapintory-v(\d+)'/)?.[1];
  assert.ok(Number(version)>41);
  for(const asset of ['app.js','styles.css','manifest.webmanifest']){
    const url=`"/${asset}?v=${version}"`;
    assert.ok(index.includes(url));
    assert.ok(worker.includes(url.replaceAll('"',"'")));
  }
});
