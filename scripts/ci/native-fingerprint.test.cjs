const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

test('fingerprint tracks native inputs but not generated assets or tests', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbworld-fingerprint-'));
  const write = (name, content) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };
  const script = path.join(root, 'scripts', 'ci', 'native-fingerprint.cjs');
  try {
    write('scripts/ci/native-fingerprint.cjs', fs.readFileSync(path.join(__dirname, 'native-fingerprint.cjs')));
    write('db-world-frontend/android/app/src/main/Native.java', 'one\n');
    write('db-world-frontend/android/app/src/main/native.so', Buffer.from([0, 13, 10]));
    write('db-world-frontend/android/app/src/main/assets/config.json', 'one');
    write('db-world-frontend/android/app/src/test/NativeTest.java', 'one');
    write('db-world-frontend/capacitor.config.json', '{"appId":"test"}\n');
    write('db-world-frontend/package.json', JSON.stringify({
      dependencies: { '@capacitor/core': '1' },
      devDependencies: { '@capacitor/splash-screen': '1' },
    }));
    const lock = { packages: {
      'node_modules/@capacitor/core': { version: '1' },
      'node_modules/@capacitor/splash-screen': { version: '1' },
    } };
    const writeLock = () => write('db-world-frontend/package-lock.json', JSON.stringify(lock));
    writeLock();
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '--', 'db-world-frontend'], { cwd: root });
    const fingerprint = () => execFileSync(process.execPath, [script], { cwd: root, encoding: 'utf8' }).trim();
    const original = fingerprint();
    write('db-world-frontend/android/app/src/main/assets/config.json', 'two');
    write('db-world-frontend/android/app/src/test/NativeTest.java', 'two');
    assert.equal(fingerprint(), original);
    write('db-world-frontend/android/app/src/main/Native.java', 'two\n');
    assert.notEqual(fingerprint(), original);
    write('db-world-frontend/android/app/src/main/Native.java', 'one\r\n');
    assert.equal(fingerprint(), original);
    write('db-world-frontend/android/app/src/main/native.so', Buffer.from([0, 10]));
    assert.notEqual(fingerprint(), original);
    write('db-world-frontend/android/app/src/main/native.so', Buffer.from([0, 13, 10]));
    write('db-world-frontend/capacitor.config.json', '{"appId":"other"}\n');
    assert.notEqual(fingerprint(), original);
    write('db-world-frontend/capacitor.config.json', '{"appId":"test"}\n');
    lock.packages['node_modules/@capacitor/splash-screen'].version = '2';
    writeLock();
    assert.notEqual(fingerprint(), original);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
