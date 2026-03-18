/**
 * Focus Break - Options Page Script
 * Handles full settings management
 */

// DOM Elements
const breakDurationInputs = document.querySelectorAll('input[name="breakDuration"]');
const intervalDurationInputs = document.querySelectorAll('input[name="intervalDuration"]');
const modeSelect = document.getElementById('mode');
const timeModeSelect = document.getElementById('timeMode');
const debugModeToggle = document.getElementById('debugMode');
const defaultSitesContainer = document.getElementById('defaultSites');
const customSitesContainer = document.getElementById('customSites');
const emptyCustomMessage = document.getElementById('emptyCustom');
const newSiteInput = document.getElementById('newSiteInput');
const addSiteBtn = document.getElementById('addSiteBtn');
const exportBtn = document.getElementById('exportBtn');
const importBtn = document.getElementById('importBtn');
const importFile = document.getElementById('importFile');
const resetBtn = document.getElementById('resetBtn');

/**
 * Initialize options page
 */
async function init() {
    await loadSettings();
    await loadWhitelist();
    setupEventListeners();
}

/**
 * Load and display current settings
 */
async function loadSettings() {
    const settings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });

    // Set break duration
    breakDurationInputs.forEach(input => {
        input.checked = parseInt(input.value) === settings.breakDuration;
    });

    // Set interval duration
    intervalDurationInputs.forEach(input => {
        input.checked = parseInt(input.value) === settings.intervalDuration;
    });

    // Set mode
    modeSelect.value = settings.mode;

    // Set time mode
    if (timeModeSelect) {
        timeModeSelect.value = settings.timeMode || 'individual';
    }

    // Set debug mode
    debugModeToggle.checked = settings.debugMode || false;
}

/**
 * Load and display whitelist
 */
async function loadWhitelist() {
    const whitelist = await chrome.runtime.sendMessage({ type: 'GET_WHITELIST' });

    renderDefaultSites(whitelist.default, whitelist.defaultEnabled);
    renderCustomSites(whitelist.custom);
}

/**
 * Render default sites grid
 */
function renderDefaultSites(sites, enabledState) {
    defaultSitesContainer.innerHTML = sites.map(site => `
    <label class="site-toggle">
      <input type="checkbox" data-site="${site}" ${enabledState[site] !== false ? 'checked' : ''}>
      <span class="site-toggle-check"></span>
      <span class="site-toggle-label">${site}</span>
    </label>
  `).join('');

    // Add event listeners
    defaultSitesContainer.querySelectorAll('input').forEach(input => {
        input.addEventListener('change', async () => {
            await chrome.runtime.sendMessage({
                type: 'TOGGLE_DEFAULT_SITE',
                domain: input.dataset.site,
                enabled: input.checked
            });
        });
    });
}

/**
 * Render custom sites list
 */
function renderCustomSites(sites) {
    if (sites.length === 0) {
        customSitesContainer.innerHTML = '';
        emptyCustomMessage.style.display = 'block';
        return;
    }

    emptyCustomMessage.style.display = 'none';
    customSitesContainer.innerHTML = sites.map(site => `
    <div class="site-item">
      <span class="site-item-domain">${site}</span>
      <button class="site-item-remove" data-site="${site}" title="Remove site">✕</button>
    </div>
  `).join('');

    // Add event listeners for remove buttons
    customSitesContainer.querySelectorAll('.site-item-remove').forEach(btn => {
        btn.addEventListener('click', async () => {
            await chrome.runtime.sendMessage({
                type: 'REMOVE_SITE',
                domain: btn.dataset.site
            });
            await loadWhitelist();
        });
    });
}

/**
 * Update a setting
 */
async function updateSetting(key, value) {
    await chrome.runtime.sendMessage({
        type: 'UPDATE_SETTINGS',
        settings: { [key]: value }
    });
}

/**
 * Add a new custom site
 */
async function addCustomSite() {
    const domain = newSiteInput.value.trim();

    if (!domain) {
        newSiteInput.focus();
        return;
    }

    const result = await chrome.runtime.sendMessage({
        type: 'ADD_SITE',
        domain: domain
    });

    if (result.success) {
        newSiteInput.value = '';
        await loadWhitelist();
    } else {
        alert('Invalid domain or already added');
    }
}

/**
 * Export settings to JSON file
 */
async function exportSettings() {
    const settings = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    const whitelist = await chrome.runtime.sendMessage({ type: 'GET_WHITELIST' });

    const data = { settings, whitelist };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = 'focus-break-settings.json';
    a.click();

    URL.revokeObjectURL(url);
}

/**
 * Import settings from JSON file
 */
function importSettings() {
    importFile.click();
}

/**
 * Handle file import
 */
async function handleFileImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    try {
        const text = await file.text();
        const data = JSON.parse(text);

        if (data.settings) {
            await chrome.runtime.sendMessage({
                type: 'UPDATE_SETTINGS',
                settings: data.settings
            });
        }

        // Note: Full whitelist import would need additional message handling
        // For now, just reload to show any changes
        await loadSettings();
        await loadWhitelist();

        alert('Settings imported successfully!');
    } catch (error) {
        alert('Failed to import settings. Please check the file format.');
        console.error('Import error:', error);
    }

    // Reset file input
    event.target.value = '';
}

/**
 * Reset all settings to defaults
 */
async function resetToDefaults() {
    if (!confirm('Are you sure you want to reset all settings to defaults? This cannot be undone.')) {
        return;
    }

    await chrome.runtime.sendMessage({ type: 'RESET_TO_DEFAULTS' });
    await loadSettings();
    await loadWhitelist();

    alert('Settings reset to defaults!');
}

/**
 * Setup event listeners
 */
function setupEventListeners() {
    // Break duration
    breakDurationInputs.forEach(input => {
        input.addEventListener('change', () => {
            updateSetting('breakDuration', parseInt(input.value));
        });
    });

    // Interval duration
    intervalDurationInputs.forEach(input => {
        input.addEventListener('change', () => {
            updateSetting('intervalDuration', parseInt(input.value));
        });
    });

    // Mode
    modeSelect.addEventListener('change', () => {
        updateSetting('mode', modeSelect.value);
    });

    // Time mode
    if (timeModeSelect) {
        timeModeSelect.addEventListener('change', () => {
            updateSetting('timeMode', timeModeSelect.value);
        });
    }

    // Debug mode
    debugModeToggle.addEventListener('change', () => {
        updateSetting('debugMode', debugModeToggle.checked);
    });

    // Add site
    addSiteBtn.addEventListener('click', addCustomSite);
    newSiteInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            addCustomSite();
        }
    });

    // Export/Import/Reset
    exportBtn.addEventListener('click', exportSettings);
    importBtn.addEventListener('click', importSettings);
    importFile.addEventListener('change', handleFileImport);
    resetBtn.addEventListener('click', resetToDefaults);
}

// Initialize on load
document.addEventListener('DOMContentLoaded', init);
