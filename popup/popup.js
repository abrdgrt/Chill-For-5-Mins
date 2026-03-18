/**
 * Chill for 5 mins - Popup Script
 * Per-site time tracking with reset timer and unlock button
 */

// DOM Elements
const siteSection = document.getElementById('siteSection');
const noSiteSection = document.getElementById('noSiteSection');
const siteName = document.getElementById('siteName');
const siteStatus = document.getElementById('siteStatus');
const progressBar = document.getElementById('progressBar');
const timeRemaining = document.getElementById('timeRemaining');
const resetTimer = document.getElementById('resetTimer');
const resetValue = document.getElementById('resetValue');
const unlockBtn = document.getElementById('unlockBtn');
const breakDurationToggle = document.getElementById('breakDurationToggle');
const intervalToggle = document.getElementById('intervalToggle');
const timeModeToggle = document.getElementById('timeModeToggle');
const enabledToggle = document.getElementById('enabledToggle');
const settingsBtn = document.getElementById('settingsBtn');
const quickAdd = document.getElementById('quickAdd');
const addSiteBtn = document.getElementById('addSiteBtn');
const currentDomainSpan = document.getElementById('currentDomain');

let currentStatus = null;
let updateInterval = null;
let localTimerInterval = null;

// Local tracking for smooth updates
let localState = {
    domain: null,
    remainingMs: 0,
    limitMs: 0,
    resetTimeMs: 0,
    isTracking: false,
    lastUpdate: 0
};

/**
 * Initialize popup
 */
async function init() {
    await loadStatus();
    startLocalTimer();
    startSyncLoop();
    setupEventListeners();
}

/**
 * Load current status from background
 */
async function loadStatus() {
    try {
        currentStatus = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
        updateUI();

        // Update local state for smooth countdown
        if (currentStatus.currentDomain && currentStatus.currentTimeStatus) {
            localState.domain = currentStatus.currentDomain;
            localState.remainingMs = currentStatus.currentTimeStatus.remainingMs;
            localState.limitMs = currentStatus.currentTimeStatus.limitMs;
            localState.resetTimeMs = currentStatus.currentTimeStatus.resetTimeMs || 0;
            localState.isTracking = currentStatus.isTracking;
            localState.lastUpdate = Date.now();
        }
    } catch (error) {
        console.error('Failed to load status:', error);
    }
}

/**
 * Update UI based on status
 */
function updateUI() {
    if (!currentStatus) return;

    const { settings, currentDomain, currentTimeStatus, isTracking } = currentStatus;

    // Update toggles
    enabledToggle.checked = settings.enabled;
    updateToggleGroup(breakDurationToggle, settings.breakDuration.toString());
    updateToggleGroup(intervalToggle, settings.intervalDuration.toString());
    updateToggleGroup(timeModeToggle, settings.timeMode || 'individual');

    if (!settings.enabled) {
        showNoSite('Extension disabled');
        return;
    }

    if (currentDomain && currentTimeStatus) {
        showSiteInfo(currentDomain, currentTimeStatus, isTracking);
        checkQuickAdd(currentDomain);
    } else {
        showNoSite('Visit a tracked site');
    }
}

/**
 * Show site time info
 */
function showSiteInfo(domain, timeStatus, isTracking) {
    siteSection.style.display = 'block';
    noSiteSection.style.display = 'none';

    siteName.textContent = domain;
    siteStatus.textContent = isTracking ? '● Tracking active' : 'Paused';
    siteStatus.className = isTracking ? 'site-status tracking' : 'site-status';

    updateTimerDisplay(timeStatus.remainingMs, timeStatus.limitMs, timeStatus.resetTimeMs);
}

/**
 * Update timer display with given values
 */
function updateTimerDisplay(remainingMs, limitMs, resetTimeMs) {
    const percentage = Math.max(0, (remainingMs / limitMs) * 100);
    const isExpired = remainingMs <= 0;

    // Update progress bar
    progressBar.style.width = `${percentage}%`;
    progressBar.className = 'progress-bar';
    if (percentage <= 20) progressBar.classList.add('low');
    if (isExpired) progressBar.classList.add('empty');

    // Update time display
    timeRemaining.textContent = formatTime(remainingMs);
    timeRemaining.className = 'time-remaining';
    if (percentage <= 20) timeRemaining.classList.add('low');
    if (percentage > 80) timeRemaining.classList.add('ready');

    // Show/hide reset timer (always show when there's reset time)
    if (resetTimeMs > 0) {
        resetTimer.style.display = 'flex';
        resetValue.textContent = formatTime(resetTimeMs);
    } else {
        resetTimer.style.display = 'none';
    }

    // Show/hide unlock button (show when time is expired)
    if (isExpired && localState.domain) {
        unlockBtn.style.display = 'block';
    } else {
        unlockBtn.style.display = 'none';
    }
}

/**
 * Show no site message
 */
function showNoSite(message) {
    siteSection.style.display = 'none';
    noSiteSection.style.display = 'block';
    noSiteSection.querySelector('.no-site-text').textContent = message;
    if (quickAdd) quickAdd.style.display = 'none';
}

/**
 * Check if quick add should be shown
 */
async function checkQuickAdd(currentDomain) {
    if (!currentStatus?.whitelist || !quickAdd) {
        if (quickAdd) quickAdd.style.display = 'none';
        return;
    }

    const { default: defaultList, custom } = currentStatus.whitelist;
    const isInDefault = defaultList.includes(currentDomain);
    const isInCustom = custom.includes(currentDomain);

    if (!isInDefault && !isInCustom) {
        currentDomainSpan.textContent = currentDomain;
        quickAdd.style.display = 'block';
    } else {
        quickAdd.style.display = 'none';
    }
}

/**
 * Format milliseconds to MM:SS
 */
function formatTime(ms) {
    if (!ms || ms <= 0) return '0:00';

    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Update toggle group
 */
function updateToggleGroup(container, value) {
    if (!container) return;
    container.querySelectorAll('.toggle-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === value);
    });
}

/**
 * Start local timer for smooth countdown (every 100ms)
 */
function startLocalTimer() {
    if (localTimerInterval) clearInterval(localTimerInterval);

    localTimerInterval = setInterval(() => {
        if (!localState.domain) return;

        // Calculate elapsed time since last background sync
        const elapsed = Date.now() - localState.lastUpdate;

        // Calculate current remaining (only decrement if actively tracking)
        let currentRemaining = localState.remainingMs;
        if (localState.isTracking) {
            currentRemaining = Math.max(0, localState.remainingMs - elapsed);
        }

        // Reset timer always counts (it's wall-clock time based)
        const currentReset = Math.max(0, localState.resetTimeMs - elapsed);

        // Update display
        updateTimerDisplay(currentRemaining, localState.limitMs, currentReset);
    }, 100);
}

/**
 * Sync with background every 2 seconds
 */
function startSyncLoop() {
    if (updateInterval) clearInterval(updateInterval);

    updateInterval = setInterval(async () => {
        await loadStatus();
    }, 2000);
}

/**
 * Handle unlock button click - open the site to show challenge
 */
async function handleUnlock() {
    if (!localState.domain) return;

    // Get active tab and reload it to show the challenge overlay
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            // Reload the tab to trigger the blocker overlay
            await chrome.tabs.reload(tab.id);
            // Close popup
            window.close();
        }
    } catch (error) {
        console.error('Failed to unlock:', error);
    }
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
    // Duration toggle
    breakDurationToggle?.addEventListener('click', async (e) => {
        if (e.target.classList.contains('toggle-btn')) {
            await updateSetting('breakDuration', parseInt(e.target.dataset.value));
            updateToggleGroup(breakDurationToggle, e.target.dataset.value);
        }
    });

    // Interval toggle
    intervalToggle?.addEventListener('click', async (e) => {
        if (e.target.classList.contains('toggle-btn')) {
            await updateSetting('intervalDuration', parseInt(e.target.dataset.value));
            updateToggleGroup(intervalToggle, e.target.dataset.value);
        }
    });

    // Time mode toggle
    timeModeToggle?.addEventListener('click', async (e) => {
        if (e.target.classList.contains('toggle-btn')) {
            await updateSetting('timeMode', e.target.dataset.value);
            updateToggleGroup(timeModeToggle, e.target.dataset.value);
        }
    });

    // Enabled toggle
    enabledToggle?.addEventListener('change', async () => {
        await updateSetting('enabled', enabledToggle.checked);
        await loadStatus();
    });

    // Settings button
    settingsBtn?.addEventListener('click', () => {
        chrome.runtime.openOptionsPage();
    });

    // Unlock button
    unlockBtn?.addEventListener('click', handleUnlock);

    // Add site button
    addSiteBtn?.addEventListener('click', async () => {
        const domain = currentDomainSpan?.textContent;
        if (domain) {
            const result = await chrome.runtime.sendMessage({
                type: 'ADD_SITE',
                domain: domain
            });
            if (result.success) {
                if (quickAdd) quickAdd.style.display = 'none';
                await loadStatus();
            }
        }
    });
}

/**
 * Update setting
 */
async function updateSetting(key, value) {
    await chrome.runtime.sendMessage({
        type: 'UPDATE_SETTINGS',
        settings: { [key]: value }
    });
}

// Initialize on load
document.addEventListener('DOMContentLoaded', init);
