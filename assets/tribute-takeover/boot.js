'use strict';

(function () {
  var W = window.TributeTakeoverWindow;
  if (!W) return;

  var STORAGE_KEY = 'makaug.tribute.chameleone.v1';
  var ROOT_ID = 'tribute-takeover-root';
  var STYLE_ID = 'tribute-takeover-css';
  var VERSION = '20261206-tribute1';
  var BASE = '/assets/tribute-takeover/';
  var SOUND_LABEL = 'Tap for sound \uD83D\uDD0A';

  function loc() {
    return {
      search: window.location.search,
      pathname: window.location.pathname
    };
  }

  function seen() {
    try { return sessionStorage.getItem(STORAGE_KEY) === '1'; } catch (err) { return false; }
  }

  function markSeen() {
    try { sessionStorage.setItem(STORAGE_KEY, '1'); } catch (err) {}
  }

  function isMobile() {
    try {
      return window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
    } catch (err) {
      return Number(window.innerWidth || 0) < 768;
    }
  }

  function cssText() {
    return [
      '#' + ROOT_ID + '{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;margin:0;padding:0;border:0;background:#000;}',
      '#' + ROOT_ID + '.tribute-takeover--desktop{background:rgba(0,0,0,.8);}',
      '#' + ROOT_ID + ' .tribute-takeover-stage{position:relative;display:flex;align-items:center;justify-content:center;background:#000;line-height:0;}',
      '#' + ROOT_ID + '.tribute-takeover--mobile .tribute-takeover-stage{width:100%;height:100%;}',
      '#' + ROOT_ID + '.tribute-takeover--desktop .tribute-takeover-stage{width:min(80vw,80vh);height:min(80vw,80vh);max-width:80vw;max-height:80vh;}',
      '#' + ROOT_ID + ' video{display:block;width:100%;height:100%;object-fit:contain;background:#000;}',
      '#' + ROOT_ID + ' .tribute-takeover-close{position:absolute;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));z-index:2;width:44px;height:44px;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:28px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;}',
      '#' + ROOT_ID + ' .tribute-takeover-close:focus{outline:2px solid #fff;outline-offset:2px;}',
      '#' + ROOT_ID + ' .tribute-takeover-sound{position:absolute;left:50%;bottom:15%;transform:translateX(-50%);z-index:2;border:0;border-radius:999px;padding:14px 22px;font-size:18px;font-weight:700;background:#fff;color:#111;cursor:pointer;white-space:nowrap;font-family:system-ui,sans-serif;}',
      '#' + ROOT_ID + ' .tribute-takeover-sound:focus{outline:2px solid #fff;outline-offset:3px;}',
      '#' + ROOT_ID + ' .tribute-takeover-sound[hidden]{display:none;}'
    ].join('');
  }

  function closeOverlay(state) {
    if (!state || state.closed) return;
    state.closed = true;
    markSeen();
    if (state.onKey) document.removeEventListener('keydown', state.onKey);
    if (state.video) {
      try { state.video.pause(); } catch (err) {}
      try {
        state.video.removeAttribute('src');
        state.video.load();
      } catch (err) {}
    }
    if (state.root && state.root.parentNode) state.root.parentNode.removeChild(state.root);
    if (state.style && state.style.parentNode) state.style.parentNode.removeChild(state.style);
    document.documentElement.style.overflow = state.prevOverflowHtml;
    document.body.style.overflow = state.prevOverflowBody;
    if (state.prevFocus && typeof state.prevFocus.focus === 'function') {
      try { state.prevFocus.focus(); } catch (err) {}
    }
  }

  function tryPlay(video, soundBtn) {
    var showMuted = function () {
      video.muted = true;
      video.defaultMuted = true;
      soundBtn.hidden = false;
      var mutedPlay = video.play();
      if (mutedPlay && mutedPlay.catch) mutedPlay.catch(function () {});
    };
    var hideSound = function () { soundBtn.hidden = true; };

    video.muted = false;
    video.defaultMuted = false;
    var attempt = video.play();
    if (attempt && attempt.then) {
      attempt.then(function () {
        if (video.muted) showMuted();
        else hideSound();
      }).catch(function () {
        showMuted();
      });
    } else if (video.paused || video.muted) {
      showMuted();
    } else {
      hideSound();
    }
  }

  function openOverlay() {
    if (!W.isTributeTakeoverActive(loc())) return;
    if (seen()) return;
    if (document.getElementById(ROOT_ID)) return;

    var mobile = isMobile();
    var state = {
      closed: false,
      prevOverflowHtml: document.documentElement.style.overflow,
      prevOverflowBody: document.body.style.overflow,
      prevFocus: document.activeElement
    };

    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = cssText();
    (document.head || document.documentElement).appendChild(style);
    state.style = style;

    var root = document.createElement('div');
    root.id = ROOT_ID;
    root.className = 'tribute-takeover ' + (mobile ? 'tribute-takeover--mobile' : 'tribute-takeover--desktop');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');

    var stage = document.createElement('div');
    stage.className = 'tribute-takeover-stage';

    var video = document.createElement('video');
    var kind = mobile ? 'mobile' : 'desktop';
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('preload', 'metadata');
    video.setAttribute('poster', BASE + 'poster-' + kind + '.webp?v=' + VERSION);
    video.setAttribute('autoplay', '');
    video.playsInline = true;
    video.preload = 'metadata';
    video.autoplay = true;
    video.controls = false;
    video.disablePictureInPicture = true;
    video.setAttribute('controlslist', 'nodownload noplaybackrate noremoteplayback');
    video.src = BASE + 'chameleone-' + kind + '.mp4?v=' + VERSION;

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'tribute-takeover-close';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.textContent = '\u00D7';

    var soundBtn = document.createElement('button');
    soundBtn.type = 'button';
    soundBtn.className = 'tribute-takeover-sound';
    soundBtn.hidden = true;
    soundBtn.textContent = SOUND_LABEL;

    state.video = video;
    state.root = root;

    function close() { closeOverlay(state); }

    closeBtn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      close();
    });
    soundBtn.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      video.muted = false;
      video.defaultMuted = false;
      video.volume = 1;
      var play = video.play();
      if (play && play.catch) play.catch(function () {});
      soundBtn.hidden = true;
    });
    video.addEventListener('ended', close);
    stage.addEventListener('click', function (event) { event.stopPropagation(); });
    if (!mobile) {
      root.addEventListener('click', close);
    }
    state.onKey = function (event) {
      if (event.key === 'Escape' || event.key === 'Esc') {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', state.onKey);

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    stage.appendChild(video);
    stage.appendChild(closeBtn);
    stage.appendChild(soundBtn);
    root.appendChild(stage);
    document.body.appendChild(root);

    closeBtn.focus();
    tryPlay(video, soundBtn);
  }

  function start() {
    var run = function () { openOverlay(); };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(run, 0);
    }
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start);
})();
