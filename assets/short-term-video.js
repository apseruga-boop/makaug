/* Short-stay card videos (23 Dec 2026).
   The short-stay cards showed only a still, with no way to play the video.
   The other listing pages put a play button on a video card and play the
   video inside makaug: TikTok, YouTube and X through the site's own in-page
   player (openFoundOnlineSourceVideoPlayer, PR #902), and an uploaded mp4 in
   a plain <video>. This file gives short-stay cards the same play button and
   sends the click to that same player. */
(function () {
  'use strict';

  function playHostedVideo(url, poster) {
    var modal = document.getElementById('source-video-modal');
    var frameWrap = document.getElementById('source-video-frame-wrap');
    if (!modal || !frameWrap || typeof openModal !== 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    var label = document.getElementById('source-video-platform-label');
    var icon = document.getElementById('source-video-platform-icon');
    var titleEl = document.getElementById('source-video-title');
    var subEl = document.getElementById('source-video-sub');
    var originalLink = document.getElementById('source-video-original-link');
    if (label) label.textContent = 'Video tour';
    if (icon) icon.className = 'fas fa-video';
    if (titleEl) titleEl.textContent = 'Property video tour';
    if (subEl) subEl.textContent = 'Playing inside makaug.';
    if (originalLink) {
      originalLink.href = url;
      originalLink.textContent = 'Open video';
    }
    frameWrap.className = 'mt-4 rounded-2xl bg-slate-950 overflow-hidden grid place-items-center text-white text-sm';
    frameWrap.innerHTML = '';
    var video = document.createElement('video');
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.preload = 'metadata';
    video.style.cssText = 'width:100%;max-height:75vh;background:#000;display:block';
    if (poster && /^https:\/\//i.test(poster)) video.poster = poster;
    video.src = url;
    frameWrap.appendChild(video);
    openModal('source-video-modal');
    var started = video.play();
    if (started && typeof started.catch === 'function') started.catch(function () {});
  }

  document.addEventListener('click', function (event) {
    var button = event.target && event.target.closest ? event.target.closest('[data-st-video-play]') : null;
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    var url = button.getAttribute('data-video-url') || '';
    var kind = button.getAttribute('data-video-kind') || '';
    if (!/^https:\/\//i.test(url)) return;
    if (kind === 'mp4') {
      playHostedVideo(url, button.getAttribute('data-video-poster') || '');
      return;
    }
    if (typeof openFoundOnlineSourceVideoPlayer === 'function') {
      openFoundOnlineSourceVideoPlayer(encodeURIComponent(url), encodeURIComponent(kind === 'tiktok' ? 'TikTok' : (kind === 'youtube' ? 'YouTube' : 'X')));
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }, true);

  // Stop the hosted video when the player is closed.
  document.addEventListener('click', function (event) {
    var closer = event.target && event.target.closest ? event.target.closest('#source-video-modal .modal-box button, #source-video-modal') : null;
    if (!closer) return;
    if (closer.id !== 'source-video-modal' && !/close/i.test(closer.getAttribute('onclick') || '')) return;
    var video = document.querySelector('#source-video-frame-wrap video');
    if (video) { try { video.pause(); } catch (_e) {} }
  }, true);
})();
