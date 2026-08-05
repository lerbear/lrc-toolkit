// ============================================================
// theme-fullscreen.js — 主题切换 / 全屏控制
// ============================================================
// 源自: src/shared/player-app.js
// DOMAIN: Theme / Fullscreen (原行 13-177)
// 拆分策略: var + window 挂载过渡（Phase 5 保留，Phase 7 删除 shared/ 后改为 ES module export）
// 依赖: state.js (AppConstants 裸变量), cc-overlay.js (setCCOverlayPosition / updateCCPositionForControls via window 全局)
// ============================================================

var controlsTimer; // 原隐式全局变量，此处显式声明（仅本模块使用）

function toggleTheme() {
    const body = document.body;
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');

    if (body.classList.contains('dark-mode')) {
        body.classList.remove('dark-mode');
        if (sunIcon) sunIcon.style.display = 'none';
        if (moonIcon) moonIcon.style.display = 'block';
        localStorage.setItem('theme', 'light');
    } else {
        body.classList.add('dark-mode');
        if (sunIcon) sunIcon.style.display = 'block';
        if (moonIcon) moonIcon.style.display = 'none';
        localStorage.setItem('theme', 'dark');
    }
}

// Initialize theme from localStorage or system preference
function initTheme() {
    const savedTheme = localStorage.getItem('theme');
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');

    if (savedTheme === 'dark') {
        document.body.classList.add('dark-mode');
        if (sunIcon) sunIcon.style.display = 'block';
        if (moonIcon) moonIcon.style.display = 'none';
    } else if (savedTheme === 'light') {
        document.body.classList.remove('dark-mode');
        if (sunIcon) sunIcon.style.display = 'none';
        if (moonIcon) moonIcon.style.display = 'block';
    } else {
        // Use system preference
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (prefersDark) {
            document.body.classList.add('dark-mode');
            if (sunIcon) sunIcon.style.display = 'block';
            if (moonIcon) moonIcon.style.display = 'none';
        } else {
            if (sunIcon) sunIcon.style.display = 'none';
            if (moonIcon) moonIcon.style.display = 'block';
        }
    }
}

// Make toggleTheme globally accessible
window.toggleTheme = toggleTheme;
window.initTheme = initTheme;

// Initialize theme on DOM load
document.addEventListener('DOMContentLoaded', initTheme);

// --- Fullscreen Logic ---
function toggleFullscreen() {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            console.error(`Error attempting to enable fullscreen: ${err.message}`);
        });
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
        }
    }
}

// Make toggleFullscreen globally accessible
window.toggleFullscreen = toggleFullscreen;

// Fullscreen Change Listener
document.addEventListener('fullscreenchange', () => {
    const body = document.body;
    if (document.fullscreenElement) {
        body.classList.add('fullscreen-mode');
        body.classList.add('show-controls'); // Show initially
        startControlsTimer();
        window.setCCOverlayPosition(); // Update CC position on fullscreen enter
    } else {
        body.classList.remove('fullscreen-mode');
        body.classList.remove('show-controls');
        clearControlsTimer();
        window.setCCOverlayPosition(); // Update CC position on fullscreen exit
    }
});

// Auto-Hide Controls Logic
function startControlsTimer() {
    clearTimeout(controlsTimer);
    document.body.classList.add('show-controls');
    window.updateCCPositionForControls(); // Update CC position when controls show
    controlsTimer = setTimeout(() => {
        if (document.fullscreenElement) {
            document.body.classList.remove('show-controls');
            window.updateCCPositionForControls(); // Update CC position when controls hide
        }
    }, 3000); // 3 seconds
}

function clearControlsTimer() {
    clearTimeout(controlsTimer);
}

// Mouse Move Listener for Fullscreen - Only detect in header/footer
const header = document.getElementById('header');
const footer = document.querySelector('.player-footer');

function showFullscreenControls() {
    document.body.classList.add('show-controls');
    clearTimeout(controlsTimer);
}

function hideFullscreenControls() {
    document.body.classList.remove('show-controls');
}

function startHideTimer() {
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => {
        if (document.fullscreenElement) {
            hideFullscreenControls();
        }
    }, 2000); // 2 seconds after mouse leaves
}

// Header events
if (header) {
    header.addEventListener('mouseenter', () => {
        if (document.fullscreenElement) {
            showFullscreenControls();
        }
    });

    header.addEventListener('mouseleave', () => {
        if (document.fullscreenElement) {
            startHideTimer();
        }
    });
}

// Footer events
if (footer) {
    footer.addEventListener('mouseenter', () => {
        if (document.fullscreenElement) {
            showFullscreenControls();
        }
    });

    footer.addEventListener('mouseleave', () => {
        if (document.fullscreenElement) {
            startHideTimer();
        }
    });
}

// Click to show controls (works anywhere)
document.addEventListener('click', () => {
    if (document.fullscreenElement) {
        showFullscreenControls();
        startHideTimer();
    }
});

// === 过渡期 window 挂载（Phase 5 保留，Phase 7 删除 shared/ 后移除）===
// window.toggleTheme / window.initTheme / window.toggleFullscreen 已在上方声明处挂载（对应原行 62/63/82）