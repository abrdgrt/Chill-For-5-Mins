/**
 * Focus Break - Background Service Worker
 * Handles active tab tracking and per-site time management
 * FIXED: Timer logic, bypass handling, and immediate blocking
 */

import {
    getSettings,
    saveSettings,
    getState,
    saveState,
    getWhitelistConfig,
    addCustomSite,
    removeCustomSite,
    toggleDefaultSite,
    isDomainInWhitelist,
    getMatchingDomain,
    resetToDefaults,
    normalizeDomain,
    getSiteTime,
    addSiteTime,
    getSharedTime,
    addSharedTime,
    checkSiteTimeRemaining,
    resetAllSiteTime,
    updateSiteTimeData, // Keep for bypass
    saveSessionState,
    getSessionState,
    clearSessionState,
    DEFAULT_SETTINGS
} from '../utils/storage.js';

// Tracking state (in-memory)
let activeTracking = {
    domain: null,
    startTime: null,
    isActive: false,
    intervalId: null,
    checkIntervalId: null  // Separate interval for checking expiry
};

const ALARM_BADGE_UPDATE = 'badgeUpdate';

/**
 * Initialize extension on install
 */
chrome.runtime.onInstalled.addListener(async (details) => {
    if (details.reason === 'install') {
        console.log('Focus Break installed');
        await initializeExtension();
    }
});

async function initializeExtension() {
    await getSettings();
    await getState();
    await getWhitelistConfig();
    await chrome.alarms.create(ALARM_BADGE_UPDATE, { periodInMinutes: 0.5 });

    // Attempt to restore tracking state if service worker restarted efficiently
    await restoreTrackingState();
}

/**
 * Restore tracking state from session storage
 * (Handles Service Worker restarts)
 */
async function restoreTrackingState() {
    try {
        // Check if extension is enabled first
        const settings = await getSettings();
        if (!settings.enabled) {
            await clearSessionState();
            return;
        }

        const session = await getSessionState();
        if (session && session.isActive && session.domain) {
            console.log('Restoring tracking session for:', session.domain);

            // Calculate elapsed time while we were "asleep"
            const now = Date.now();
            const elapsed = now - session.lastUpdate;

            // Only resume if it hasn't been too long (e.g., < 5 mins)
            // If it's been hours, user probably just closed the browser and came back
            if (elapsed < 5 * 60 * 1000) {
                // Credit the elapsed time?
                // Debateable: If the browser was closed, we shouldn't count it.
                // If the SW just died but browser was open, we SHOULD count it.
                // For now, let's just resume tracking without adding "offline" time
                // to avoid punishing user for browser crashes/closure.

                await startTracking(session.domain);
            } else {
                await clearSessionState();
            }
        }
    } catch (e) {
        console.error('Failed to restore state:', e);
    }
}


// =============================================
// ACTIVE TAB TRACKING
// =============================================

chrome.tabs.onActivated.addListener(async (activeInfo) => {
    try {
        const tab = await chrome.tabs.get(activeInfo.tabId);
        await handleTabChange(tab);
    } catch (e) {
        console.log('Tab activation error:', e);
    }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    if (changeInfo.url && tab.active) {
        await handleTabChange(tab);
    }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) {
        await pauseTracking();
    } else {
        try {
            const [tab] = await chrome.tabs.query({ active: true, windowId });
            if (tab) {
                await handleTabChange(tab);
            }
        } catch (e) {
            console.log('Window focus error:', e);
        }
    }
});

/**
 * Handle tab changes
 */
async function handleTabChange(tab) {
    const settings = await getSettings();

    if (!settings.enabled) {
        await stopTracking();  // Fully clear state when disabled
        await updateBadge(null);  // Show OFF badge
        return;
    }

    if (!tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://')) {
        await pauseTracking();
        await updateBadge(null);
        return;
    }

    const matchedDomain = await getMatchingDomain(tab.url);

    if (matchedDomain) {
        const timeStatus = await checkSiteTimeRemaining(matchedDomain);

        if (timeStatus.hasTime) {
            await startTracking(matchedDomain);
        } else {
            // Out of time - show overlay immediately
            await pauseTracking();
            await notifyTab(tab.id, {
                type: 'SHOW_BLOCK',
                domain: matchedDomain,
                ...timeStatus
            });
        }

        await updateBadge(matchedDomain);
    } else {
        await pauseTracking();
        await updateBadge(null);
    }
}

/**
 * Start tracking time for a domain
 */
async function startTracking(domain) {
    // If already tracking same domain, continue
    if (activeTracking.domain === domain && activeTracking.isActive) {
        return;
    }

    // Save any pending time for previous domain
    await flushTrackingTime();

    activeTracking.domain = domain;
    activeTracking.startTime = Date.now();
    activeTracking.isActive = true;

    // SAFETY: Clear any existing intervals to prevent orphans
    // This handles race conditions where multiple startTracking calls overlap
    if (activeTracking.intervalId) {
        clearInterval(activeTracking.intervalId);
        activeTracking.intervalId = null;
    }
    if (activeTracking.checkIntervalId) {
        clearInterval(activeTracking.checkIntervalId);
        activeTracking.checkIntervalId = null;
    }

    // Save initial session state
    await saveSessionState({
        domain: domain,
        isActive: true,
        startTime: activeTracking.startTime,
        lastUpdate: Date.now()
    });

    // Interval to save time (every 1 second for accuracy)
    activeTracking.intervalId = setInterval(async () => {
        // Check if extension is still enabled
        const flushSettings = await getSettings();
        if (!flushSettings.enabled) {
            await stopTracking();
            return;
        }

        await flushTrackingTime();
        // Update session state "heartbeat"
        if (activeTracking.isActive) {
            await saveSessionState({
                domain: activeTracking.domain,
                isActive: true,
                startTime: activeTracking.startTime,
                lastUpdate: Date.now()
            });
        }
    }, 1000);

    // Interval to check expiry (every 500ms for responsiveness)
    activeTracking.checkIntervalId = setInterval(async () => {
        // CRITICAL: Check if extension is still enabled
        const settings = await getSettings();
        if (!settings.enabled) {
            await stopTracking();  // Use stopTracking to fully clear
            return;
        }

        if (activeTracking.domain && activeTracking.isActive) {
            const timeStatus = await checkSiteTimeRemaining(activeTracking.domain);
            if (!timeStatus.hasTime) {
                const expiredDomain = activeTracking.domain;
                await pauseTracking();
                await notifyAllTabs({
                    type: 'SHOW_BLOCK',
                    domain: expiredDomain,
                    ...timeStatus
                });
            }
        }
    }, 500);

    console.log('Started tracking:', domain);
}

/**
 * Pause tracking (save time and stop intervals)
 */
async function pauseTracking() {
    await flushTrackingTime();

    if (activeTracking.intervalId) {
        clearInterval(activeTracking.intervalId);
        activeTracking.intervalId = null;
    }
    if (activeTracking.checkIntervalId) {
        clearInterval(activeTracking.checkIntervalId);
        activeTracking.checkIntervalId = null;
    }

    activeTracking.isActive = false;
    activeTracking.startTime = null;
    // Keep domain for reference when just pausing (e.g., switching tabs)

    // Clear session state
    await clearSessionState();
}

/**
 * Fully stop tracking - clears everything including domain
 * Use when extension is disabled
 */
async function stopTracking() {
    await pauseTracking();
    activeTracking.domain = null;
}

/**
 * Flush accumulated tracking time to storage
 */
async function flushTrackingTime() {
    if (!activeTracking.domain || !activeTracking.startTime || !activeTracking.isActive) {
        return;
    }

    const now = Date.now();
    const elapsed = now - activeTracking.startTime;
    activeTracking.startTime = now;

    if (elapsed > 0 && elapsed < 30000) { // Safety cap for huge jumps
        const settings = await getSettings();

        if (settings.timeMode === 'shared') {
            await addSharedTime(elapsed);
        } else {
            await addSiteTime(activeTracking.domain, elapsed);
        }
    }
}

/**
 * Handle visibility change from content script
 */
async function handleVisibilityChange(visible, tabUrl) {
    // CRITICAL: Check if extension is enabled first
    const settings = await getSettings();
    if (!settings.enabled) {
        await stopTracking();  // Fully clear state when disabled
        await updateBadge(null);  // Show OFF badge
        return;
    }

    if (visible) {
        const matchedDomain = await getMatchingDomain(tabUrl);
        if (matchedDomain) {
            const timeStatus = await checkSiteTimeRemaining(matchedDomain);
            if (timeStatus.hasTime) {
                await startTracking(matchedDomain);
            }
        }
    } else {
        await pauseTracking();
    }
}

// =============================================
// SITE CHECKING
// =============================================

async function checkSite(url) {
    const settings = await getSettings();

    if (!settings.enabled) {
        return { blocked: false, reason: 'disabled' };
    }

    const matchedDomain = await getMatchingDomain(url);

    if (!matchedDomain) {
        return { blocked: false, reason: 'not_in_whitelist' };
    }

    const timeStatus = await checkSiteTimeRemaining(matchedDomain);

    if (timeStatus.hasTime) {
        return {
            blocked: false,
            reason: 'has_time',
            domain: matchedDomain,
            ...timeStatus
        };
    }

    return {
        blocked: true,
        reason: 'out_of_time',
        domain: matchedDomain,
        ...timeStatus
    };
}

async function getStatus() {
    const settings = await getSettings();
    const whitelist = await getWhitelistConfig();

    let currentDomain = null;
    let currentTimeStatus = null;

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.url) {
            currentDomain = await getMatchingDomain(tab.url);
            if (currentDomain) {
                currentTimeStatus = await checkSiteTimeRemaining(currentDomain);
            }
        }
    } catch (e) { }

    return {
        settings,
        whitelist,
        currentDomain,
        currentTimeStatus,
        isTracking: activeTracking.isActive,
        trackingDomain: activeTracking.domain
    };
}

// =============================================
// BADGE & NOTIFICATIONS
// =============================================

async function updateBadge(domain) {
    try {
        const settings = await getSettings();

        if (!settings.enabled) {
            await chrome.action.setBadgeText({ text: 'OFF' });
            await chrome.action.setBadgeBackgroundColor({ color: '#6b7280' });
            return;
        }

        if (!domain) {
            await chrome.action.setBadgeText({ text: '' });
            return;
        }

        const timeStatus = await checkSiteTimeRemaining(domain);
        const remainingSec = Math.ceil(timeStatus.remainingMs / 1000);

        if (remainingSec <= 0) {
            await chrome.action.setBadgeText({ text: '0' });
            await chrome.action.setBadgeBackgroundColor({ color: '#f87171' });
        } else if (remainingSec < 60) {
            await chrome.action.setBadgeText({ text: `${remainingSec}s` });
            await chrome.action.setBadgeBackgroundColor({ color: '#fbbf24' });
        } else {
            const remainingMin = Math.ceil(remainingSec / 60);
            await chrome.action.setBadgeText({ text: `${remainingMin}m` });
            await chrome.action.setBadgeBackgroundColor({ color: '#4ade80' });
        }
    } catch (e) {
        console.error('Badge update error:', e);
    }
}

async function notifyAllTabs(message) {
    try {
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
            if (tab.id && !tab.url?.startsWith('chrome://')) {
                await notifyTab(tab.id, message);
            }
        }
    } catch (e) {
        console.error('Error notifying tabs:', e);
    }
}

async function notifyTab(tabId, message) {
    try {
        await chrome.tabs.sendMessage(tabId, message);
    } catch (e) { }
}

// =============================================
// ALARM HANDLERS
// =============================================

chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === ALARM_BADGE_UPDATE) {
        // Check if extension is enabled
        const settings = await getSettings();
        if (!settings.enabled) {
            return;  // Do nothing if disabled
        }

        if (activeTracking.domain && activeTracking.isActive) {
            await updateBadge(activeTracking.domain);
        } else {
            // Maybe verify session state?
            // If we should be tracking but aren't, restore
            const session = await getSessionState();
            if (session && session.isActive && !activeTracking.isActive) {
                await restoreTrackingState();
            }
        }
    }
});

// =============================================
// MESSAGE HANDLERS
// =============================================

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    (async () => {
        try {
            let response;

            switch (message.type) {
                case 'GET_STATUS':
                    response = await getStatus();
                    break;

                case 'GET_SETTINGS':
                    response = await getSettings();
                    break;

                case 'CHECK_SITE':
                    response = await checkSite(message.url);
                    break;

                case 'VISIBILITY_CHANGE':
                    await handleVisibilityChange(message.visible, message.url);
                    response = { success: true };
                    break;

                case 'UPDATE_SETTINGS':
                    const currentSettings = await getSettings();
                    const newSettings = { ...currentSettings, ...message.settings };
                    await saveSettings(newSettings);

                    let sentDisabledMessage = false;

                    // 1. Handle Enable/Disable specifically
                    if (message.settings.hasOwnProperty('enabled')) {
                        if (!message.settings.enabled) {
                            // User turned OFF extension: Stop everything completely
                            console.log('Extension disabled by user. Stopping tracking.');
                            await stopTracking();  // Use stopTracking to fully clear state
                            await updateBadge(null);
                            // Explicitly tell all tabs to hide overlay and clear state
                            await notifyAllTabs({ type: 'EXTENSION_DISABLED' });
                            sentDisabledMessage = true;
                        } else {
                            // User turned ON extension: Resume tracking if active tab is matched
                            console.log('Extension enabled by user. Resuming...');
                            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                            if (tab && tab.url) {
                                await handleTabChange(tab);
                            }
                        }
                    }

                    // 2. Handle specific setting changes that affect active tracking
                    if (message.settings.breakDuration || message.settings.timeMode) {
                        // Restart tracking to apply new limits/modes
                        if (activeTracking.isActive && activeTracking.domain) {
                            const domain = activeTracking.domain;
                            await pauseTracking();
                            await startTracking(domain);
                        }
                    }

                    // Notify all tabs that settings changed (skip if we already sent EXTENSION_DISABLED)
                    if (!sentDisabledMessage) {
                        await notifyAllTabs({ type: 'SETTINGS_CHANGED' });
                    }

                    response = { success: true };
                    break;

                case 'ADD_SITE':
                    response = { success: await addCustomSite(message.domain) };
                    break;

                case 'REMOVE_SITE':
                    response = { success: await removeCustomSite(message.domain) };
                    break;

                case 'TOGGLE_DEFAULT_SITE':
                    await toggleDefaultSite(message.domain, message.enabled);
                    response = { success: true };
                    break;

                case 'RESET_TO_DEFAULTS':
                    await resetToDefaults();
                    await resetAllSiteTime();
                    response = { success: true };
                    break;

                case 'GET_WHITELIST':
                    response = await getWhitelistConfig();
                    break;

                case 'RESET_SITE_TIME':
                    await resetAllSiteTime();
                    response = { success: true };
                    break;

                case 'GET_SITE_TIME':
                    response = await checkSiteTimeRemaining(message.domain);
                    break;

                // BYPASS_COMPLETE: Reset site's time completely and restart tracking
                case 'BYPASS_COMPLETE':
                    const bypassSettings = await getSettings();
                    const bypassDomain = message.domain;

                    // Check if extension is still enabled
                    if (!bypassSettings.enabled) {
                        response = { success: false, message: 'Extension is disabled' };
                        break;
                    }

                    // Reset the site's time to 0 (full time available again)
                    if (bypassSettings.timeMode === 'shared') {
                        const shared = await getSharedTime();
                        shared.usedMs = 0;
                        await chrome.storage.local.set({ sharedTime: shared });
                    } else {
                        const siteData = await getSiteTime(bypassDomain);
                        siteData.usedMs = 0;
                        await updateSiteTimeData(bypassDomain, siteData);
                    }

                    // Restart tracking for this domain
                    await startTracking(bypassDomain);

                    response = { success: true, message: 'Timer reset and tracking resumed' };
                    break;

                default:
                    response = { error: 'Unknown message type' };
            }

            sendResponse(response);
        } catch (error) {
            console.error('Message handler error:', error);
            sendResponse({ error: error.message });
        }
    })();

    return true;
});

// =============================================
// STARTUP
// =============================================

chrome.runtime.onStartup.addListener(async () => {
    await initializeExtension();
});

console.log('Focus Break service worker loaded (v3 - persistence fix)');
