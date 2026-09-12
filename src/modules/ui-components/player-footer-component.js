/**
 * player-footer-component.js — PlayerFooter UI 组件
 *
 * 底部播放器控制栏：播放/暂停/跳转/倍速/音量/进度条。
 *
 * 归层：shared/ui-components
 * 边界：不 import player/sidepanel
 */

/**
 * 创建 PlayerFooter 组件。
 * @param {Object} opts
 * @param {PlaybackControlPort} [opts.playbackPort] - 播放控制端口
 * @returns {{ mount: Function, update: Function, destroy: Function, on: Function }}
 */
export function createPlayerFooterComponent({ playbackPort } = {}) {
    let _root = null;
    let _dom = null;
    let _isDragging = false;
    const _listeners = new Map();

    function _emit(event, data) {
        const cbs = _listeners.get(event);
        if (cbs) cbs.forEach(cb => cb(data));
    }

    function _buildTemplate() {
        return `
            <footer class="player-footer" id="player-footer">
                <div class="footer-progress-row">
                    <span class="time-display" id="current-time">00:00</span>
                    <div class="progress-wrapper" id="progress-wrapper">
                        <input type="range" class="custom-slider" id="progress-slider" min="0" max="100" value="0" step="0.1">
                    </div>
                    <span class="time-display" id="total-time">00:00</span>
                </div>
                <div class="footer-controls-row">
                    <div class="footer-controls-left">
                        <button class="footer-icon-btn" id="prev-sentence-btn" title="上一句"><svg class="icon" aria-hidden="true"><use href="#icon-seek-prev"/></svg></button>
                        <button class="footer-icon-btn play-btn" id="play-pause-btn" title="播放/暂停"><svg class="icon" aria-hidden="true"><use href="#icon-play"/></svg></button>
                        <button class="footer-icon-btn" id="next-sentence-btn" title="下一句"><svg class="icon" aria-hidden="true"><use href="#icon-seek-next"/></svg></button>
                    </div>
                    <div class="footer-controls-center">
                        <button class="footer-icon-btn" id="repeat-btn" title="复读"><svg class="icon" aria-hidden="true"><use href="#icon-ab-loop"/></svg></button>
                        <button class="footer-icon-btn" id="cc-btn" title="CC">CC</button>
                        <button class="footer-icon-btn" id="translate-btn" title="翻译">译</button>
                    </div>
                    <div class="footer-controls-right">
                        <div class="volume-control-container">
                            <button class="footer-icon-btn" id="mute-btn" title="静音"><svg class="icon" aria-hidden="true"><use href="#icon-volume"/></svg></button>
                            <input type="range" class="custom-slider volume-slider" id="volume-slider" min="0" max="1" value="1" step="0.01">
                        </div>
                        <button class="footer-icon-btn" id="speed-btn" title="倍速">1x</button>
                    </div>
                </div>
            </footer>
        `;
    }

    function _bindEvents() {
        _root.addEventListener('click', (e) => {
            const btn = e.target.closest('.footer-icon-btn');
            if (!btn) return;
            if (btn.id === 'play-pause-btn') _emit('play-pause');
            else if (btn.id === 'prev-sentence-btn') _emit('seek', { direction: -1 });
            else if (btn.id === 'next-sentence-btn') _emit('seek', { direction: 1 });
            else if (btn.id === 'repeat-btn') _emit('display-setting-toggle', { setting: 'repeat' });
            else if (btn.id === 'cc-btn') _emit('display-setting-toggle', { setting: 'cc' });
            else if (btn.id === 'translate-btn') _emit('display-setting-toggle', { setting: 'translate' });
            else if (btn.id === 'mute-btn') _emit('volume-change', { muted: true });
            else if (btn.id === 'speed-btn') _emit('speed-change');
        });

        const progressSlider = _dom.progressSlider;
        progressSlider.addEventListener('input', (e) => {
            const percent = parseFloat(e.target.value);
            _emit('seek', { percent });
        });

        const volumeSlider = _dom.volumeSlider;
        volumeSlider.addEventListener('input', (e) => {
            const volume = parseFloat(e.target.value);
            _emit('volume-change', { volume });
        });
    }

    function _formatTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return mins.toString().padStart(2, '0') + ':' + secs.toString().padStart(2, '0');
    }

    return {
        mount(container) {
            _root = container;
            _root.innerHTML = _buildTemplate();
            _dom = {
                footer: _root.querySelector('#player-footer'),
                currentTime: _root.querySelector('#current-time'),
                totalTime: _root.querySelector('#total-time'),
                progressSlider: _root.querySelector('#progress-slider'),
                playPauseBtn: _root.querySelector('#play-pause-btn'),
                muteBtn: _root.querySelector('#mute-btn'),
                volumeSlider: _root.querySelector('#volume-slider'),
                speedBtn: _root.querySelector('#speed-btn'),
            };
            _bindEvents();
        },

        update(props = {}) {
            if (!_dom) return;
            if (props.currentTime !== undefined) {
                _dom.currentTime.textContent = _formatTime(props.currentTime);
                if (props.duration && !_isDragging) {
                    _dom.progressSlider.value = (props.currentTime / props.duration) * 100;
                }
            }
            if (props.duration !== undefined) {
                _dom.totalTime.textContent = _formatTime(props.duration);
            }
            if (props.isPaused !== undefined) {
                _dom.playPauseBtn.querySelector('use').setAttribute('href', props.isPaused ? '#icon-play' : '#icon-pause');
            }
            if (props.volume !== undefined) {
                _dom.volumeSlider.value = props.volume;
            }
            if (props.isMuted !== undefined) {
                _dom.muteBtn.querySelector('use').setAttribute('href', props.isMuted ? '#icon-mute' : '#icon-volume');
            }
            if (props.playbackRate !== undefined) {
                _dom.speedBtn.textContent = props.playbackRate + 'x';
            }
        },

        destroy() {
            _listeners.clear();
            if (_root) _root.innerHTML = '';
            _dom = null;
            _root = null;
        },

        on(event, callback) {
            if (!_listeners.has(event)) _listeners.set(event, new Set());
            _listeners.get(event).add(callback);
            return () => _listeners.get(event)?.delete(callback);
        },
    };
}