// Prints a SHA-256 fingerprint of everything native the web bundle depends on: the tracked
// Android project (minus generated assets and tests), Capacitor configuration and the
// locked versions of direct Capacitor dependencies.
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const frontend = path.join(root, 'db-world-frontend');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

const files = execFileSync('git', ['ls-files', '-z', '--', 'db-world-frontend/android'], { cwd: root })
  .toString('utf8').split('\0').filter(Boolean)
  .filter((file) => !file.startsWith('db-world-frontend/android/app/src/main/assets/')
    && !file.startsWith('db-world-frontend/android/app/src/test/'))
  .sort();

const binaryExtensions = new Set(['.jar', '.png', '.so', '.webp']);
const entries = files.map((file) => {
  const content = fs.readFileSync(path.join(root, file));
  const normalized = binaryExtensions.has(path.extname(file).toLowerCase()) || content.includes(0)
    ? content : Buffer.from(content.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return `${file}\0${sha256(normalized)}`;
});

const config = fs.readFileSync(path.join(frontend, 'capacitor.config.json'), 'utf8').replace(/\r\n/g, '\n');
entries.push(`capacitor.config.json\0${sha256(config)}`);
const pkg = JSON.parse(fs.readFileSync(path.join(frontend, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(frontend, 'package-lock.json'), 'utf8'));
const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
for (const name of Object.keys(dependencies).filter((dep) => dep.includes('capacitor')).sort()) {
  const version = lock.packages?.[`node_modules/${name}`]?.version;
  if (!version) throw new Error(`package-lock.json has no entry for ${name}`);
  entries.push(`plugin\0${name}@${version}`);
}

if (files.length === 0) throw new Error('No tracked Android files found');
process.stdout.write(`${sha256(entries.join('\n'))}\n`);
