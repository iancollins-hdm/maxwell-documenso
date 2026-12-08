import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const registry = 'https://registry.npmjs.org';
const minimumAgeMs = 7 * 24 * 60 * 60 * 1000;
const cutoff = Date.now() - minimumAgeMs;
const concurrency = 12;
const retryDelaysMs = [400, 1200];
const packageName = /^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9a-z.-]+)?(?:\+[0-9a-z.-]+)?$/i;

function registryTarball(resolved, identity) {
  if (typeof resolved !== 'string' || !URL.canParse(resolved)) {
    throw new Error(`${identity} has no valid npm registry tarball`);
  }
  const url = new URL(resolved);
  if (url.origin !== registry || url.username || url.password || url.search || url.hash) {
    throw new Error(`${identity} has a dependency source outside the npm registry`);
  }
  return url.href;
}

function lockedPackages(lockfile) {
  if (![2, 3].includes(lockfile.lockfileVersion) || !lockfile.packages) {
    throw new Error('Expected a version 2 or 3 npm lockfile with a packages map');
  }

  const packages = new Map();
  for (const [installPath, spec] of Object.entries(lockfile.packages)) {
    if (!installPath.includes('node_modules/')) continue;
    if (spec.link) {
      const path = spec.resolved;
      const parts = typeof path === 'string' ? path.split('/') : [];
      if (!parts.length || !Object.hasOwn(lockfile.packages, path) || parts.some((part) => (
        !part || part === '.' || part === '..' || part === 'node_modules' || /[:\\]/.test(part)
      ))) {
        throw new Error(`${installPath} has a link outside the locked workspaces`);
      }
      continue;
    }

    const name = spec.name ?? installPath.split('node_modules/').at(-1);
    const { version } = spec;
    const identity = `${name}@${version}`;
    if (!packageName.test(name) || !exactVersion.test(version)) {
      throw new Error(`${identity} is not an exact npm registry version`);
    }
    if (!packages.has(name)) packages.set(name, new Map());
    const versions = packages.get(name);
    if (!versions.has(version)) versions.set(version, new Set());
    if (spec.resolved !== undefined) versions.get(version).add(registryTarball(spec.resolved, identity));
  }
  if (packages.size === 0) throw new Error('No registry dependencies found in the npm lockfile');
  return packages;
}

async function readRegistryMetadata(name) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(`${registry}/${encodeURIComponent(name)}`, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok) return await response.json();

      await response.body?.cancel();
      if (response.status === 404) throw new Error('package does not exist');
      throw new Error(`registry returned HTTP ${response.status}`);
    } catch (error) {
      if (attempt === retryDelaysMs.length) {
        throw new Error(`Could not verify npm metadata for ${name}: ${error.message}`);
      }
      await delay(retryDelaysMs[attempt]);
    }
  }
}

async function verifyPackage([name, versions]) {
  const metadata = await readRegistryMetadata(name);
  if (metadata.name !== name) throw new Error(`npm returned inconsistent metadata for ${name}`);

  for (const [version, lockfileTarballs] of versions) {
    const identity = `${name}@${version}`;
    const timestamp = metadata.time?.[version];
    const publishedAt = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
    if (!Number.isFinite(publishedAt)) throw new Error(`Missing npm publication date for ${identity}`);
    if (publishedAt > cutoff) throw new Error(`${identity} was published less than seven days ago`);

    const publishedTarball = registryTarball(metadata.versions?.[version]?.dist?.tarball, identity);
    if (lockfileTarballs.size > 0 && (lockfileTarballs.size !== 1 || !lockfileTarballs.has(publishedTarball))) {
      throw new Error(`${identity} uses a different tarball from the one published by npm`);
    }
  }
}

try {
  const lockfile = JSON.parse(await readFile(process.argv[2] ?? 'package-lock.json', 'utf8'));
  const packages = [...lockedPackages(lockfile)];
  let index = 0;
  let failed = false;
  const workers = Array.from({ length: Math.min(concurrency, packages.length) }, async () => {
    while (!failed && index < packages.length) {
      try {
        await verifyPackage(packages[index++]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  });
  await Promise.all(workers);
  const versionCount = packages.reduce((total, [, versions]) => total + versions.size, 0);
  console.log(`Verified the seven-day release age of ${versionCount} locked npm versions`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
