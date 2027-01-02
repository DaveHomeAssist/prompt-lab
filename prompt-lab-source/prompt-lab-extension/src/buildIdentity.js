import { APP_VERSION } from './constants.js';

export const BUILD_REVISION = typeof __PL_BUILD_REVISION__ === 'string' ? __PL_BUILD_REVISION__ : 'unknown';
const date = typeof __PL_BUILD_DATE__ === 'string' ? __PL_BUILD_DATE__ : '';
const release = typeof __PL_RELEASE_BUILD__ === 'boolean' && __PL_RELEASE_BUILD__;

// The build day is a UTC calendar date, so it reads the same in every time zone.
function formatDay(day) {
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!day || Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** For example "1.9.0-dev · Dec 26 · 5572cf3". A release build has no "-dev". */
export function formatBuildLabel(build) {
  return [`${build.version}${build.release ? '' : '-dev'}`, formatDay(build.date), build.revision]
    .filter(Boolean)
    .join(' · ');
}

export const BUILD_LABEL = formatBuildLabel({ version: APP_VERSION, release, date, revision: BUILD_REVISION });
