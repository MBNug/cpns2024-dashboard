(function () {
  'use strict';

  const STORAGE_KEY = 'sscasn_support_v1';
  const COOLDOWN_MS = 3 * 60 * 60 * 1000; // 3 jam
  const NMID_VALUE = 'ID1025421073475';
  const TAKO_URL = 'https://tako.id/Eurekaaa';
  const VALUE_THRESHOLD = 2;

  let valueScore = 0;
  let sessionShown = false;
  let modalOpen = false;
  let lastFocusedEl = null;
  let pendingShowTimer = null;
  let passiveTimer = null;
  let passiveInteractions = 0;

  function readStore() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function writeStore(patch) {
    try {
      const next = Object.assign({}, readStore(), patch);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {}
  }

  function isSuppressed() {
    if (window.location.search.indexOf('preview_support=1') !== -1) {
      return false;
    }
    const store = readStore();
    if (store.optOut) return true;
    if (store.dismissedAt && Date.now() - Number(store.dismissedAt) < COOLDOWN_MS) {
      return true;
    }
    return false;
  }

  function hasBlockingModal() {
    const backdrops = document.querySelectorAll('.modal-backdrop');
    for (let i = 0; i < backdrops.length; i += 1) {
      const el = backdrops[i];
      if (!el.classList.contains('hidden') && !el.classList.contains('is-hidden')) {
        return true;
      }
    }
    return false;
  }

  function isUserTyping() {
    const active = document.activeElement;
    if (!active) return false;
    const tag = (active.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable;
  }

  function buildMarkup() {
    if (document.getElementById('modal-support')) return;

    const modalHtml = [
      '<div id="modal-support" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="modal-support-title">',
      '  <div class="modal-dialog modal-dialog-narrow">',
      '    <div class="modal-header">',
      '      <div>',
      '        <h2 id="modal-support-title" style="font-size: 1.05rem; font-weight: 700; margin: 0;">Dukung Portal Data CPNS</h2>',
      '        <p style="margin: 3px 0 0; font-size: 0.8125rem; color: var(--color-text-muted);">Gratis, bebas iklan, dan terbuka untuk pejuang ASN — dukungan Anda membantu biaya server &amp; update data rutin.</p>',
      '      </div>',
      '      <button type="button" id="btn-support-modal-close" class="btn-icon" aria-label="Tutup modal dukungan">×</button>',
      '    </div>',
      '    <div class="modal-body">',
      '      <div class="support-modal-grid">',
      '        <div class="qris-frame-wrap">',
      '          <img id="modal-support-qris-img" data-src="/static/qris.png" alt="Kode QRIS untuk dukungan pemeliharaan server" class="qris-img" loading="lazy" />',
      '          <div class="nmid-copy-row">',
      '            <span>NMID: <code class="inline-code">' + NMID_VALUE + '</code></span>',
      '            <button type="button" id="btn-support-modal-copy-nmid" class="btn btn-secondary btn-sm">Salin NMID</button>',
      '          </div>',
      '        </div>',
      '        <div class="tako-panel">',
      '          <div class="tako-creator-row">',
      '            <div class="tako-identity">',
      '              <img src="/static/tako_logo.svg" alt="Logo Tako.id" class="tako-logo-img" />',
      '              <div>',
      '                <div style="font-weight: 700; color: var(--color-text-primary);">Traktir via Tako.id</div>',
      '                <div style="font-size: 0.78rem; color: var(--color-text-muted);"><code class="inline-code">tako.id/Eurekaaa</code></div>',
      '              </div>',
      '            </div>',
      '            <a href="' + TAKO_URL + '" target="_blank" rel="noopener noreferrer" id="btn-support-modal-tako" class="btn btn-primary btn-sm">Buka Tako ↗</a>',
      '          </div>',
      '          <p class="muted-note" style="margin: 0; font-size: 0.8rem; line-height: 1.45;">Mendukung QRIS langsung maupun GoPay, OVO, DANA, ShopeePay, dan VA bank melalui Tako.</p>',
      '        </div>',
      '      </div>',
      '    </div>',
      '    <div class="modal-footer support-modal-footer">',
      '      <button type="button" id="btn-support-optout" class="btn btn-ghost btn-sm">Sudah dukung / Jangan ingatkan lagi</button>',
      '      <button type="button" id="btn-support-modal-footer-close" class="btn btn-secondary btn-sm">Tutup</button>',
      '    </div>',
      '  </div>',
      '</div>',
      '<aside id="support-nudge" class="support-nudge hidden" role="region" aria-label="Dukungan Pengembang">',
      '  <div class="support-nudge-card">',
      '    <div class="support-nudge-head">',
      '      <span class="support-nudge-title">',
      '        <svg class="icon-xs" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
      '        <span>Bantu Server Tetap Jalan?</span>',
      '      </span>',
      '      <button type="button" id="btn-support-nudge-close" class="btn-icon support-nudge-x" aria-label="Tutup pengingat dukungan">×</button>',
      '    </div>',
      '    <p class="support-nudge-copy">Portal ini 100% gratis &amp; bebas iklan. Dukungan kecilmu membantu biaya server dan update data rutin.</p>',
      '    <div class="support-nudge-actions">',
      '      <button type="button" id="btn-support-nudge-open" class="btn btn-primary btn-sm">Dukung (QRIS / Tako)</button>',
      '      <button type="button" id="btn-support-nudge-later" class="btn btn-ghost btn-sm">Nanti aja</button>',
      '    </div>',
      '  </div>',
      '</aside>',
    ].join('\n');

    document.body.insertAdjacentHTML('beforeend', modalHtml);
  }

  function showPageToast(msg) {
    const t26 = document.getElementById('toast-banner');
    const t26Msg = document.getElementById('toast-message');
    if (t26 && t26Msg) {
      t26Msg.textContent = msg;
      t26.classList.remove('hidden', 'tone-warn');
      t26.classList.add('tone-success');
      clearTimeout(t26._supportToastTimer);
      t26._supportToastTimer = setTimeout(function () {
        t26.classList.add('hidden');
      }, 2800);
      return;
    }
    const t24 = document.getElementById('toast-notification');
    if (t24) {
      t24.textContent = msg;
      t24.className = 'toast-banner tone-success';
      clearTimeout(t24._supportToastTimer);
      t24._supportToastTimer = setTimeout(function () {
        t24.classList.add('is-hidden');
      }, 2800);
    }
  }

  function hideNudge(persistCooldown) {
    const nudge = document.getElementById('support-nudge');
    if (nudge) nudge.classList.add('hidden');
    clearTimeout(pendingShowTimer);
    if (persistCooldown) {
      writeStore({ dismissedAt: Date.now() });
    }
  }

  function showNudgeNow() {
    if (sessionShown || modalOpen || isSuppressed()) return;
    if (hasBlockingModal() || isUserTyping()) return;
    const nudge = document.getElementById('support-nudge');
    if (!nudge) return;
    nudge.classList.remove('hidden');
    sessionShown = true;
  }

  function scheduleNudgeAttempt(delayMs) {
    if (sessionShown || modalOpen || isSuppressed()) return;
    clearTimeout(pendingShowTimer);
    pendingShowTimer = setTimeout(function () {
      if (hasBlockingModal() || isUserTyping()) {
        // Coba lagi dengan tenang setelah user selesai membaca/mengetik
        scheduleNudgeAttempt(3500);
        return;
      }
      showNudgeNow();
    }, delayMs || 900);
  }

  function openSupportModal() {
    const modal = document.getElementById('modal-support');
    if (!modal) return;
    lastFocusedEl = document.activeElement;
    hideNudge(false);

    const qr = document.getElementById('modal-support-qris-img');
    if (qr && !qr.getAttribute('src')) {
      qr.setAttribute('src', qr.getAttribute('data-src') || '/static/qris.png');
    }

    const optBtn = document.getElementById('btn-support-optout');
    if (optBtn) {
      const store = readStore();
      optBtn.textContent = store.optOut
        ? 'Pengingat otomatis dinonaktifkan ✓'
        : 'Sudah dukung / Jangan ingatkan lagi';
    }

    modal.classList.remove('hidden');
    modalOpen = true;
    document.body.classList.add('overflow-hidden');

    const closeBtn = document.getElementById('btn-support-modal-close');
    if (closeBtn) {
      setTimeout(function () {
        try { closeBtn.focus(); } catch (e) {}
      }, 40);
    }
  }

  function closeSupportModal() {
    const modal = document.getElementById('modal-support');
    if (!modal || modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    modalOpen = false;
    writeStore({ dismissedAt: Date.now() });

    if (!hasBlockingModal()) {
      document.body.classList.remove('overflow-hidden');
    }
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      try { lastFocusedEl.focus(); } catch (e) {}
      lastFocusedEl = null;
    }
  }

  async function copyNmid() {
    const btn = document.getElementById('btn-support-modal-copy-nmid');
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(NMID_VALUE);
        ok = true;
      }
    } catch (e) {}
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = NMID_VALUE;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (e) {}
    }
    if (btn) {
      btn.textContent = ok ? 'NMID Disalin ✓' : 'Salin Manual';
      setTimeout(function () {
        btn.textContent = 'Salin NMID';
      }, 2200);
    }
    if (ok) {
      showPageToast('NMID QRIS berhasil disalin.');
    }
  }

  function recordValueAction(weight) {
    if (sessionShown || isSuppressed()) return;
    valueScore += Math.max(1, Number(weight) || 1);
    if (valueScore >= VALUE_THRESHOLD) {
      scheduleNudgeAttempt(1100);
    }
  }

  function bindEvents() {
    // Navbar Support pill(s) -> langsung buka modal di tempat tanpa mereset posisi scroll tabel
    const pills = document.querySelectorAll('.btn-support-pill');
    for (let i = 0; i < pills.length; i += 1) {
      pills[i].addEventListener('click', function (e) {
        e.preventDefault();
        openSupportModal();
      });
    }

    const modal = document.getElementById('modal-support');
    if (modal) {
      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeSupportModal();
      });
    }

    const closeBtn = document.getElementById('btn-support-modal-close');
    if (closeBtn) closeBtn.addEventListener('click', closeSupportModal);

    const footerClose = document.getElementById('btn-support-modal-footer-close');
    if (footerClose) footerClose.addEventListener('click', closeSupportModal);

    const copyBtn = document.getElementById('btn-support-modal-copy-nmid');
    if (copyBtn) copyBtn.addEventListener('click', copyNmid);

    const takoBtn = document.getElementById('btn-support-modal-tako');
    if (takoBtn) {
      takoBtn.addEventListener('click', function () {
        writeStore({ dismissedAt: Date.now() });
        hideNudge(true);
      });
    }

    const optOutBtn = document.getElementById('btn-support-optout');
    if (optOutBtn) {
      optOutBtn.addEventListener('click', function () {
        const current = !!readStore().optOut;
        const next = !current;
        writeStore({ optOut: next, dismissedAt: Date.now() });
        optOutBtn.textContent = next
          ? 'Pengingat otomatis dinonaktifkan ✓'
          : 'Sudah dukung / Jangan ingatkan lagi';
        if (next) {
          hideNudge(true);
          showPageToast('Pengingat dukungan otomatis dimatikan.');
        }
      });
    }

    const nudgeOpen = document.getElementById('btn-support-nudge-open');
    if (nudgeOpen) nudgeOpen.addEventListener('click', openSupportModal);

    const nudgeClose = document.getElementById('btn-support-nudge-close');
    if (nudgeClose) nudgeClose.addEventListener('click', function () { hideNudge(true); });

    const nudgeLater = document.getElementById('btn-support-nudge-later');
    if (nudgeLater) nudgeLater.addEventListener('click', function () { hideNudge(true); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modalOpen) {
        closeSupportModal();
      }
    });

    // Listen value actions from cpns2026.js / app.js
    window.addEventListener('sscasn:value-action', function (ev) {
      const detail = (ev && ev.detail) || {};
      const type = detail.type || '';
      const weight = (type === 'copy_summary' || type === 'copy_link') ? 2 : 1;
      recordValueAction(weight);
    });

    // Preview trigger for local testing (?preview_support=1)
    if (window.location.search.indexOf('preview_support=1') !== -1) {
      scheduleNudgeAttempt(1200);
      return;
    }

    // Fallback pasif non-intrusif: aktif di halaman >= 45 detik dan minimal 2 interaksi ringan
    const markInteraction = function () {
      passiveInteractions += 1;
    };
    window.addEventListener('scroll', markInteraction, { passive: true });
    document.addEventListener('change', markInteraction, { passive: true });
    passiveTimer = setTimeout(function () {
      if (passiveInteractions >= 2 && !sessionShown && !isSuppressed()) {
        scheduleNudgeAttempt(800);
      }
    }, 45000);
  }

  function init() {
    buildMarkup();
    bindEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
