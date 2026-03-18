# ⏱️ Chill for 5 mins

**Take a chill break, then get back to work.**

`Chill for 5 mins` is a Chrome extension designed to help you manage digital distractions. Instead of completely blocking sites, it gives you a controlled "chill" window. Once your time is up, it introduces friction through typing challenges to encourage you to move back to productive tasks.

---

## 🚀 Key Features

### ⏱️ Active Time Tracking
Timers only count down when the tab is **active and visible**. If you switch to another tab or minimize the window, the timer pauses, ensuring you get exactly the amount of "chill time" you allocated.

### 🔒 Friction-Based Unlocking
When your time expires, the site is covered by a blocking overlay. To get more time, you can either:
- **Wait** for the reset interval (e.g., 1 hour).
- **Complete a Typing Challenge**: A sequence of characters you must type perfectly to "earn" another break.

### 🧩 Flexible Time Modes
- **Individual Mode**: Each site (e.g., YouTube, Twitter) has its own independent 5 or 10-minute timer.
- **Shared Mode**: All tracked sites share a single "pool" of time. Useful for broader "social media" limits.

### 📋 Managed Blocklists
- **Smart Defaults**: Includes a pre-configured list of common distractions (YouTube, Facebook, Netflix, etc.).
- **Custom Sites**: Easily add any domain to your personal blocklist via the extension popup or settings page.

### ⚙️ Power User Settings
- **Adjustable Intervals**: Reset your timers every 1 or 2 hours.
- **Import/Export**: Save your settings and custom site lists as a JSON file.
- **Debug Mode**: Toggle "Seconds Mode" to test the blocking logic quickly.

---

## 🛠️ Installation

As this is a developer version, follow these steps to install:

1. Clone or download this repository.
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** (toggle in the top right).
4. Click **Load unpacked** and select the root folder of this project.

---

## 📖 Usage

### Popup
Click the extension icon in your toolbar to:
- See remaining time for the current site.
- Quickly toggle the extension on/off.
- Change time limits and reset intervals.
- Add the current site to your blocklist.

### Options Page
Right-click the extension icon and select **Options** to:
- Manage the full list of blocked sites.
- Configure advanced behavior like "All Sites" block mode.
- Backup or restore your configuration.

---

## 🛡️ Privacy & Tech Stack
- **Manifest V3**: Built with the latest Chrome extension standards for security and performance.
- **Privacy First**: All data is stored locally using `chrome.storage.local`. No data is ever sent to external servers.
- **Vanilla JS/CSS**: Lightweight implementation with no external dependencies.

---

Made with ❤️ for productivity.
