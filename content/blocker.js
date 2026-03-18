/**
 * Chill for 5 mins - Content Script (Blocker)
 * Per-site time tracking with typing challenge and LIVE countdown
 */

// State
let overlayElement = null;
let overlayInterval = null;  // For live reset countdown
let currentDomain = null;
let currentSiteInfo = null;  // Store site info for live updates
let messageListenerAdded = false;

/**
 * Initialize content script
 */
async function init() {
    const protocol = window.location.protocol;
    const skipProtocols = ['chrome:', 'chrome-extension:', 'about:', 'edge:', 'moz-extension:', 'file:', 'data:', 'blob:'];

    if (skipProtocols.includes(protocol)) {
        return;
    }

    // Check initial site status
    await checkAndBlock();

    // Listen for visibility changes
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Listen for messages from background (prevent duplicates)
    if (!messageListenerAdded) {
        chrome.runtime.onMessage.addListener(handleMessage);
        messageListenerAdded = true;
    }
}

/**
 * Check if extension context is still valid
 */
function isExtensionValid() {
    try {
        return chrome.runtime && !!chrome.runtime.id;
    } catch (e) {
        return false;
    }
}

/**
 * Safely send message to background (handles extension reload)
 */
async function safeSendMessage(message) {
    if (!isExtensionValid()) {
        console.log('Chill for 5: Extension was reloaded, please refresh the page');
        return null;
    }
    try {
        return await chrome.runtime.sendMessage(message);
    } catch (e) {
        if (e.message?.includes('Extension context invalidated')) {
            console.log('Chill for 5: Extension was reloaded, please refresh the page');
            return null;
        }
        throw e;
    }
}

/**
 * Handle visibility changes - notify background
 */
function handleVisibilityChange() {
    if (!isExtensionValid()) return;

    const visible = document.visibilityState === 'visible';

    safeSendMessage({
        type: 'VISIBILITY_CHANGE',
        visible: visible,
        url: window.location.href
    });

    // If becoming visible, re-check blocking status
    if (visible) {
        checkAndBlock();
    }
}

/**
 * Check if current site is blocked
 */
async function checkAndBlock() {
    if (!isExtensionValid()) return;

    try {
        const response = await safeSendMessage({
            type: 'CHECK_SITE',
            url: window.location.href
        });

        if (!response) return;

        // If extension is disabled, clear state and hide overlay
        if (response.reason === 'disabled') {
            currentDomain = null;
            currentSiteInfo = null;
            hideOverlay();
            return;
        }

        currentDomain = response.domain;
        currentSiteInfo = response;

        if (response.blocked) {
            showOverlay(response);
        } else {
            hideOverlay();
        }
    } catch (error) {
        console.log('Chill for 5: extension not ready');
    }
}

/**
 * Handle messages from background
 */
function handleMessage(message, sender, sendResponse) {
    switch (message.type) {
        case 'SHOW_BLOCK':
            currentDomain = message.domain;
            currentSiteInfo = message;
            showOverlay(message);
            sendResponse({ success: true });
            break;

        case 'TIME_EXPIRED':
            checkAndBlock();
            sendResponse({ success: true });
            break;

        case 'HIDE_OVERLAY':
            hideOverlay();
            sendResponse({ success: true });
            break;

        case 'SETTINGS_CHANGED':
            // Re-check when settings change
            // checkAndBlock will hide overlay if extension is disabled
            checkAndBlock();
            sendResponse({ success: true });
            break;

        case 'EXTENSION_DISABLED':
            // Explicit message to hide overlay and clear state
            currentDomain = null;
            currentSiteInfo = null;
            hideOverlay();
            sendResponse({ success: true });
            break;
    }
    return true;
}

/**
 * Show the blocking overlay with LIVE countdown
 */
function showOverlay(siteInfo) {
    if (overlayElement) {
        updateOverlayContent(siteInfo);
        return;
    }

    currentSiteInfo = siteInfo;

    overlayElement = document.createElement('div');
    overlayElement.id = 'focus-break-overlay';
    overlayElement.innerHTML = createOverlayHTML(siteInfo);

    document.documentElement.appendChild(overlayElement);

    // Setup challenge
    generateNewChallenge();

    // Event listeners
    const input = document.getElementById('fb-challenge-input');
    const newBtn = document.getElementById('fb-challenge-new');

    if (input) input.addEventListener('input', checkChallengeInput);
    if (newBtn) newBtn.addEventListener('click', generateNewChallenge);

    // START LIVE COUNTDOWN - update every second
    startOverlayCountdown();
}

/**
 * Create overlay HTML
 */
function createOverlayHTML(siteInfo) {
    return `
    <div class="fb-backdrop"></div>
    <div class="fb-content">
      <div class="fb-emoji">⏱️</div>
      <h1 class="fb-title">Chill Time's Up!</h1>
      <p class="fb-message">You've used your time on <strong>${siteInfo.domain || currentDomain}</strong></p>
      
      <div class="fb-timer-container">
        <div class="fb-used-time">
          <span class="fb-time-value" id="fb-used-value">${formatTime(siteInfo.usedMs || 0)}</span>
          <span class="fb-time-label">used of ${formatTime(siteInfo.limitMs || 0)}</span>
        </div>
        <div class="fb-reset-time">
          <span class="fb-reset-value" id="fb-reset-value">⏳ ${formatTime(siteInfo.resetTimeMs || 0)}</span>
          <span class="fb-time-label">until timer resets</span>
        </div>
      </div>
      
      <div class="fb-challenge-section" id="fb-challenge-section">
        <p class="fb-challenge-intro">Need more chill time? Complete this challenge:</p>
        <div class="fb-challenge-box" id="fb-challenge-box"></div>
        <input type="text" class="fb-challenge-input" id="fb-challenge-input" 
               placeholder="Type the challenge here..." autocomplete="off" spellcheck="false">
        <div class="fb-challenge-status" id="fb-challenge-status"></div>
        <button class="fb-challenge-new" id="fb-challenge-new">New Challenge</button>
      </div>
      
      <p class="fb-footer">Complete the challenge or wait for timer reset.</p>
    </div>
  `;
}

/**
 * Start live countdown on overlay
 */
function startOverlayCountdown() {
    // Clear any existing interval
    if (overlayInterval) {
        clearInterval(overlayInterval);
    }

    // Store the start time and initial values
    const startTime = Date.now();
    const initialResetMs = currentSiteInfo?.resetTimeMs || 0;

    overlayInterval = setInterval(async () => {
        // Calculate elapsed time since overlay shown
        const elapsed = Date.now() - startTime;
        const newResetMs = Math.max(0, initialResetMs - elapsed);

        // Update reset countdown display
        const resetEl = document.getElementById('fb-reset-value');
        if (resetEl) {
            resetEl.textContent = `⏳ ${formatTime(newResetMs)}`;
        }

        // If reset time has passed, re-check blocking status
        if (newResetMs <= 0) {
            clearInterval(overlayInterval);
            overlayInterval = null;

            // Wait a moment then check - timer should have reset
            setTimeout(async () => {
                await checkAndBlock();
            }, 500);
        }
    }, 1000);
}

/**
 * Update overlay content
 */
function updateOverlayContent(siteInfo) {
    currentSiteInfo = siteInfo;

    const usedEl = document.getElementById('fb-used-value');
    const resetEl = document.getElementById('fb-reset-value');

    if (usedEl) {
        usedEl.textContent = formatTime(siteInfo.usedMs || 0);
    }
    if (resetEl) {
        resetEl.textContent = `⏳ ${formatTime(siteInfo.resetTimeMs || 0)}`;
    }

    // Restart countdown with new values
    startOverlayCountdown();
}

/**
 * Generate a new typing challenge
 */
let currentChallenge = { display: '', answer: '' };

function generateNewChallenge() {
    const parts = [];
    const answerParts = [];

    const challenges = [
        () => {
            const letter = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
            const count = Math.floor(Math.random() * 3) + 2;
            parts.push(`uppercase "${letter}" × ${count}`);
            answerParts.push(letter.repeat(count));
        },
        () => {
            const letter = 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)];
            const count = Math.floor(Math.random() * 3) + 2;
            parts.push(`lowercase "${letter}" × ${count}`);
            answerParts.push(letter.repeat(count));
        },
        () => {
            const num = Math.floor(Math.random() * 10);
            const count = Math.floor(Math.random() * 3) + 2;
            parts.push(`digit "${num}" × ${count}`);
            answerParts.push(num.toString().repeat(count));
        },
        () => {
            const symbols = ['!', '@', '#', '$', '%', '&', '*'];
            const symbol = symbols[Math.floor(Math.random() * symbols.length)];
            parts.push(`symbol "${symbol}"`);
            answerParts.push(symbol);
        },
        () => {
            const words = ['focus', 'work', 'goal', 'task', 'done'];
            const word = words[Math.floor(Math.random() * words.length)];
            parts.push(`word "${word}"`);
            answerParts.push(word);
        },
        () => {
            const num1 = Math.floor(Math.random() * 10);
            const num2 = Math.floor(Math.random() * 10);
            const num3 = Math.floor(Math.random() * 10);
            parts.push(`digits "${num1}${num2}${num3}"`);
            answerParts.push(`${num1}${num2}${num3}`);
        }
    ];

    // Generate 8-12 parts for ~100 characters
    const numParts = Math.floor(Math.random() * 5) + 8;

    for (let i = 0; i < numParts; i++) {
        const randomChallenge = challenges[Math.floor(Math.random() * challenges.length)];
        randomChallenge();
    }

    currentChallenge = {
        display: parts.map((p, i) => `${i + 1}. ${p}`).join('<br>'),
        answer: answerParts.join('')
    };

    // Update UI
    const challengeBox = document.getElementById('fb-challenge-box');
    const input = document.getElementById('fb-challenge-input');
    const status = document.getElementById('fb-challenge-status');

    if (challengeBox) {
        challengeBox.innerHTML = currentChallenge.display;
        challengeBox.innerHTML += `<div class="fb-char-count">Target: ${currentChallenge.answer.length} characters</div>`;
    }
    if (input) {
        input.value = '';
        input.focus();
    }
    if (status) {
        status.textContent = '';
        status.className = 'fb-challenge-status';
    }
}

/**
 * Check if typed input matches challenge
 */
async function checkChallengeInput(e) {
    const input = e.target.value;
    const status = document.getElementById('fb-challenge-status');

    if (!status) return;

    const progress = `${input.length}/${currentChallenge.answer.length} characters`;

    if (input === currentChallenge.answer) {
        status.textContent = '✓ Challenge complete! Resetting timer...';
        status.className = 'fb-challenge-status success';

        // Disable input
        e.target.disabled = true;

        try {
            // Notify background to reset timer and restart tracking
            await chrome.runtime.sendMessage({
                type: 'BYPASS_COMPLETE',
                domain: currentDomain
            });

            // Hide overlay
            hideOverlay();

            // Notify background we're visible to start tracking
            setTimeout(() => {
                chrome.runtime.sendMessage({
                    type: 'VISIBILITY_CHANGE',
                    visible: true,
                    url: window.location.href
                }).catch(() => { });
            }, 100);

        } catch (error) {
            console.error('Bypass error:', error);
            status.textContent = 'Error - try again';
            e.target.disabled = false;
        }
    } else if (currentChallenge.answer.startsWith(input)) {
        status.textContent = `${progress} - Keep going...`;
        status.className = 'fb-challenge-status progress';
    } else {
        status.textContent = `${progress} - Incorrect sequence!`;
        status.className = 'fb-challenge-status error';
    }
}

/**
 * Format milliseconds to readable time
 */
function formatTime(ms) {
    if (!ms || ms <= 0) return '0:00';

    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;

    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Hide and remove overlay
 */
function hideOverlay() {
    // Clear countdown interval
    if (overlayInterval) {
        clearInterval(overlayInterval);
        overlayInterval = null;
    }

    if (overlayElement) {
        overlayElement.classList.add('fb-hiding');
        setTimeout(() => {
            overlayElement?.remove();
            overlayElement = null;
        }, 300);
    }
}

// Initialize
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
