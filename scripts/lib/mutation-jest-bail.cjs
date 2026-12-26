'use strict';

/**
 * Shared helpers for mobile mutation gauntlets (preflight / overnight APK+AAB).
 *
 * Mutants are *expected* to fail tests. Running the rest of the suite after the
 * first failure only burns wall clock — overnight batches previously stalled for
 * hours on Argon2 / full-suite loops with no `--bail`.
 *
 * Always pass `--bail` for mutant (and baseline) Jest invocations. Baseline still
 * fails the whole gate on the first red test, which is the correct abort.
 *
 * Always pass `--forceExit` so open handles cannot wedge overnight after green.
 * Always take a per-app `scripts/mutation.lock` so concurrent mutate cannot poison
 * source while preflight/Jest is reading it.
 */

const fs = require('fs');
const path = require('path');

/**
 * Ensure Jest CLI args include `--bail` (idempotent).
 * @param {string[]} args Jest argv after the `jest` binary name, or including it.
 * @returns {string[]}
 */
function ensureJestBail(args) {
  if (!Array.isArray(args)) {
    throw new TypeError('ensureJestBail expects an argv array');
  }
  if (args.includes('--bail')) {
    return args.slice();
  }
  const out = args.slice();
  const runInBand = out.indexOf('--runInBand');
  if (runInBand >= 0) {
    out.splice(runInBand + 1, 0, '--bail');
    return out;
  }
  const jestIdx = out.indexOf('jest');
  if (jestIdx >= 0) {
    out.splice(jestIdx + 1, 0, '--bail');
    return out;
  }
  // Bare file list / npm test -- … — put bail first so Jest sees it.
  out.unshift('--bail');
  return out;
}

/**
 * Ensure Jest CLI args include `--forceExit` (idempotent).
 * @param {string[]} args
 * @returns {string[]}
 */
function ensureJestForceExit(args) {
  if (!Array.isArray(args)) {
    throw new TypeError('ensureJestForceExit expects an argv array');
  }
  if (args.includes('--forceExit')) {
    return args.slice();
  }
  const out = args.slice();
  const bail = out.indexOf('--bail');
  if (bail >= 0) {
    out.splice(bail + 1, 0, '--forceExit');
    return out;
  }
  const runInBand = out.indexOf('--runInBand');
  if (runInBand >= 0) {
    out.splice(runInBand + 1, 0, '--forceExit');
    return out;
  }
  out.push('--forceExit');
  return out;
}

/**
 * Standard mutation Jest argv: runInBand + bail + forceExit (+ extras).
 * @param {string[]} [extra]
 * @returns {string[]}
 */
function npxJestMutationArgs(extra = []) {
  return ensureJestForceExit(ensureJestBail(['jest', '--runInBand', ...extra]));
}

/**
 * Exclusive flock for mutation runners that rewrite src/.
 * @param {string} scriptsDir absolute path to the app's scripts/ directory
 * @returns {{ release: () => void, lockPath: string }}
 */
function acquireMutationLock(scriptsDir) {
  fs.mkdirSync(scriptsDir, { recursive: true });
  const lockPath = path.join(scriptsDir, 'mutation.lock');
  let lockFd;
  try {
    lockFd = fs.openSync(lockPath, 'wx');
    fs.writeFileSync(lockFd, `${process.pid}\n${new Date().toISOString()}\n`);
  } catch (err) {
    const code = err && err.code;
    if (code === 'EEXIST') {
      let holder = '';
      try {
        holder = fs.readFileSync(lockPath, 'utf8').trim().split('\n')[0];
      } catch (_) {
        /* ignore */
      }
      console.error(
        `Another mutation gauntlet is already running (scripts/mutation.lock` +
          (holder ? ` pid=${holder}` : '') +
          '). Aborting to avoid poisoning source.',
      );
      process.exit(1);
    }
    throw err;
  }
  const release = () => {
    try {
      fs.closeSync(lockFd);
    } catch (_) {
      /* ignore */
    }
    try {
      fs.unlinkSync(lockPath);
    } catch (_) {
      /* ignore */
    }
  };
  process.on('exit', release);
  return { release, lockPath };
}

module.exports = {
  ensureJestBail,
  ensureJestForceExit,
  npxJestMutationArgs,
  acquireMutationLock,
};
