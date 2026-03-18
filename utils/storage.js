/**
 * Focus Break - Storage Utilities
 * Handles all chrome.storage.local operations
 */

// Default settings for new installations
export const DEFAULT_SETTINGS = {
  breakDuration: 5,        // 5 | 10 minutes per site
  intervalDuration: 60,    // 60 | 120 minutes before reset
  mode: 'default',         // 'all' | 'default' | 'custom'
  enabled: true,           // Master on/off switch
  debugMode: false,        // Use seconds instead of minutes for testing
  timeMode: 'individual'   // 'individual' (per-site) | 'shared' (pooled)
};

// Default whitelist of common distraction sites
export const DEFAULT_WHITELIST = [
  'youtube.com',
  'twitter.com',
  'x.com',
  'reddit.com',
  'facebook.com',
  'instagram.com',
  'tiktok.com',
  'twitch.tv',
  'discord.com',
  'netflix.com',
  'pinterest.com',
  'tumblr.com',
  'snapchat.com'
];

// Initial state for timer tracking
export const DEFAULT_STATE = {
  lastResetTime: null,      // When site times were last reset
  currentActiveDomain: null // Currently tracked domain
};

// Initialize default enabled state for each default site
function getDefaultEnabledState() {
  const enabled = {};
  DEFAULT_WHITELIST.forEach(site => {
    enabled[site] = true;
  });
  return enabled;
}

/**
 * Get current settings from storage
 */
export async function getSettings() {
  const result = await chrome.storage.local.get('settings');
  if (!result.settings) {
    await saveSettings(DEFAULT_SETTINGS);
    return { ...DEFAULT_SETTINGS };
  }
  // Merge with defaults for new properties
  return { ...DEFAULT_SETTINGS, ...result.settings };
}

/**
 * Save settings to storage
 */
export async function saveSettings(settings) {
  await chrome.storage.local.set({ settings });
}

/**
 * Get current state from storage
 */
export async function getState() {
  const result = await chrome.storage.local.get('state');
  if (!result.state) {
    await saveState(DEFAULT_STATE);
    return { ...DEFAULT_STATE };
  }
  return result.state;
}

/**
 * Save state to storage
 */
export async function saveState(state) {
  await chrome.storage.local.set({ state });
}

/**
 * Get whitelist configuration from storage
 */
export async function getWhitelistConfig() {
  const result = await chrome.storage.local.get('whitelist');
  if (!result.whitelist) {
    const defaultConfig = {
      default: [...DEFAULT_WHITELIST],
      defaultEnabled: getDefaultEnabledState(),
      custom: []
    };
    await chrome.storage.local.set({ whitelist: defaultConfig });
    return defaultConfig;
  }
  return result.whitelist;
}

/**
 * Get active whitelist based on current mode
 */
export async function getActiveWhitelist() {
  const settings = await getSettings();
  const whitelist = await getWhitelistConfig();

  if (settings.mode === 'all') {
    return null; // null means block everything
  }

  if (settings.mode === 'custom') {
    return whitelist.custom;
  }

  // Default mode: return enabled default sites + custom sites
  const enabledDefaults = whitelist.default.filter(
    site => whitelist.defaultEnabled[site] !== false
  );
  return [...enabledDefaults, ...whitelist.custom];
}

// =============================================
// PER-SITE TIME TRACKING
// =============================================

/**
 * Get time data for all sites
 */
export async function getSiteTimeData() {
  const result = await chrome.storage.local.get('siteTime');
  return result.siteTime || {};
}

/**
 * Get time data for a specific site
 * @param {string} domain - Normalized domain
 */
export async function getSiteTime(domain) {
  const settings = await getSettings();
  const siteTime = await getSiteTimeData();

  const multiplier = settings.debugMode ? 1000 : 60000;
  const limitMs = settings.breakDuration * multiplier;

  if (!siteTime[domain]) {
    return {
      usedMs: 0,
      limitMs: limitMs,
      lastReset: Date.now()
    };
  }

  // Check if reset is needed
  const intervalMs = settings.intervalDuration * multiplier;
  const now = Date.now();

  if (now - siteTime[domain].lastReset >= intervalMs) {
    // Time to reset this site
    const resetData = {
      usedMs: 0,
      limitMs: limitMs,
      lastReset: now
    };
    await updateSiteTimeData(domain, resetData);
    return resetData;
  }

  return {
    ...siteTime[domain],
    limitMs: limitMs // Always use current setting
  };
}

/**
 * Update time data for a specific site
 */
export async function updateSiteTimeData(domain, data) {
  const siteTime = await getSiteTimeData();
  siteTime[domain] = data;
  await chrome.storage.local.set({ siteTime });
}

/**
 * Add time to a site's usage
 * @param {string} domain - Normalized domain
 * @param {number} ms - Milliseconds to add
 */
export async function addSiteTime(domain, ms) {
  const current = await getSiteTime(domain);
  current.usedMs = Math.min(current.usedMs + ms, current.limitMs);
  await updateSiteTimeData(domain, current);
  return current;
}

/**
 * Get shared time pool data (for shared mode)
 */
export async function getSharedTime() {
  const settings = await getSettings();
  const result = await chrome.storage.local.get('sharedTime');

  const multiplier = settings.debugMode ? 1000 : 60000;
  const limitMs = settings.breakDuration * multiplier;
  const intervalMs = settings.intervalDuration * multiplier;

  if (!result.sharedTime) {
    const defaultData = {
      usedMs: 0,
      limitMs: limitMs,
      lastReset: Date.now()
    };
    await chrome.storage.local.set({ sharedTime: defaultData });
    return defaultData;
  }

  // Check if reset is needed
  const now = Date.now();
  if (now - result.sharedTime.lastReset >= intervalMs) {
    const resetData = {
      usedMs: 0,
      limitMs: limitMs,
      lastReset: now
    };
    await chrome.storage.local.set({ sharedTime: resetData });
    return resetData;
  }

  return {
    ...result.sharedTime,
    limitMs: limitMs
  };
}

/**
 * Add time to shared pool
 */
export async function addSharedTime(ms) {
  const current = await getSharedTime();
  current.usedMs = Math.min(current.usedMs + ms, current.limitMs);
  await chrome.storage.local.set({ sharedTime: current });
  return current;
}

/**
 * Check if site has time remaining
 * @param {string} domain - Normalized domain
 * @returns {Promise<{hasTime: boolean, remainingMs: number, usedMs: number, limitMs: number}>}
 */
export async function checkSiteTimeRemaining(domain) {
  const settings = await getSettings();
  const multiplier = settings.debugMode ? 1000 : 60000;
  const intervalMs = settings.intervalDuration * multiplier;

  let timeData;
  if (settings.timeMode === 'shared') {
    timeData = await getSharedTime();
  } else {
    timeData = await getSiteTime(domain);
  }

  const remainingMs = Math.max(0, timeData.limitMs - timeData.usedMs);

  // Calculate time until next reset
  const now = Date.now();
  const timeSinceReset = now - (timeData.lastReset || now);
  const resetTimeMs = Math.max(0, intervalMs - timeSinceReset);

  return {
    hasTime: remainingMs > 0,
    remainingMs,
    usedMs: timeData.usedMs,
    limitMs: timeData.limitMs,
    resetTimeMs
  };
}

/**
 * Reset all site times (manual reset)
 */
export async function resetAllSiteTime() {
  await chrome.storage.local.remove(['siteTime', 'sharedTime']);
}

// =============================================
// SESSION STATE MANAGEMENT (SW PERSISTENCE)
// =============================================

/**
 * Save current tracking session state
 */
export async function saveSessionState(session) {
  // Use session storage for frequent updates (it's in-memory but persists across SW restarts)
  // Fallback to local if session not available (rare in MV3)
  try {
    if (chrome.storage.session) {
      await chrome.storage.session.set({ trackingSession: session });
    } else {
      await chrome.storage.local.set({ trackingSession: session });
    }
  } catch (e) {
    console.warn('Failed to save session state:', e);
  }
}

/**
 * Get saved tracking session state
 */
export async function getSessionState() {
  try {
    let result;
    if (chrome.storage.session) {
      result = await chrome.storage.session.get('trackingSession');
    } else {
      result = await chrome.storage.local.get('trackingSession'); // Fallback
    }
    return result.trackingSession || null;
  } catch (e) {
    return null;
  }
}

/**
 * Clear session state
 */
export async function clearSessionState() {
  try {
    if (chrome.storage.session) {
      await chrome.storage.session.remove('trackingSession');
    } else {
      await chrome.storage.local.remove('trackingSession');
    }
  } catch (e) { }
}

// =============================================
// WHITELIST MANAGEMENT
// =============================================

/**
 * Add a site to the custom whitelist
 */
export async function addCustomSite(domain) {
  const normalized = normalizeDomain(domain);
  if (!normalized) return false;

  const whitelist = await getWhitelistConfig();

  if (whitelist.custom.includes(normalized)) {
    return false;
  }

  whitelist.custom.push(normalized);
  await chrome.storage.local.set({ whitelist });
  return true;
}

/**
 * Remove a site from the custom whitelist
 */
export async function removeCustomSite(domain) {
  const normalized = normalizeDomain(domain);
  const whitelist = await getWhitelistConfig();

  const index = whitelist.custom.indexOf(normalized);
  if (index === -1) return false;

  whitelist.custom.splice(index, 1);
  await chrome.storage.local.set({ whitelist });
  return true;
}

/**
 * Toggle a default site's enabled state
 */
export async function toggleDefaultSite(domain, enabled) {
  const whitelist = await getWhitelistConfig();
  whitelist.defaultEnabled[domain] = enabled;
  await chrome.storage.local.set({ whitelist });
}

/**
 * Normalize a domain string
 */
export function normalizeDomain(domain) {
  if (!domain || typeof domain !== 'string') return null;

  let normalized = domain.toLowerCase().trim();
  normalized = normalized.replace(/^https?:\/\//, '');
  normalized = normalized.replace(/^www\./, '');
  normalized = normalized.split('/')[0];
  normalized = normalized.split('?')[0];

  if (!normalized || !normalized.includes('.')) return null;

  return normalized;
}

/**
 * Check if a URL's domain is in the whitelist
 */
export async function isDomainInWhitelist(url) {
  try {
    const urlObj = new URL(url);
    const domain = normalizeDomain(urlObj.hostname);

    if (!domain) return false;

    const activeList = await getActiveWhitelist();

    if (activeList === null) return true; // 'all' mode

    return activeList.some(listedDomain => {
      return domain === listedDomain || domain.endsWith('.' + listedDomain);
    });
  } catch {
    return false;
  }
}

/**
 * Get the matching whitelist domain for a URL
 */
export async function getMatchingDomain(url) {
  try {
    const urlObj = new URL(url);
    const domain = normalizeDomain(urlObj.hostname);

    if (!domain) return null;

    const activeList = await getActiveWhitelist();

    if (activeList === null) return domain; // 'all' mode - return the domain itself

    const match = activeList.find(listedDomain => {
      return domain === listedDomain || domain.endsWith('.' + listedDomain);
    });

    return match || null;
  } catch {
    return null;
  }
}

// =============================================
// UTILITY FUNCTIONS
// =============================================

/**
 * Reset all data to defaults
 */
export async function resetToDefaults() {
  await chrome.storage.local.clear();
  await saveSettings(DEFAULT_SETTINGS);
  await saveState(DEFAULT_STATE);
  await getWhitelistConfig();
}

/**
 * Export all settings as JSON
 */
export async function exportData() {
  const settings = await getSettings();
  const whitelist = await getWhitelistConfig();
  return { settings, whitelist };
}

/**
 * Import settings from JSON
 */
export async function importData(data) {
  if (data.settings) {
    await saveSettings({ ...DEFAULT_SETTINGS, ...data.settings });
  }
  if (data.whitelist) {
    await chrome.storage.local.set({
      whitelist: {
        default: [...DEFAULT_WHITELIST],
        defaultEnabled: { ...getDefaultEnabledState(), ...data.whitelist.defaultEnabled },
        custom: data.whitelist.custom || []
      }
    });
  }
}
