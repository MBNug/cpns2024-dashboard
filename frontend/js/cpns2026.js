/**
 * SSCASN CPNS 2026 Explorer — Frontend Controller
 * Strict No-Hallucination UI: renders missing 2026 fields (pelamar, rasio, keketatan,
 * jenis_formasi, gaji_min/max BKN) strictly as '—' / 'Belum tersedia' without fake 0s.
 */
(function () {
  'use strict';

  const API_BASE = '/api/2026';
  const BOOKMARK_STORAGE_KEY = 'cpns2026_bookmarks_v1';
  const CHECKLIST_STORAGE_KEY = 'cpns2026_checklist_v1';
  const THEME_STORAGE_KEY = 'cpns2024_theme';
  const MAX_BOOKMARKS = 10;

  const state = {
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
    totalKuotaFiltered: 0,
    q: '',
    instansi: '',
    jurusan: '',
    eselon1: '',
    jabatan: '',
    lokasi: '',
    jenjang: '',
    jenis_formasi: '',
    min_kuota: '',
    keketatan_2024: '',
    skb_mode: '',
    skb_tag_logic: 'has',
    skb_tags: [],
    sort_by: 'no_urut',
    only_saved: false,
    analyticsOpen: false,
    bknPelamarOpen: false,
    bknPelamarSort: 'pelamar_desc',
    bknPelamarData: null,
    viewMode: window.innerWidth < 768 ? 'cards' : 'table',
    hasApplicantData: false,
    hasSalaryData: false,
    distinctInstansi: 22,
    bookmarks: [],
    currentItems: [],
    compareItems: [],
    activeDetail: null,
    activeDetailId: '',
    lastAnalyticsKey: '',
    detailCache: new Map(),
    tableCache: new Map(),
    analyticsCache: new Map(),
    detailAbortController: null,
    tableAbortController: null,
    analyticsAbortController: null,
    jurusanAbortController: null,
    compareAbortController: null,
    lastFocusedEl: null,
    toastTimer: null,
  };

  let qTimer = null;
  let lokTimer = null;
  let jurusanTimer = null;
  let jurTableTimer = null;

  function cancelFilterTimers() {
    clearTimeout(qTimer);
    clearTimeout(lokTimer);
    clearTimeout(jurusanTimer);
    clearTimeout(jurTableTimer);
    if (state.jurusanAbortController) {
      state.jurusanAbortController.abort();
      state.jurusanAbortController = null;
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInt(val) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
    return Number(val).toLocaleString('id-ID');
  }

  function formatRp(val) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
    return 'Rp\u00A0' + Math.round(Number(val)).toLocaleString('id-ID');
  }

  function formatQuota(val) {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
    return formatInt(val) + ' kursi';
  }

  function formatSalaryRange(minVal, maxVal) {
    if (!minVal || minVal <= 0) return '—';
    if (maxVal && maxVal > minVal) return formatRp(minVal) + ' – ' + formatRp(maxVal);
    return formatRp(minVal);
  }

  function renderKeketatan2024Badge(status) {
    if (!status) return '';
    const cls = status.includes('Longgar')
      ? 'badge-loose'
      : status.includes('Ketat')
      ? 'badge-tight'
      : status === 'Tanpa Pelamar'
      ? 'badge-neutral'
      : 'badge-mod';
    return '<span class="badge ' + cls + '">' + escapeHtml(status) + '</span>';
  }

  function formatRasio2024(item) {
    if (!item || item.kursi_2024 === null || item.kursi_2024 === undefined) return '';
    if (!item.pelamar_2024 || item.pelamar_2024 <= 0) return '0 pelamar';
    return '1 : ' + Number(item.rasio_2024).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function renderCompare2024Cell(item) {
    if (item.kursi_2024 === null || item.kursi_2024 === undefined) {
      return '<div class="compare-2024-sub" style="margin-top:0;">Tidak ada pembanding di 2024</div>';
    }
    const rasioText = formatRasio2024(item);
    return (
      '<div class="quota-num" style="font-size:0.8rem;">' +
      formatInt(item.kursi_2024) +
      ' kursi • ' +
      formatInt(item.pelamar_2024) +
      ' pelamar</div>' +
      '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:4px;">' +
      renderKeketatan2024Badge(item.status_keketatan_2024) +
      '<span class="applicant-num">' +
      escapeHtml(rasioText) +
      '</span></div>' +
      '<div class="compare-2024-sub" title="' +
      escapeHtml(item.match_label_2024 || '') +
      '">' +
      escapeHtml(item.match_label_2024 || '') +
      '</div>'
    );
  }

  function showToast(msg, tone) {
    const banner = $('toast-banner');
    const txt = $('toast-message');
    if (!banner || !txt) return;
    txt.textContent = msg;
    banner.className = 'toast-banner' + (tone ? ' tone-' + tone : '');
    banner.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => banner.classList.add('hidden'), 2800);
  }

  function loadBookmarks() {
    try {
      const raw = localStorage.getItem(BOOKMARK_STORAGE_KEY);
      const arr = raw ? JSON.parse(raw) : [];
      state.bookmarks = Array.isArray(arr) ? arr.slice(0, MAX_BOOKMARKS) : [];
    } catch (e) {
      state.bookmarks = [];
    }
    updateBookmarkBadges();
  }

  function saveBookmarks() {
    try {
      localStorage.setItem(BOOKMARK_STORAGE_KEY, JSON.stringify(state.bookmarks));
    } catch (e) {}
    updateBookmarkBadges();
  }

  function updateBookmarkBadges() {
    const badge = $('compare-count-badge');
    const presetCnt = $('preset-bookmark-count');
    const count = state.bookmarks.length;
    if (badge) {
      badge.textContent = String(count);
      badge.classList.toggle('hidden', count === 0);
    }
    if (presetCnt) {
      presetCnt.textContent = String(count);
    }
  }

  function toggleBookmark(formasiId) {
    const idx = state.bookmarks.indexOf(formasiId);
    if (idx >= 0) {
      state.bookmarks.splice(idx, 1);
      saveBookmarks();
      showToast('Dihapus dari daftar Tersimpan.', 'warn');
    } else {
      if (state.bookmarks.length >= MAX_BOOKMARKS) {
        showToast('Maksimal ' + MAX_BOOKMARKS + ' formasi dapat disimpan sekaligus.', 'warn');
        return;
      }
      state.bookmarks.push(formasiId);
      saveBookmarks();
      showToast('Disimpan ke daftar Tersimpan (' + state.bookmarks.length + '/' + MAX_BOOKMARKS + ').', 'success');
      window.dispatchEvent(new CustomEvent('sscasn:value-action', { detail: { type: 'bookmark_add' } }));
    }
    renderCurrentView();
    updateDetailBookmarkBtn();
    if (state.only_saved) {
      loadFormasiTable();
    }
  }

  function updateDetailBookmarkBtn() {
    const btn = $('btn-detail-bookmark');
    if (!btn || !state.activeDetail) return;
    const saved = state.bookmarks.includes(state.activeDetail.formasi_id);
    btn.textContent = saved ? 'Hapus dari Tersimpan' : 'Simpan Formasi';
  }

  async function apiGet(path, params, options) {
    const url = new URL(API_BASE + path, window.location.origin);
    if (params) {
      Object.entries(params).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          url.searchParams.set(k, String(v));
        }
      });
    }
    const fetchOpts = {};
    if (options && options.signal) {
      fetchOpts.signal = options.signal;
    }
    const res = await fetch(url.toString(), fetchOpts);
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }
    return res.json();
  }

  const SKB_MODE_LABELS = {
    cat_only: 'SKB 100% CAT BKN',
    cat_plus: 'CAT BKN + Tes Tambahan',
    non_cat: 'Non-CAT Khusus (BIN)',
  };

  const SKB_TAG_LABELS = {
    wawancara: 'Wawancara',
    psikotes: 'Psikotes / Potensi',
    kesehatan: 'Kesehatan / Fisik',
    kesamaptaan: 'Kesamaptaan / Lari',
    praktik: 'Praktik / Portofolio',
    bahasa: 'Bahasa Asing',
    mental: 'Mental / Litpers',
    sertifikat: 'Sertifikat / Afirmasi',
  };

  function parseSkbTags(raw) {
    return String(raw || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function renderSkbBadge(item) {
    const mode = item && item.skb_mode ? String(item.skb_mode) : '';
    const tags = parseSkbTags(item && item.skb_tags);
    if (mode === 'cat_only') {
      return ' <span class="badge badge-loose" title="SKB 100% CAT BKN tanpa tes tambahan Non-CAT">SKB: CAT Saja</span>';
    }
    if (mode === 'non_cat') {
      const tip = tags.map((t) => SKB_TAG_LABELS[t] || t).join(', ');
      return (
        ' <span class="badge badge-tight" title="SKB Non-CAT Khusus: ' +
        escapeHtml(tip || 'Terpusat') +
        '">SKB: Non-CAT</span>'
      );
    }
    if (mode === 'cat_plus') {
      const labels = tags.map((t) => (SKB_TAG_LABELS[t] || t).split(' / ')[0]);
      const shortTxt =
        labels.length === 0
          ? 'CAT + Non-CAT*'
          : labels.length <= 2
            ? 'CAT + ' + labels.join(', ')
            : 'CAT + ' + labels.slice(0, 2).join(', ') + ' +' + (labels.length - 2);
      const fullTip = labels.length
        ? 'SKB CAT BKN + ' + tags.map((t) => SKB_TAG_LABELS[t] || t).join(', ')
        : 'SKB CAT BKN + Tambahan Non-CAT (rincian subtes menyusul pengumuman lanjutan instansi)';
      return ' <span class="badge badge-mod" title="' + escapeHtml(fullTip) + '">SKB: ' + escapeHtml(shortTxt) + '</span>';
    }
    return '';
  }

  function buildActiveQueryParams() {
    const tagsStr = Array.isArray(state.skb_tags) && state.skb_tags.length ? state.skb_tags.join(',') : '';
    return {
      q: state.q,
      instansi: state.instansi,
      jurusan: state.jurusan,
      eselon1: state.eselon1,
      jabatan: state.jabatan,
      lokasi: state.lokasi,
      jenjang: state.jenjang,
      jenis_formasi: state.jenis_formasi,
      min_kuota: state.min_kuota,
      keketatan_2024: state.keketatan_2024,
      skb_mode: state.skb_mode,
      skb_has: state.skb_tag_logic === 'has' ? tagsStr : '',
      skb_exclude: state.skb_tag_logic === 'exclude' ? tagsStr : '',
      sort_by: state.sort_by,
    };
  }

  function cacheSetLru(map, key, val, maxSize) {
    if (map.has(key)) map.delete(key);
    while (map.size >= maxSize) {
      const oldestKey = map.keys().next().value;
      map.delete(oldestKey);
    }
    map.set(key, val);
  }

  function serializeQueryKey(params) {
    const sp = new URLSearchParams();
    Object.keys(params || {})
      .sort()
      .forEach((k) => {
        const v = params[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          sp.set(k, String(v).trim());
        }
      });
    return sp.toString();
  }

  async function copyTextToClipboard(text) {
    if (window.isSecureContext && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '0';
      ta.style.width = '1px';
      ta.style.height = '1px';
      ta.style.padding = '0';
      ta.style.border = '0';
      ta.style.opacity = '0';
      ta.style.fontSize = '16px';
      document.body.appendChild(ta);
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  function buildShareableFilterUrl(detailId) {
    const url = new URL(window.location.origin + window.location.pathname);
    if (detailId) {
      url.searchParams.set('detail', detailId);
      return url.toString();
    }
    const params = buildActiveQueryParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v === undefined || v === null) return;
      const s = String(v).trim();
      if (!s) return;
      if (k === 'sort_by' && s === 'no_urut') return;
      url.searchParams.set(k, s);
    });
    if (state.limit && state.limit !== 20) {
      url.searchParams.set('limit', String(state.limit));
    }
    if (state.page > 1) {
      url.searchParams.set('page', String(state.page));
    }
    return url.toString();
  }

  function syncStateToUrl() {
    try {
      const url = new URL(buildShareableFilterUrl());
      if (state.activeDetailId) {
        url.searchParams.set('detail', state.activeDetailId);
      }
      const next = url.pathname + (url.search ? url.search : '');
      const current = window.location.pathname + window.location.search;
      if (next !== current) {
        window.history.replaceState(null, '', next);
      }
    } catch (e) {}
  }

  function restoreStateFromUrl() {
    let initialDetailId = '';
    try {
      const sp = new URLSearchParams(window.location.search);
      const strKeys = ['q', 'instansi', 'jurusan', 'eselon1', 'jabatan', 'lokasi', 'jenjang', 'jenis_formasi', 'keketatan_2024'];
      strKeys.forEach((k) => {
        const val = sp.get(k);
        if (val !== null && val.trim() !== '') {
          state[k] = val.trim();
        }
      });

      const skbModeRaw = (sp.get('skb_mode') || '').trim().toLowerCase();
      if (skbModeRaw && SKB_MODE_LABELS[skbModeRaw]) {
        state.skb_mode = skbModeRaw;
      }

      const skbHasRaw = (sp.get('skb_has') || '').trim();
      const skbExRaw = (sp.get('skb_exclude') || '').trim();
      if (skbExRaw) {
        state.skb_tag_logic = 'exclude';
        state.skb_tags = skbExRaw.split(',').map((t) => t.trim().toLowerCase()).filter((t) => SKB_TAG_LABELS[t]);
      } else if (skbHasRaw) {
        state.skb_tag_logic = 'has';
        state.skb_tags = skbHasRaw.split(',').map((t) => t.trim().toLowerCase()).filter((t) => SKB_TAG_LABELS[t]);
      }

      const minKuotaRaw = (sp.get('min_kuota') || '').trim();
      if (/^\d+$/.test(minKuotaRaw)) {
        const mkSel = $('filter-min-kuota');
        const allowedMk = mkSel ? Array.from(mkSel.options).map((o) => o.value).filter(Boolean) : [];
        if (!allowedMk.length || allowedMk.includes(minKuotaRaw)) {
          state.min_kuota = minKuotaRaw;
        }
      }

      const sortRaw = (sp.get('sort_by') || '').trim();
      if (sortRaw) {
        const sortSel = $('filter-sort');
        const allowedSort = sortSel ? Array.from(sortSel.options).map((o) => o.value) : [];
        if (!allowedSort.length || allowedSort.includes(sortRaw)) {
          state.sort_by = sortRaw;
        }
      }

      const limitRaw = parseInt(sp.get('limit') || '', 10);
      if ([20, 50, 100].includes(limitRaw)) {
        state.limit = limitRaw;
      }

      const pageRaw = parseInt(sp.get('page') || '', 10);
      if (Number.isFinite(pageRaw) && pageRaw > 0) {
        state.page = pageRaw;
      }
      initialDetailId = (sp.get('detail') || '').trim();
      if (initialDetailId) {
        state.activeDetailId = initialDetailId;
      }

      if ($('filter-q')) $('filter-q').value = state.q;
      if ($('filter-jurusan')) $('filter-jurusan').value = state.jurusan;
      if ($('filter-lokasi')) $('filter-lokasi').value = state.lokasi;
      if ($('filter-min-kuota')) $('filter-min-kuota').value = state.min_kuota;
      if ($('filter-keketatan-2024')) $('filter-keketatan-2024').value = state.keketatan_2024;
      if ($('filter-skb-mode')) $('filter-skb-mode').value = state.skb_mode;
      if ($('filter-sort') && state.sort_by) $('filter-sort').value = state.sort_by;
      if ($('page-size-select')) $('page-size-select').value = String(state.limit);
    } catch (e) {}
    return initialDetailId;
  }

  function buildSavedSummaryText(items) {
    const lines = [
      'Daftar Formasi Tersimpan — CPNS 2026 (cpns.eurekaa.my.id)',
      'Total: ' + items.length + ' formasi',
      '',
    ];
    items.forEach((it, idx) => {
      const p = it.persyaratan_daftar || {};
      const gaji = it.gaji_min > 0 ? formatSalaryRange(it.gaji_min, it.gaji_max) : 'Belum rilis';
      lines.push((idx + 1) + '. ' + it.jabatan_nm + ' — ' + it.instansi_nm);
      lines.push('   Unit: ' + (it.unit_eselon1 || '—') + ' | Penempatan: ' + (it.lokasi_nm || '—'));
      lines.push('   Alokasi: ' + formatQuota(it.jumlah_formasi) + ' | Jenjang: ' + (it.jenjang || '—') + (it.jenis_formasi ? ' | Jalur: ' + it.jenis_formasi : ''));
      lines.push('   Gaji Resmi: ' + gaji);
      if (p.usia_formasi || p.usia_ringkas || p.ipk_minimal) {
        const reqParts = [];
        if (p.usia_formasi || p.usia_ringkas) reqParts.push('Usia: ' + (p.usia_formasi || p.usia_ringkas));
        if (p.ipk_minimal) reqParts.push('IPK: ' + p.ipk_minimal);
        lines.push('   Syarat: ' + reqParts.join(' | '));
      }
      const groups = buildChecklistGroups(p);
      if (groups.length) {
        const savedMap = getFormasiChecklist(it.formasi_id);
        let total = 0;
        let done = 0;
        const missing = [];
        groups.forEach((g) => {
          g.items.forEach((chk) => {
            total += 1;
            if (savedMap[chk.key]) done += 1;
            else missing.push(chk.text);
          });
        });
        lines.push('   Checklist Berkas: ' + done + '/' + total + ' siap');
        if (missing.length) {
          const shown = missing.slice(0, 4).join('; ');
          lines.push('   Belum siap: ' + shown + (missing.length > 4 ? ' (+' + (missing.length - 4) + ' lainnya)' : ''));
        }
      }
      const docs = Array.isArray(p.dokumen_pdf) ? p.dokumen_pdf.filter((d) => d && isSafeHttpUrl(d.url)) : [];
      if (docs.length) {
        lines.push('   PDF Resmi: ' + docs[0].url.trim());
      }
      lines.push('   Detail: ' + buildShareableFilterUrl(it.formasi_id));
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  async function loadStats() {
    try {
      const d = await apiGet('/stats');
      state.hasApplicantData = !!d.has_applicant_data;
      state.hasSalaryData = !!d.has_salary_data;
      state.distinctInstansi = Number(d.distinct_instansi) || 22;
      $('kpi-total-rows').textContent = formatInt(d.total_formasi_rows);
      $('kpi-total-kuota').textContent = formatInt(d.total_kuota) + ' kursi';
      $('kpi-total-instansi').textContent = formatInt(d.distinct_instansi) + ' instansi';
      const bknSum = d.bkn_pelamar_summary || null;
      if (d.has_applicant_data) {
        $('kpi-total-pelamar').textContent = formatInt(d.total_pelamar);
      } else if (bknSum && bknSum.total_pelamar > 0) {
        $('kpi-total-pelamar').textContent = formatInt(bknSum.total_pelamar);
      } else {
        $('kpi-total-pelamar').textContent = '—';
      }
      if ($('btn-preset-all')) {
        $('btn-preset-all').textContent = 'Semua (' + formatInt(d.total_formasi_rows) + ')';
      }
      if ($('analytics-jabatan-meta')) {
        $('analytics-jabatan-meta').textContent = 'Total ' + formatInt(d.total_kuota) + ' kursi';
      }
      if ($('telemetry-active-instansi') && !state.instansi && !state.only_saved) {
        $('telemetry-active-instansi').textContent = 'Semua Instansi (' + formatInt(d.distinct_instansi) + ' K/L)';
      }
      $('kpi-median-gaji').textContent =
        d.has_salary_data && d.median_gaji_min
          ? formatRp(d.median_gaji_min)
          : '—';
      if (d.has_applicant_data && d.avg_rasio !== null) {
        $('kpi-avg-rasio').textContent = '1 : ' + d.avg_rasio;
      } else if (bknSum && bknSum.total_submit !== undefined && bknSum.total_submit !== null) {
        $('kpi-avg-rasio').textContent = formatInt(bknSum.total_submit);
      } else {
        $('kpi-avg-rasio').textContent = '—';
      }
    } catch (err) {
      showToast('Gagal memuat statistik ringkasan 2026.', 'warn');
    }
  }

  function renderBknCrowdBadge(status) {
    if (!status) return '';
    const cls = status === 'Masih Sepi'
      ? 'badge-loose'
      : status === 'Sangat Ramai'
      ? 'badge-tight'
      : status === 'Ramai'
      ? 'badge-mod'
      : 'badge-neutral';
    return '<span class="badge ' + cls + '">' + escapeHtml(status) + '</span>';
  }

  function updateAgencyBknTelemetry() {
    const el = $('telemetry-bkn-agency');
    if (!el) return;
    const data = state.bknPelamarData;
    if (!data || !data.available || !state.instansi || state.only_saved) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    const target = state.instansi.trim().toLowerCase();
    const match = (data.items || []).find(
      (it) => String(it.instansi_nm || '').trim().toLowerCase() === target
    );
    if (!match) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    const ratioStr = match.rasio_pelamar !== null && match.rasio_pelamar !== undefined
      ? Number(match.rasio_pelamar).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '× kuota'
      : '—';
    el.textContent =
      'BKN (' +
      (data.as_of_label || 'resmi') +
      '): ' +
      formatInt(match.pelamar) +
      ' pelamar • ' +
      formatInt(match.submit) +
      ' submit (' +
      ratioStr +
      ')';
    el.classList.remove('hidden');
  }

  function renderBknPelamarPanel() {
    const sec = $('bkn-pelamar-section');
    const data = state.bknPelamarData;
    if (!sec || !data || !data.available || !Array.isArray(data.items) || !data.items.length) {
      if (sec) sec.classList.add('hidden');
      return;
    }
    sec.classList.remove('hidden');
    sec.classList.toggle('is-open', state.bknPelamarOpen);

    if ($('bkn-pelamar-asof')) $('bkn-pelamar-asof').textContent = 'Per ' + (data.as_of_label || '—');
    if ($('bkn-pelamar-total')) $('bkn-pelamar-total').textContent = formatInt(data.total_pelamar);
    if ($('bkn-pelamar-submit')) {
      $('bkn-pelamar-submit').textContent =
        formatInt(data.total_submit) +
        ' (' +
        Number(data.submit_pct || 0).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) +
        '%)';
    }
    if ($('bkn-pelamar-avg-ratio')) {
      $('bkn-pelamar-avg-ratio').textContent =
        data.avg_rasio_pelamar !== null && data.avg_rasio_pelamar !== undefined
          ? Number(data.avg_rasio_pelamar).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '× kuota'
          : '—';
    }
    if ($('bkn-toggle-label')) {
      $('bkn-toggle-label').textContent = state.bknPelamarOpen
        ? 'Tutup Rincian'
        : 'Lihat ' + formatInt(data.agency_count || data.items.length) + ' Instansi';
    }
    if ($('btn-toggle-bkn-pelamar')) {
      $('btn-toggle-bkn-pelamar').setAttribute('aria-expanded', String(state.bknPelamarOpen));
    }
    if ($('bkn-pelamar-drawer')) {
      $('bkn-pelamar-drawer').classList.toggle('hidden', !state.bknPelamarOpen);
    }
    if ($('bkn-pelamar-note')) {
      $('bkn-pelamar-note').textContent =
        (data.scope_note || '') + ' (Update: ' + (data.as_of_label || '—') + ')';
    }
    if ($('bkn-pelamar-source-link') && data.source_url && isSafeHttpUrl(data.source_url)) {
      $('bkn-pelamar-source-link').href = data.source_url.trim();
    }

    document.querySelectorAll('[data-bkn-sort]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.getAttribute('data-bkn-sort') === state.bknPelamarSort);
    });

    const tbody = $('bkn-pelamar-tbody');
    if (!tbody || !state.bknPelamarOpen) {
      updateAgencyBknTelemetry();
      return;
    }

    const sorted = data.items.slice();
    const s = state.bknPelamarSort;
    if (s === 'pelamar_asc') sorted.sort((a, b) => a.pelamar - b.pelamar || a.submit - b.submit);
    else if (s === 'rasio_desc') sorted.sort((a, b) => (b.rasio_pelamar ?? -1) - (a.rasio_pelamar ?? -1));
    else if (s === 'rasio_asc') sorted.sort((a, b) => (a.rasio_pelamar ?? 1e9) - (b.rasio_pelamar ?? 1e9));
    else if (s === 'submit_desc') sorted.sort((a, b) => b.submit - a.submit || b.pelamar - a.pelamar);
    else sorted.sort((a, b) => b.pelamar - a.pelamar || b.submit - a.submit);

    const activeInstLower = String(state.instansi || '').trim().toLowerCase();
    tbody.innerHTML = sorted
      .map((it, idx) => {
        const pct = Math.min(100, Math.max(0, Number(it.submit_pct || 0)));
        const pctStr = pct.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
        const ratioStr = it.rasio_pelamar !== null && it.rasio_pelamar !== undefined
          ? Number(it.rasio_pelamar).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '×'
          : '—';
        const isActive = activeInstLower && String(it.instansi_nm || '').trim().toLowerCase() === activeInstLower;
        return (
          '<tr class="' + (isActive ? 'is-active-agency' : '') + '">' +
          '<td style="color:var(--color-text-muted);">' + (idx + 1) + '</td>' +
          '<td><button type="button" class="bkn-agency-btn" data-bkn-pick-instansi="' + escapeHtml(it.instansi_nm) + '">' +
          escapeHtml(it.instansi_nm) +
          '</button><span class="bkn-sub-meta">' + formatInt(it.formasi_count) + ' baris formasi</span></td>' +
          '<td class="col-num"><strong>' + formatInt(it.pelamar) + '</strong></td>' +
          '<td class="col-num"><strong>' + formatInt(it.submit) + '</strong><span class="bkn-sub-meta">' + pctStr + '</span>' +
          '<div class="bkn-submit-track" aria-hidden="true"><div class="bkn-submit-fill" style="width:' + pct.toFixed(1) + '%;"></div></div></td>' +
          '<td class="col-num">' + formatInt(it.total_kuota) + '</td>' +
          '<td class="col-num"><strong>' + escapeHtml(ratioStr) + '</strong><span class="bkn-sub-meta">pelamar/kursi</span></td>' +
          '<td class="col-center">' + renderBknCrowdBadge(it.status_ramai) + '</td>' +
          '</tr>'
        );
      })
      .join('');

    updateAgencyBknTelemetry();
  }

  async function loadBknPelamarInstansi() {
    try {
      const data = await apiGet('/pelamar-instansi');
      state.bknPelamarData = data;
      renderBknPelamarPanel();
    } catch (err) {
      // Non-fatal: keep panel hidden if unavailable
    }
  }

  async function loadFilters() {
    try {
      const f = await apiGet('/filters');
      const instSel = $('filter-instansi');
      if (instSel) {
        const curInst = instSel.value;
        const instList = f.instansi_summary || (f.instansi || []).map((nm) => ({ instansi_nm: nm, total_kuota: null }));
        instSel.innerHTML = '<option value="">Semua Instansi (' + instList.length + ')</option>';
        instList.forEach((item) => {
          const opt = document.createElement('option');
          opt.value = item.instansi_nm;
          if (item.known_kuota_cnt === 0) {
            opt.textContent = item.instansi_nm + ' (' + formatInt(item.formasi_count) + ' baris • kuota —)';
          } else {
            opt.textContent = item.total_kuota !== null
              ? item.instansi_nm + ' (' + formatInt(item.total_kuota) + ' kursi)'
              : item.instansi_nm;
          }
          instSel.appendChild(opt);
        });
        instSel.value = state.instansi || curInst;
        if ($('badge-instansi-count')) {
          $('badge-instansi-count').textContent = instList.length + ' instansi';
        }
      }

      const eselSel = $('filter-eselon1');
      if (eselSel) {
        const cur = eselSel.value;
        eselSel.innerHTML = '<option value="">Semua Unit Eselon I (' + f.unit_eselon1.length + ')</option>';
        f.unit_eselon1.forEach((item) => {
          const opt = document.createElement('option');
          opt.value = item.unit_eselon1;
          opt.textContent = item.known_kuota_cnt === 0
            ? item.unit_eselon1 + ' (' + formatInt(item.formasi_count) + ' baris • kuota —)'
            : item.unit_eselon1 + ' (' + formatInt(item.total_kuota) + ' kursi)';
          eselSel.appendChild(opt);
        });
        eselSel.value = state.eselon1 || cur;
        if ($('badge-eselon1-count')) {
          $('badge-eselon1-count').textContent = f.unit_eselon1.length + ' unit';
        }
      }

      const jabSel = $('filter-jabatan');
      if (jabSel) {
        const cur = jabSel.value;
        jabSel.innerHTML = '<option value="">Semua Jabatan (' + f.jabatan.length + ')</option>';
        f.jabatan.forEach((item) => {
          const opt = document.createElement('option');
          opt.value = item.jabatan_nm;
          opt.textContent = item.known_kuota_cnt === 0
            ? item.jabatan_nm + ' (' + formatInt(item.formasi_count) + ' • kuota —)'
            : item.jabatan_nm + ' (' + formatInt(item.total_kuota) + ')';
          jabSel.appendChild(opt);
        });
        jabSel.value = state.jabatan || cur;
        if ($('badge-jabatan-count')) {
          $('badge-jabatan-count').textContent = f.jabatan.length + ' jabatan';
        }
      }

      const jenjSel = $('filter-jenjang');
      if (jenjSel) {
        const cur = jenjSel.value;
        jenjSel.innerHTML = '<option value="">Semua Jenjang</option>';
        f.jenjang.forEach((j) => {
          const opt = document.createElement('option');
          opt.value = j;
          opt.textContent = j;
          jenjSel.appendChild(opt);
        });
        jenjSel.value = state.jenjang || cur;
      }

      const jenisSel = $('filter-jenis-formasi');
      if (jenisSel) {
        const curJenis = jenisSel.value;
        const jList = f.jenis_formasi || [];
        if (f.has_jenis_formasi && jList.length) {
          jenisSel.disabled = false;
          jenisSel.style.opacity = '';
          jenisSel.style.cursor = '';
          jenisSel.innerHTML = '<option value="">Semua Jalur</option>';
          jList.forEach((jf) => {
            const opt = document.createElement('option');
            opt.value = jf;
            opt.textContent = jf;
            jenisSel.appendChild(opt);
          });
          jenisSel.value = state.jenis_formasi || curJenis;
        } else {
          jenisSel.disabled = true;
          jenisSel.style.opacity = '0.58';
          jenisSel.style.cursor = 'not-allowed';
          jenisSel.innerHTML = '<option value="">— Belum rilis</option>';
        }
      }

      const k24Sel = $('filter-keketatan-2024');
      if (k24Sel) {
        const curK24 = k24Sel.value;
        const k24List = f.status_keketatan_2024 || [];
        k24Sel.innerHTML = '<option value="">Semua Pembanding 2024</option>';
        k24List.forEach((item) => {
          const opt = document.createElement('option');
          opt.value = item.status;
          opt.textContent = item.status + ' (' + formatInt(item.formasi_count) + ' baris)';
          k24Sel.appendChild(opt);
        });
        if ((f.unmatched_2024_count || 0) > 0) {
          const optNone = document.createElement('option');
          optNone.value = '__NONE__';
          optNone.textContent = 'Tanpa Pembanding 2024 (' + formatInt(f.unmatched_2024_count) + ' baris)';
          k24Sel.appendChild(optNone);
        }
        k24Sel.value = state.keketatan_2024 || curK24;
      }

      const skbModeSel = $('filter-skb-mode');
      if (skbModeSel && Array.isArray(f.skb_modes) && f.skb_modes.length) {
        const curMode = state.skb_mode || skbModeSel.value;
        skbModeSel.innerHTML = '<option value="">Semua Jenis SKB</option>';
        f.skb_modes.forEach((m) => {
          const opt = document.createElement('option');
          opt.value = m.value;
          opt.textContent = m.label + ' (' + formatInt(m.formasi_count) + ' baris)';
          skbModeSel.appendChild(opt);
        });
        skbModeSel.value = curMode;
      }

      const skbTagsWrap = $('filter-skb-tags-list');
      if (skbTagsWrap && Array.isArray(f.skb_tags)) {
        skbTagsWrap.innerHTML = f.skb_tags
          .map((t) => {
            const checked = state.skb_tags.includes(t.value);
            return (
              '<label class="skb-check-pill' +
              (checked ? ' is-checked' + (state.skb_tag_logic === 'exclude' ? ' is-exclude' : '') : '') +
              '">' +
              '<input type="checkbox" value="' +
              escapeHtml(t.value) +
              '"' +
              (checked ? ' checked' : '') +
              ' />' +
              '<span>' +
              escapeHtml(t.label) +
              '</span>' +
              '<span class="skb-check-count">(' +
              formatInt(t.formasi_count) +
              ')</span>' +
              '</label>'
            );
          })
          .join('');
      }
      syncSkbChecklistUi();
    } catch (err) {
      showToast('Gagal memuat daftar filter CPNS 2026.', 'warn');
    }
  }

  function handleJurusanInput(val) {
    clearTimeout(jurusanTimer);
    if (state.jurusanAbortController) {
      state.jurusanAbortController.abort();
      state.jurusanAbortController = null;
    }
    jurusanTimer = setTimeout(async () => {
      const pop = $('jurusan-popover');
      if (!pop) return;
      const controller = new AbortController();
      state.jurusanAbortController = controller;
      try {
        const items = await apiGet('/filters/jurusan', { q: val, limit: 25 }, { signal: controller.signal });
        if (state.jurusanAbortController !== controller) return;
        if (!items.length) {
          pop.innerHTML = '<div class="autocomplete-empty">Program studi tidak ditemukan</div>';
        } else {
          pop.innerHTML = items
            .map(
              (it) =>
                '<button type="button" role="option" class="autocomplete-item" data-val="' +
                escapeHtml(it.jurusan_nm) +
                '">' +
                '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
                escapeHtml(it.jurusan_nm) +
                '</span>' +
                '<span class="num" style="font-size:0.75rem;color:var(--color-accent-ink);">' +
                formatInt(it.total_kuota) +
                ' kursi</span></button>'
            )
            .join('');
        }
        pop.classList.remove('hidden');
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        pop.classList.add('hidden');
      }
    }, 180);
  }

  function updateClearButtons() {
    if ($('btn-clear-q')) $('btn-clear-q').classList.toggle('hidden', !state.q);
    if ($('btn-clear-jurusan')) $('btn-clear-jurusan').classList.toggle('hidden', !state.jurusan);
    if ($('btn-clear-lokasi')) $('btn-clear-lokasi').classList.toggle('hidden', !state.lokasi);
  }

  function syncSkbChecklistUi() {
    const isEx = state.skb_tag_logic === 'exclude';
    const hasBtn = $('btn-skb-logic-has');
    const exBtn = $('btn-skb-logic-exclude');
    if (hasBtn) {
      hasBtn.classList.toggle('is-active', !isEx);
      hasBtn.setAttribute('aria-pressed', String(!isEx));
    }
    if (exBtn) {
      exBtn.classList.toggle('is-active', isEx);
      exBtn.setAttribute('aria-pressed', String(isEx));
    }
    const wrap = $('filter-skb-tags-list');
    if (wrap) {
      wrap.querySelectorAll('label.skb-check-pill').forEach((lbl) => {
        const cb = lbl.querySelector('input[type="checkbox"]');
        if (!cb) return;
        const checked = state.skb_tags.includes(cb.value);
        cb.checked = checked;
        lbl.classList.toggle('is-checked', checked);
        lbl.classList.toggle('is-exclude', checked && isEx);
      });
    }
  }

  function syncPresetHighlight() {
    document.querySelectorAll('.preset-chip').forEach((btn) => {
      const p = btn.getAttribute('data-preset');
      let active = false;
      if (p === 'saved') {
        active = state.only_saved;
      } else if (!state.only_saved) {
        if (p === 'all' && !state.instansi && !state.jenjang && !state.jenis_formasi && !state.min_kuota && !state.keketatan_2024 && !state.skb_mode && !state.skb_tags.length && !state.eselon1 && !state.jabatan && !state.jurusan && !state.q && !state.lokasi) {
          active = true;
        } else if (p === 'skb_cat_only' && state.skb_mode === 'cat_only' && !state.skb_tags.length) {
          active = true;
        } else if (p === 'sma' && state.jenjang === 'SMA/SMK') {
          active = true;
        } else if (p === 's1' && state.jenjang === 'D-IV/S-1') {
          active = true;
        } else if (p === 'd3' && state.jenjang === 'D-III') {
          active = true;
        } else if (p === 'big_kuota' && String(state.min_kuota) === '10') {
          active = true;
        }
      }
      btn.classList.toggle('is-active', active);
    });
  }

  function renderActiveChips() {
    const bar = $('active-chips-bar');
    const list = $('active-chips-list');
    if (!bar || !list) return;

    const chips = [];
    if (state.only_saved) {
      chips.push({ key: 'saved', label: 'Mode: Tersimpan (' + state.bookmarks.length + ')' });
    } else {
      if (state.q) chips.push({ key: 'q', label: 'Cari: "' + state.q + '"' });
      if (state.instansi) chips.push({ key: 'instansi', label: 'Instansi: ' + state.instansi });
      if (state.jurusan) chips.push({ key: 'jurusan', label: 'Prodi: ' + state.jurusan });
      if (state.eselon1) chips.push({ key: 'eselon1', label: 'Unit: ' + state.eselon1 });
      if (state.jabatan) chips.push({ key: 'jabatan', label: 'Jabatan: ' + state.jabatan });
      if (state.lokasi) chips.push({ key: 'lokasi', label: 'Penempatan: ' + state.lokasi });
      if (state.jenjang) chips.push({ key: 'jenjang', label: 'Jenjang: ' + state.jenjang });
      if (state.jenis_formasi) chips.push({ key: 'jenis_formasi', label: 'Jalur: ' + state.jenis_formasi });
      if (state.min_kuota) chips.push({ key: 'min_kuota', label: 'Alokasi >= ' + state.min_kuota });
      if (state.keketatan_2024) {
        chips.push({
          key: 'keketatan_2024',
          label: 'Keketatan 2024: ' + (state.keketatan_2024 === '__NONE__' ? 'Tanpa Pembanding' : state.keketatan_2024),
        });
      }
      if (state.skb_mode) {
        chips.push({
          key: 'skb_mode',
          label: 'SKB: ' + (SKB_MODE_LABELS[state.skb_mode] || state.skb_mode),
        });
      }
      if (Array.isArray(state.skb_tags) && state.skb_tags.length) {
        const prefix = state.skb_tag_logic === 'exclude' ? 'Hindari SKB: ' : 'Ada SKB: ';
        state.skb_tags.forEach((tag) => {
          chips.push({
            key: 'skb_tag:' + tag,
            label: prefix + (SKB_TAG_LABELS[tag] || tag),
          });
        });
      }
    }
    if ($('telemetry-active-instansi')) {
      $('telemetry-active-instansi').textContent = state.only_saved
        ? 'Mode Tersimpan (' + state.bookmarks.length + ')'
        : state.instansi || 'Semua Instansi (' + formatInt(state.distinctInstansi) + ' K/L)';
    }
    updateAgencyBknTelemetry();
    if (state.bknPelamarOpen) renderBknPelamarPanel();

    if (!chips.length) {
      bar.classList.add('hidden');
      list.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    list.innerHTML = chips
      .map(
        (c) =>
          '<button type="button" class="filter-chip" data-clear-key="' +
          escapeHtml(c.key) +
          '">' +
          '<span>' +
          escapeHtml(c.label) +
          '</span><span aria-hidden="true">×</span></button>'
      )
      .join('');
  }

  function sortSavedItems(items, sortBy) {
    const arr = items.slice();
    const numAsc = (a, b, fn) => {
      const va = fn(a);
      const vb = fn(b);
      if (va === null || va === undefined) return vb === null || vb === undefined ? 0 : 1;
      if (vb === null || vb === undefined) return -1;
      return va - vb;
    };
    const numDesc = (a, b, fn) => {
      const va = fn(a);
      const vb = fn(b);
      if (va === null || va === undefined) return vb === null || vb === undefined ? 0 : 1;
      if (vb === null || vb === undefined) return -1;
      return vb - va;
    };
    if (sortBy === 'kuota_desc') arr.sort((a, b) => numDesc(a, b, (x) => x.jumlah_formasi));
    else if (sortBy === 'kuota_asc') arr.sort((a, b) => numAsc(a, b, (x) => x.jumlah_formasi));
    else if (sortBy === 'jabatan_asc') arr.sort((a, b) => String(a.jabatan_nm || '').localeCompare(String(b.jabatan_nm || '')));
    else if (sortBy === 'eselon1_asc') arr.sort((a, b) => String(a.unit_eselon1 || '').localeCompare(String(b.unit_eselon1 || '')));
    else if (sortBy === 'gaji_desc') arr.sort((a, b) => numDesc(a, b, (x) => x.gaji_max));
    else if (sortBy === 'rasio_2024_asc') arr.sort((a, b) => numAsc(a, b, (x) => x.rasio_2024));
    else if (sortBy === 'rasio_2024_desc') arr.sort((a, b) => numDesc(a, b, (x) => x.rasio_2024));
    return arr;
  }

  function pruneOrphanedBookmarks(returnedItems) {
    if (!Array.isArray(returnedItems)) return;
    const validSet = new Set(returnedItems.map((it) => it.formasi_id));
    const pruned = state.bookmarks.filter((id) => validSet.has(id));
    if (pruned.length !== state.bookmarks.length) {
      state.bookmarks = pruned;
      saveBookmarks();
    }
  }

  async function loadFormasiTable() {
    if (state.tableAbortController) {
      state.tableAbortController.abort();
    }
    const controller = new AbortController();
    state.tableAbortController = controller;

    const loader = $('table-loading-indicator');
    updateClearButtons();
    syncPresetHighlight();
    renderActiveChips();
    syncStateToUrl();

    const queryParams = state.only_saved
      ? null
      : {
          ...buildActiveQueryParams(),
          page: state.page,
          limit: state.limit,
        };
    const cacheKey = queryParams ? serializeQueryKey(queryParams) : null;
    const cachedRes = cacheKey ? state.tableCache.get(cacheKey) : null;

    if (loader && !cachedRes) loader.classList.remove('hidden');

    try {
      if (state.only_saved) {
        if (!state.bookmarks.length) {
          state.currentItems = [];
          state.total = 0;
          state.totalKuotaFiltered = 0;
          state.totalPages = 1;
        } else {
          const items = await apiGet('/formasi-batch', { ids: state.bookmarks.join(',') }, { signal: controller.signal });
          if (state.tableAbortController !== controller) return;
          pruneOrphanedBookmarks(items);
          const sorted = sortSavedItems(items, state.sort_by);
          state.currentItems = sorted;
          state.total = sorted.length;
          state.totalKuotaFiltered = sorted.reduce((acc, it) => acc + (it.jumlah_formasi || 0), 0);
          state.totalPages = 1;
          renderActiveChips();
        }
      } else {
        const res = cachedRes || (await apiGet('/formasi', queryParams, { signal: controller.signal }));
        if (state.tableAbortController !== controller) return;
        if (!cachedRes && cacheKey) {
          cacheSetLru(state.tableCache, cacheKey, res, 60);
        }
        state.currentItems = res.items || [];
        state.total = res.total || 0;
        state.totalKuotaFiltered = res.total_kuota_filtered || 0;
        state.totalPages = res.total_pages || 1;
      }

      $('telemetry-filtered-rows').textContent = formatInt(state.total);
      $('telemetry-filtered-kuota').textContent = formatInt(state.totalKuotaFiltered);
      renderCurrentView();
      renderPagination();
      if (state.analyticsOpen && !state.only_saved) {
        loadAnalytics();
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showToast('Gagal memuat daftar formasi CPNS 2026.', 'warn');
    } finally {
      if (loader && state.tableAbortController === controller) loader.classList.add('hidden');
    }
  }

  function renderMajorTagsHtml(majors, formasiId) {
    if (!majors || !majors.length) return '<span class="muted-note">—</span>';
    const shown = majors.slice(0, 3);
    const hiddenCount = majors.length - shown.length;
    let html = '<div class="major-tag-list">';
    shown.forEach((m) => {
      html += '<span class="major-tag">' + escapeHtml(m) + '</span>';
    });
    if (hiddenCount > 0) {
      html +=
        '<button type="button" class="major-more-btn" data-open-detail="' +
        escapeHtml(formasiId) +
        '">+' +
        hiddenCount +
        ' lainnya</button>';
    }
    html += '</div>';
    return html;
  }

  function renderKeketatanBadge(item) {
    if (item.status_keketatan) {
      const st = String(item.status_keketatan);
      const cls =
        st.includes('Longgar')
          ? 'badge-loose'
          : st.includes('Ketat')
          ? 'badge-tight'
          : st === 'Tanpa Pelamar'
          ? 'badge-neutral'
          : 'badge-mod';
      return '<span class="badge ' + cls + '">' + escapeHtml(st) + '</span>';
    }
    return '<span class="badge badge-neutral" title="Menunggu data pendaftar SSCASN 2026">—</span>';
  }

  function renderCurrentView() {
    const emptyEl = $('empty-state');
    const tableWrap = $('table-view-wrap');
    const cardsWrap = $('cards-view-wrap');
    const pagBar = $('pagination-bar');
    const scrollNotice = $('mobile-scroll-notice');

    if (!state.currentItems.length) {
      emptyEl.classList.remove('hidden');
      tableWrap.classList.add('hidden');
      cardsWrap.classList.add('hidden');
      pagBar.classList.add('hidden');
      if (scrollNotice) scrollNotice.classList.add('hidden');
      return;
    }

    emptyEl.classList.add('hidden');
    pagBar.classList.remove('hidden');

    const isCards = state.viewMode === 'cards';
    $('btn-view-table').classList.toggle('is-active', !isCards);
    $('btn-view-cards').classList.toggle('is-active', isCards);
    $('btn-view-table').setAttribute('aria-pressed', String(!isCards));
    $('btn-view-cards').setAttribute('aria-pressed', String(isCards));

    tableWrap.classList.toggle('hidden', isCards);
    cardsWrap.classList.toggle('hidden', !isCards);
    if (scrollNotice) scrollNotice.classList.toggle('hidden', isCards);

    if (isCards) {
      renderMobileCards();
    } else {
      renderTableRows();
    }
  }

  function renderTableRows() {
    const tbody = $('table-tbody');
    tbody.innerHTML = state.currentItems
      .map((item) => {
        const saved = state.bookmarks.includes(item.formasi_id);
        const hasQuota = item.jumlah_formasi !== null && item.jumlah_formasi !== undefined;
        const pelamarSub = !hasQuota
          ? 'Kuota belum rilis'
          : (item.jumlah_pelamar !== null && item.jumlah_pelamar !== undefined
              ? formatInt(item.jumlah_pelamar) + ' pelamar'
              : 'Pelamar: —');
        const isSscasnSalary = (item.sumber_dokumen || '').includes('SSCASN');
        const gajiHtml =
          item.gaji_min && item.gaji_min > 0
            ? '<div class="salary-range">' + formatSalaryRange(item.gaji_min, item.gaji_max) + '</div><div class="salary-sub" style="color:var(--color-accent-ink);">' + (isSscasnSalary ? 'Resmi BKN' : 'Resmi Instansi') + '</div>'
            : '<div class="salary-range" style="color:var(--color-text-muted);">—</div><div class="salary-sub">Belum rilis</div>';
        const jalurHtml = item.jenis_formasi
          ? '<span class="badge badge-accent">' + escapeHtml(item.jenis_formasi) + '</span>'
          : '<span class="badge badge-neutral">Jalur: —</span>';

        return (
          '<tr>' +
          '<td class="row-idx">#' +
          escapeHtml(item.no_urut) +
          '</td>' +
          '<td>' +
          '<div class="jabatan-title">' +
          escapeHtml(item.jabatan_nm) +
          '</div>' +
          '<div class="agency-name" style="margin-top:3px;">' +
          escapeHtml(item.unit_eselon1) +
          '</div>' +
          '<div class="jabatan-meta">' +
          '<span class="badge badge-accent">' +
          escapeHtml(item.jenjang) +
          '</span>' +
          jalurHtml +
          renderSkbBadge(item) +
          '<code class="uuid-code">' +
          escapeHtml(item.formasi_id) +
          '</code>' +
          '</div>' +
          '</td>' +
          '<td>' +
          '<div class="agency-name">' +
          escapeHtml(item.instansi_nm) +
          ' (' +
          escapeHtml(item.kategori_instansi) +
          ')</div>' +
          '<div class="location-line">' +
          escapeHtml(item.lokasi_nm) +
          '</div>' +
          '</td>' +
          '<td>' +
          renderMajorTagsHtml(item.jurusan_list, item.formasi_id) +
          '</td>' +
          '<td class="col-num">' +
          '<div class="quota-num">' +
          formatQuota(item.jumlah_formasi) +
          '</div>' +
          '<div class="applicant-num">' +
          escapeHtml(pelamarSub) +
          '</div>' +
          '</td>' +
          '<td class="col-center">' +
          renderKeketatanBadge(item) +
          '</td>' +
          '<td>' +
          renderCompare2024Cell(item) +
          '</td>' +
          '<td>' +
          gajiHtml +
          '</td>' +
          '<td class="col-center">' +
          '<div class="row-actions">' +
          '<button type="button" class="bookmark-btn ' +
          (saved ? 'is-saved' : '') +
          '" data-toggle-bookmark="' +
          escapeHtml(item.formasi_id) +
          '" title="' +
          (saved ? 'Hapus dari Tersimpan' : 'Simpan ke Tersimpan') +
          '" aria-label="Simpan formasi" aria-pressed="' +
          String(saved) +
          '">★</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-open-detail="' +
          escapeHtml(item.formasi_id) +
          '">Detail</button>' +
          '</div>' +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function renderMobileCards() {
    const wrap = $('cards-view-wrap');
    wrap.innerHTML = state.currentItems
      .map((item) => {
        const saved = state.bookmarks.includes(item.formasi_id);
        const jalurBadge = item.jenis_formasi
          ? ' <span class="badge badge-neutral">' + escapeHtml(item.jenis_formasi) + '</span>'
          : '';
        return (
          '<article class="formation-card">' +
          '<div>' +
          '<div class="formation-card-top">' +
          '<div>' +
          '<span class="row-idx">#' +
          escapeHtml(item.no_urut) +
          '</span> ' +
          '<span class="badge badge-accent">' +
          escapeHtml(item.jenjang) +
          '</span>' +
          jalurBadge +
          renderSkbBadge(item) +
          '<h3 class="jabatan-title" style="margin-top:6px;">' +
          escapeHtml(item.jabatan_nm) +
          '</h3>' +
          '</div>' +
          '<button type="button" class="bookmark-btn ' +
          (saved ? 'is-saved' : '') +
          '" data-toggle-bookmark="' +
          escapeHtml(item.formasi_id) +
          '" aria-label="Simpan formasi" aria-pressed="' +
          String(saved) +
          '">★</button>' +
          '</div>' +
          '<div class="agency-name" style="margin-top:4px;font-weight:600;color:var(--color-text-primary);">' +
          escapeHtml(item.instansi_nm) +
          '</div>' +
          '<div class="agency-name" style="margin-top:2px;">' +
          escapeHtml(item.unit_eselon1) +
          '</div>' +
          '<div class="location-line">' +
          escapeHtml(item.lokasi_nm) +
          '</div>' +
          '<div style="margin-top:8px;">' +
          renderMajorTagsHtml(item.jurusan_list, item.formasi_id) +
          '</div>' +
          '<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--color-border-subtle);font-size:0.78rem;">' +
          '<span style="color:var(--color-text-muted);font-weight:600;">Pembanding 2024: </span>' +
          (item.kursi_2024 !== null && item.kursi_2024 !== undefined
            ? '<strong>' + formatInt(item.kursi_2024) + ' kursi</strong> • <strong>' + formatInt(item.pelamar_2024) + ' pelamar</strong> (' + escapeHtml(item.status_keketatan_2024 || '') + ', ' + escapeHtml(formatRasio2024(item)) + ')'
            : '<span class="muted-note">Tidak ada pembanding di 2024</span>') +
          '</div>' +
          '</div>' +
          '<div>' +
          '<div class="formation-card-metrics">' +
          '<div><div class="metric-pair-label">Alokasi CPNS</div><div class="metric-pair-val">' +
          formatQuota(item.jumlah_formasi) +
          '</div></div>' +
          '<div><div class="metric-pair-label">Pelamar / Rasio</div><div class="metric-pair-val">' +
          (item.jumlah_pelamar !== null ? formatInt(item.jumlah_pelamar) : '— (Belum rilis)') +
          '</div></div>' +
          '<div><div class="metric-pair-label">Gaji Resmi</div><div class="metric-pair-val">' +
          formatSalaryRange(item.gaji_min, item.gaji_max) +
          '</div></div>' +
          '<div style="display:flex;align-items:flex-end;justify-content:flex-end;">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-open-detail="' +
          escapeHtml(item.formasi_id) +
          '">Lihat Detail</button>' +
          '</div>' +
          '</div>' +
          '</div>' +
          '</article>'
        );
      })
      .join('');
  }

  function renderPagination() {
    const sum = $('pagination-summary');
    const ctrl = $('pagination-controls');
    if (state.only_saved) {
      sum.textContent = 'Menampilkan ' + state.total + ' formasi tersimpan';
      ctrl.innerHTML = '';
      return;
    }
    const start = state.total === 0 ? 0 : (state.page - 1) * state.limit + 1;
    const end = Math.min(state.total, state.page * state.limit);
    sum.textContent =
      'Menampilkan ' + formatInt(start) + '–' + formatInt(end) + ' dari ' + formatInt(state.total) + ' baris';

    if (state.totalPages <= 1) {
      ctrl.innerHTML = '';
      return;
    }

    const pages = [];
    pages.push(1);
    for (let p = Math.max(2, state.page - 2); p <= Math.min(state.totalPages - 1, state.page + 2); p++) {
      pages.push(p);
    }
    if (state.totalPages > 1) pages.push(state.totalPages);
    const uniq = Array.from(new Set(pages)).sort((a, b) => a - b);

    let html =
      '<button type="button" class="page-btn" aria-label="Halaman sebelumnya" data-page="' +
      Math.max(1, state.page - 1) +
      '"' +
      (state.page <= 1 ? ' disabled' : '') +
      '>‹</button>';

    let prev = 0;
    uniq.forEach((p) => {
      if (p - prev > 1) html += '<span style="padding:0 4px;">…</span>';
      html +=
        '<button type="button" class="page-btn ' +
        (p === state.page ? 'is-active' : '') +
        '" data-page="' +
        p +
        '">' +
        p +
        '</button>';
      prev = p;
    });

    html +=
      '<button type="button" class="page-btn" aria-label="Halaman berikutnya" data-page="' +
      Math.min(state.totalPages, state.page + 1) +
      '"' +
      (state.page >= state.totalPages ? ' disabled' : '') +
      '>›</button>';

    ctrl.innerHTML = html;
  }

  async function loadAnalytics() {
    if (state.analyticsAbortController) {
      state.analyticsAbortController.abort();
    }
    const controller = new AbortController();
    state.analyticsAbortController = controller;
    try {
      const anaParams = buildActiveQueryParams();
      delete anaParams.sort_by;
      const anaKey = serializeQueryKey(anaParams);
      if (anaKey === state.lastAnalyticsKey && $('chart-top-jurusan') && $('chart-top-jurusan').children.length) {
        return;
      }
      const cachedAna = state.analyticsCache.get(anaKey);
      const d = cachedAna || (await apiGet('/analytics/top', anaParams, { signal: controller.signal }));
      if (state.analyticsAbortController !== controller) return;
      if (!cachedAna) {
        cacheSetLru(state.analyticsCache, anaKey, d, 24);
      }
      state.lastAnalyticsKey = anaKey;
      const topJur = d.top_jurusan || [];
      const topEs1 = d.top_eselon1 || [];
      const topJab = d.top_jabatan || [];
      const jenj = d.jenjang_dist || [];
      const totalKuota = Math.max(1, d.total_kuota || 1);

      $('chart-top-jurusan').innerHTML = topJur.length
        ? topJur
            .map(
              (it, idx) =>
                '<button type="button" class="top-chart-btn ' +
                (state.jurusan === it.jurusan_nm ? 'is-active' : '') +
                '" data-chart-jurusan="' +
                escapeHtml(it.jurusan_nm) +
                '">' +
                '<div class="top-chart-head">' +
                '<div class="top-chart-label-wrap"><span class="top-chart-rank">#' +
                (idx + 1) +
                '</span><span class="top-chart-name">' +
                escapeHtml(it.jurusan_nm) +
                '</span></div>' +
                '<span class="top-chart-val">' +
                formatInt(it.total_kuota) +
                ' kursi</span>' +
                '</div>' +
                '<div class="top-chart-sub"><span>' +
                formatInt(it.formasi_count) +
                ' formasi</span><span>Pelamar: ' +
                (it.total_pelamar !== null ? formatInt(it.total_pelamar) : '—') +
                '</span></div></button>'
            )
            .join('')
        : '<div class="top-chart-empty">Tidak ada data jurusan.</div>';

      $('chart-top-eselon1').innerHTML = topEs1.length
        ? topEs1
            .map(
              (it, idx) =>
                '<button type="button" class="top-chart-btn ' +
                (state.eselon1 === it.unit_eselon1 ? 'is-active' : '') +
                '" data-chart-eselon1="' +
                escapeHtml(it.unit_eselon1) +
                '">' +
                '<div class="top-chart-head">' +
                '<div class="top-chart-label-wrap"><span class="top-chart-rank">#' +
                (idx + 1) +
                '</span><span class="top-chart-name">' +
                escapeHtml(it.unit_eselon1) +
                '</span></div>' +
                '<span class="top-chart-val">' +
                formatInt(it.total_kuota) +
                ' kursi</span>' +
                '</div>' +
                '<div class="top-chart-sub"><span>' +
                formatInt(it.formasi_count) +
                ' baris</span><span>' +
                ((it.total_kuota / totalKuota) * 100).toFixed(1) +
                '%</span></div></button>'
            )
            .join('')
        : '<div class="top-chart-empty">Tidak ada data unit.</div>';

      $('chart-top-jabatan').innerHTML = topJab
        .map((it) => {
          const pct = ((it.total_kuota / totalKuota) * 100).toFixed(1);
          return (
            '<button type="button" class="dist-row-btn ' +
            (state.jabatan === it.jabatan_nm ? 'is-active' : '') +
            '" data-chart-jabatan="' +
            escapeHtml(it.jabatan_nm) +
            '">' +
            '<div class="dist-row-top"><span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' +
            escapeHtml(it.jabatan_nm) +
            '</span><strong class="num">' +
            formatInt(it.total_kuota) +
            '</strong></div>' +
            '<div class="dist-bar-track"><div class="dist-bar-fill" style="width:' +
            Math.max(4, Number(pct)) +
            '%;"></div></div>' +
            '<div class="dist-row-sub"><span>' +
            formatInt(it.formasi_count) +
            ' baris</span><span>' +
            pct +
            '%</span></div></button>'
          );
        })
        .join('');

      $('dist-jenjang').innerHTML = jenj
        .map((it) => {
          const pct = ((it.total_kuota / totalKuota) * 100).toFixed(1);
          return (
            '<button type="button" class="dist-row-btn ' +
            (state.jenjang === it.jenjang ? 'is-active' : '') +
            '" data-chart-jenjang="' +
            escapeHtml(it.jenjang) +
            '">' +
            '<div class="dist-row-top"><span style="font-weight:600;">' +
            escapeHtml(it.jenjang) +
            '</span><strong class="num">' +
            formatInt(it.total_kuota) +
            ' kursi</strong></div>' +
            '<div class="dist-bar-track"><div class="dist-bar-fill fill-loose" style="width:' +
            Math.max(4, Number(pct)) +
            '%;"></div></div>' +
            '<div class="dist-row-sub"><span>' +
            formatInt(it.formasi_count) +
            ' formasi</span><span>' +
            pct +
            '%</span></div></button>'
          );
        })
        .join('');

      const distKetEl = $('dist-keketatan');
      if (distKetEl) {
        const k26 = d.keketatan_dist || [];
        const k24 = d.keketatan_2024_dist || [];
        const totalRows = Math.max(1, d.total_rows || 1);
        if (d.has_applicant_data && k26.length) {
          distKetEl.innerHTML = k26
            .map((it) => {
              const pct = ((it.formasi_count / totalRows) * 100).toFixed(1);
              const fillCls =
                it.status_keketatan === 'Sangat Longgar' || it.status_keketatan === 'Tanpa Pelamar'
                  ? 'fill-loose'
                  : it.status_keketatan === 'Moderat'
                    ? 'fill-mod'
                    : 'fill-tight';
              return (
                '<div class="dist-row-btn" style="cursor:default;">' +
                '<div class="dist-row-top"><span style="font-weight:600;">' +
                escapeHtml(it.status_keketatan) +
                '</span><strong class="num">' +
                formatInt(it.formasi_count) +
                ' baris</strong></div>' +
                '<div class="dist-bar-track"><div class="dist-bar-fill ' +
                fillCls +
                '" style="width:' +
                Math.max(4, Number(pct)) +
                '%;"></div></div>' +
                '<div class="dist-row-sub"><span>' +
                formatInt(it.total_kuota) +
                ' kursi</span><span>' +
                pct +
                '%</span></div></div>'
              );
            })
            .join('');
        } else {
          const note =
            '<div style="font-size:0.75rem; color:var(--color-text-muted); margin-bottom:2px;">' +
            'Pelamar 2026 belum rilis (<strong>—</strong>). Acuan tingkat keketatan 2024:' +
            '</div>';
          if (!k24.length) {
            distKetEl.innerHTML =
              note + '<div class="top-chart-empty">Tidak ada data keketatan pembanding 2024 pada filter ini.</div>';
          } else {
            distKetEl.innerHTML =
              note +
              k24
                .map((it) => {
                  const pct = ((it.formasi_count / totalRows) * 100).toFixed(1);
                  const st = it.status_keketatan_2024 || '';
                  const fVal = it.filter_value || '';
                  let fillCls = '';
                  let extraStyle = '';
                  if (fVal === '__NONE__') {
                    extraStyle = 'background-color: var(--color-text-muted);';
                  } else if (st === 'Tanpa Pelamar' || st.includes('Longgar')) {
                    fillCls = 'fill-loose';
                  } else if (st === 'Moderat') {
                    fillCls = 'fill-mod';
                  } else {
                    fillCls = 'fill-tight';
                  }
                  const rasioHint =
                    it.avg_rasio_2024 !== null && it.avg_rasio_2024 !== undefined
                      ? 'Rerata 1:' + it.avg_rasio_2024
                      : formatInt(it.total_kuota) + ' kursi';
                  return (
                    '<button type="button" class="dist-row-btn ' +
                    (state.keketatan_2024 === fVal ? 'is-active' : '') +
                    '" data-chart-keketatan24="' +
                    escapeHtml(fVal) +
                    '">' +
                    '<div class="dist-row-top"><span style="font-weight:600;">' +
                    escapeHtml(st) +
                    '</span><strong class="num">' +
                    formatInt(it.formasi_count) +
                    ' baris</strong></div>' +
                    '<div class="dist-bar-track"><div class="dist-bar-fill ' +
                    fillCls +
                    '" style="width:' +
                    Math.max(4, Number(pct)) +
                    '%;' +
                    extraStyle +
                    '"></div></div>' +
                    '<div class="dist-row-sub"><span>' +
                    escapeHtml(rasioHint) +
                    '</span><span>' +
                    pct +
                    '%</span></div></button>'
                  );
                })
                .join('');
          }
        }
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      showToast('Gagal memuat analitik CPNS 2026.', 'warn');
    }
  }

  function isPlainObject(val) {
    return !!val && typeof val === 'object' && !Array.isArray(val);
  }

  function hashChecklistText(prefix, text) {
    const norm = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    let h = 2166136261;
    for (let i = 0; i < norm.length; i++) {
      h ^= norm.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return prefix + '_' + (h >>> 0).toString(36);
  }

  function isSafeHttpUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
  }

  function loadChecklistMap() {
    try {
      const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
      const obj = raw ? JSON.parse(raw) : {};
      return isPlainObject(obj) ? obj : {};
    } catch (e) {
      return {};
    }
  }

  function saveChecklistMap(map) {
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(map));
    } catch (e) {}
  }

  function getFormasiChecklist(formasiId) {
    const all = loadChecklistMap();
    const cur = all[formasiId];
    return isPlainObject(cur) ? cur : {};
  }

  function setFormasiChecklistItem(formasiId, key, checked) {
    const all = loadChecklistMap();
    if (!isPlainObject(all[formasiId])) {
      all[formasiId] = {};
    }
    if (checked) {
      all[formasiId][key] = true;
    } else {
      delete all[formasiId][key];
      if (!Object.keys(all[formasiId]).length) {
        delete all[formasiId];
      }
    }
    saveChecklistMap(all);
  }

  function clearFormasiChecklist(formasiId) {
    const all = loadChecklistMap();
    delete all[formasiId];
    saveChecklistMap(all);
  }

  function buildChecklistGroups(p) {
    const groups = [];
    if (!p) return groups;
    const sscasnDocs = Array.isArray(p.berkas_formasi_sscasn) ? p.berkas_formasi_sscasn : [];
    if (sscasnDocs.length) {
      groups.push({
        title: 'Dokumen Unggah Resmi di Portal SSCASN (Khusus Formasi Ini)',
        shortTitle: 'Berkas Unggah SSCASN',
        special: false,
        items: sscasnDocs.map((d) => ({
          key: hashChecklistText('sscasn', d.nama),
          text: d.nama,
          tag: d.wajib ? 'Wajib' : 'Opsional',
          isWajib: !!d.wajib,
        })),
      });
    }
    const jalurDocs = Array.isArray(p.berkas_khusus_jalur) ? p.berkas_khusus_jalur : [];
    if (jalurDocs.length) {
      groups.push({
        title: 'Berkas Tambahan Jalur ' + (p.jalur_aktif || 'Khusus'),
        shortTitle: 'Jalur ' + (p.jalur_aktif || 'Khusus'),
        special: true,
        items: jalurDocs.map((txt) => ({
          key: hashChecklistText('jalur', txt),
          text: txt,
          tag: 'Jalur Khusus',
          isWajib: true,
        })),
      });
    }
    const instDocs = Array.isArray(p.berkas_wajib_instansi) ? p.berkas_wajib_instansi : [];
    if (instDocs.length) {
      groups.push({
        title: sscasnDocs.length
          ? 'Ringkasan Kelengkapan Pengumuman Instansi (Panduan PDF)'
          : 'Berkas Persyaratan Resmi Pengumuman Instansi',
        shortTitle: sscasnDocs.length ? 'Panduan PDF Instansi' : 'Berkas Pengumuman Instansi',
        special: false,
        items: instDocs.map((txt) => ({
          key: hashChecklistText('inst', txt),
          text: txt,
          tag: '',
          isWajib: true,
        })),
      });
    }
    return groups;
  }

  function renderPdfLinksHtml(p, compact) {
    const docs = p && Array.isArray(p.dokumen_pdf) ? p.dokumen_pdf : [];
    const out = [];
    docs.forEach((doc) => {
      if (!doc || !isSafeHttpUrl(doc.url)) return;
      const lbl = String(doc.label || 'Unduh PDF Pengumuman').trim();
      out.push(
        '<a href="' +
          escapeHtml(doc.url.trim()) +
          '" target="_blank" rel="noopener noreferrer" class="btn btn-pdf-link btn-sm' +
          (compact ? ' is-compact' : '') +
          '">📄 ' +
          escapeHtml(lbl) +
          ' ↗</a>'
      );
    });
    return out;
  }

  function updateCompareChecklistProgress(formasiId) {
    const body = $('compare-body');
    if (!body) return;
    const boxes = Array.from(
      body.querySelectorAll('input[type="checkbox"][data-compare-fid]')
    ).filter((b) => b.getAttribute('data-compare-fid') === formasiId);
    const prog = Array.from(body.querySelectorAll('[data-compare-progress]')).find(
      (el) => el.getAttribute('data-compare-progress') === formasiId
    );
    if (!prog) return;
    const total = boxes.length;
    const done = boxes.filter((b) => b.checked).length;
    prog.textContent = done + ' / ' + total + ' siap';
    prog.className = 'badge ' + (total > 0 && done === total ? 'badge-loose' : 'badge-accent');
  }

  function renderCompareChecklistCell(item) {
    const p = item && item.persyaratan_daftar ? item.persyaratan_daftar : null;
    const groups = buildChecklistGroups(p);
    if (!groups.length) {
      return '<span class="muted-note">Belum ada checklist resmi (menunggu pengumuman instansi).</span>';
    }
    const savedMap = getFormasiChecklist(item.formasi_id);
    let total = 0;
    let done = 0;
    const groupsHtml = groups
      .map((g) => {
        const itemsHtml = g.items
          .map((it) => {
            total += 1;
            const isChecked = !!savedMap[it.key];
            if (isChecked) done += 1;
            const tagHtml = it.tag
              ? '<span class="req-check-tag ' +
                (it.isWajib ? 'is-wajib' : 'is-opsional') +
                '">' +
                escapeHtml(it.tag) +
                '</span>'
              : '';
            return (
              '<label class="compare-check-item' +
              (g.special ? ' is-special' : '') +
              (isChecked ? ' is-checked' : '') +
              '">' +
              '<input type="checkbox" class="req-check-box" data-compare-fid="' +
              escapeHtml(item.formasi_id) +
              '" data-check-key="' +
              escapeHtml(it.key) +
              '"' +
              (isChecked ? ' checked' : '') +
              ' />' +
              '<span class="req-check-text">' +
              tagHtml +
              escapeHtml(it.text) +
              '</span></label>'
            );
          })
          .join('');
        return (
          '<div class="compare-check-group">' +
          '<div class="compare-check-group-title">' +
          escapeHtml(g.shortTitle) +
          '</div>' +
          '<div class="compare-check-list">' +
          itemsHtml +
          '</div></div>'
        );
      })
      .join('');
    const badgeCls = total > 0 && done === total ? 'badge-loose' : 'badge-accent';
    return (
      '<div class="compare-check-wrap">' +
      '<div class="compare-check-head">' +
      '<span class="badge ' +
      badgeCls +
      '" data-compare-progress="' +
      escapeHtml(item.formasi_id) +
      '">' +
      done +
      ' / ' +
      total +
      ' siap</span>' +
      '<button type="button" class="btn btn-ghost btn-sm" data-compare-reset-fid="' +
      escapeHtml(item.formasi_id) +
      '">Reset</button>' +
      '</div>' +
      groupsHtml +
      '</div>'
    );
  }

  function updateChecklistProgress(formasiId) {
    const body = $('detail-req-checklist-body');
    const prog = $('detail-req-progress');
    if (!body || !prog) return;
    const boxes = Array.from(body.querySelectorAll('input[type="checkbox"][data-check-key]'));
    const total = boxes.length;
    const done = boxes.filter((b) => b.checked).length;
    prog.textContent = done + ' / ' + total + ' siap';
    prog.className = 'badge ' + (total > 0 && done === total ? 'badge-loose' : 'badge-accent');
  }

  function renderRequirementsPanel(item) {
    const panel = $('detail-req-panel');
    if (!panel) return;
    const p = item && item.persyaratan_daftar ? item.persyaratan_daftar : null;
    if (!p) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');

    const isComplete = p.status_pengumuman === 'lengkap';
    const badge = $('detail-req-status-badge');
    if (badge) {
      badge.className = 'badge ' + (isComplete ? 'badge-loose' : 'badge-mod');
      badge.textContent = isComplete ? 'Pengumuman Lengkap 2026' : 'Menunggu Pengumuman Resmi';
    }
    if ($('detail-req-nomor')) {
      $('detail-req-nomor').textContent = p.nomor_pengumuman || '—';
    }

    const linksEl = $('detail-req-links');
    if (linksEl) {
      const links = renderPdfLinksHtml(p, false);
      if (isSafeHttpUrl(p.portal_resmi)) {
        links.push(
          '<a href="' +
            escapeHtml(p.portal_resmi.trim()) +
            '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Portal Instansi ↗</a>'
        );
      }
      if (isSafeHttpUrl(p.portal_sscasn)) {
        links.push(
          '<a href="' +
            escapeHtml(p.portal_sscasn.trim()) +
            '" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Daftar SSCASN ↗</a>'
        );
      }
      linksEl.innerHTML = links.join('');
    }

    const pendingEl = $('detail-req-pending-notice');
    if (pendingEl) {
      if (!isComplete) {
        pendingEl.classList.remove('hidden');
        pendingEl.textContent =
          p.catatan_penting ||
          'Pengumuman pendaftaran resmi CPNS 2026 untuk instansi ini belum diterbitkan. Syarat usia, IPK, dan daftar berkas tidak ditebak dan akan diperbarui otomatis setelah pengumuman resmi terbit.';
      } else {
        pendingEl.classList.add('hidden');
        pendingEl.textContent = '';
      }
    }

    const schedEl = $('detail-req-schedule-strip');
    if (schedEl) {
      const sched = Array.isArray(p.jadwal_ringkas) ? p.jadwal_ringkas : [];
      if (sched.length) {
        schedEl.classList.remove('hidden');
        schedEl.innerHTML = sched
          .map(
            (s) =>
              '<div class="req-schedule-pill">' +
              '<span class="req-schedule-pill-stage">' +
              escapeHtml(s.tahap) +
              '</span>' +
              '<span class="req-schedule-pill-date">' +
              escapeHtml(s.tanggal) +
              '</span></div>'
          )
          .join('');
      } else {
        schedEl.classList.add('hidden');
        schedEl.innerHTML = '';
      }
    }

    const rulesEl = $('detail-req-rules-grid');
    if (rulesEl) {
      const cards = [];
      if (p.usia_formasi || p.usia_ringkas) {
        const val = p.usia_formasi ? p.usia_formasi + ' (formasi ini)' : p.usia_ringkas;
        const sub = p.usia_formasi && p.usia_ringkas ? 'Ketentuan instansi: ' + p.usia_ringkas : '';
        cards.push({ label: 'Batas Usia Pelamar', val, sub, full: false });
      }
      if (p.ipk_minimal || p.akreditasi) {
        cards.push({
          label: 'IPK / Nilai & Akreditasi',
          val: p.ipk_minimal || '—',
          sub: p.akreditasi || '',
          full: false,
        });
      }
      if (p.syarat_bahasa) {
        cards.push({ label: 'Syarat Bahasa Inggris', val: p.syarat_bahasa, sub: '', full: false });
      }
      if (p.syarat_fisik_khusus) {
        cards.push({
          label: 'Syarat Fisik & Kondisi Khusus',
          val: p.syarat_fisik_khusus,
          sub: '',
          full: !p.syarat_bahasa,
        });
      }
      if (p.tahapan_skb) {
        cards.push({
          label: 'Tahapan & Bobot SKB',
          val: p.tahapan_skb,
          sub: p.ikatan_dinas ? 'Ikatan Dinas / Mutasi: ' + p.ikatan_dinas : '',
          full: true,
        });
      } else if (p.ikatan_dinas) {
        cards.push({ label: 'Ikatan Dinas & Mutasi', val: p.ikatan_dinas, sub: '', full: true });
      }

      if (cards.length) {
        rulesEl.classList.remove('hidden');
        rulesEl.innerHTML = cards
          .map(
            (c) =>
              '<div class="req-rule-card' +
              (c.full ? ' is-full' : '') +
              '">' +
              '<div class="req-rule-label">' +
              escapeHtml(c.label) +
              '</div>' +
              '<div class="req-rule-val">' +
              escapeHtml(c.val) +
              '</div>' +
              (c.sub ? '<div class="req-rule-sub">' + escapeHtml(c.sub) + '</div>' : '') +
              '</div>'
          )
          .join('');
      } else {
        rulesEl.classList.add('hidden');
        rulesEl.innerHTML = '';
      }
    }

    const stagesWrap = $('detail-stages-wrap');
    const stagesGrid = $('detail-stages-grid');
    if (stagesWrap && stagesGrid) {
      const schedList = Array.isArray(p.jadwal_ringkas) ? p.jadwal_ringkas : [];
      const findDate = (rx) => {
        const hit = schedList.find((s) => rx.test(String(s.tahap || '')));
        return hit ? hit.tanggal : '';
      };
      const regDate = findDate(/pendaftaran/i) || (p.jadwal_pendaftaran ? String(p.jadwal_pendaftaran) : '');
      const admDate = findDate(/hasil\s+(?:seleksi\s+)?administrasi|^pengumuman\s+administrasi/i);
      const skdDate = findDate(/pelaksanaan\s+skd/i);
      const skbDate = findDate(/pelaksanaan\s+skb/i);

      const stageCards = [
        {
          step: 'Tahap 1 • Administrasi',
          title: 'Verifikasi Berkas SSCASN',
          desc:
            (p.ipk_minimal ? 'Syarat IPK: ' + p.ipk_minimal + '. ' : '') +
            'Unggah dokumen sesuai checklist instansi pada portal SSCASN BKN.',
          date: regDate ? 'Daftar: ' + regDate + (admDate ? ' • Hasil: ' + admDate : '') : admDate || '',
        },
        {
          step: 'Tahap 2 • SKD (Bobot 40%)',
          title: 'CAT BKN (TWK • TIU • TKP)',
          desc:
            'Passing grade KepmenPANRB 674/2026 (Umum 65/80/166; Cum Laude ≥ 311; Disabilitas/Papua ≥ 286). Nilai SKD 2024 dapat digunakan kembali bila memenuhi syarat.',
          date: skdDate ? 'Jadwal SKD: ' + skdDate : '',
        },
        {
          step: 'Tahap 3 • SKB (Bobot 60%)',
          title: p.tahapan_skb ? 'Sesuai Ketentuan Instansi' : 'CAT BKN / Sesuai Pengumuman',
          desc:
            p.tahapan_skb ||
            'Peserta maks. 3× jumlah kebutuhan berdasarkan peringkat SKD; detail subtes mengikuti pengumuman instansi.',
          date: skbDate ? 'Jadwal SKB: ' + skbDate : '',
        },
      ];

      stagesWrap.classList.remove('hidden');
      stagesGrid.innerHTML = stageCards
        .map(
          (st) =>
            '<div class="stage-flow-card">' +
            '<div class="stage-flow-step">' +
            escapeHtml(st.step) +
            '</div>' +
            '<div class="stage-flow-title">' +
            escapeHtml(st.title) +
            '</div>' +
            '<div class="stage-flow-desc">' +
            escapeHtml(st.desc) +
            '</div>' +
            (st.date ? '<div class="stage-flow-date">' + escapeHtml(st.date) + '</div>' : '') +
            '</div>'
        )
        .join('');
    }

    const jdWrap = $('detail-req-jobdesc-wrap');
    const jdText = $('detail-req-jobdesc-text');
    if (jdWrap && jdText) {
      if (p.jobdesc) {
        jdWrap.classList.remove('hidden');
        jdWrap.open = true;
        jdText.textContent = p.jobdesc;
      } else {
        jdWrap.classList.add('hidden');
        jdWrap.open = false;
        jdText.textContent = '';
      }
    }

    const clWrap = $('detail-req-checklist-wrap');
    const clBody = $('detail-req-checklist-body');
    if (clWrap && clBody) {
      const savedMap = getFormasiChecklist(item.formasi_id);
      const groups = buildChecklistGroups(p);

      if (groups.length) {
        clWrap.classList.remove('hidden');
        clBody.innerHTML = groups
          .map((g) => {
            const listHtml = g.items
              .map((it) => {
                const isChecked = !!savedMap[it.key];
                const tagHtml = it.tag
                  ? '<span class="req-check-tag ' +
                    (it.isWajib ? 'is-wajib' : 'is-opsional') +
                    '">' +
                    escapeHtml(it.tag) +
                    '</span>'
                  : '';
                return (
                  '<label class="req-check-item' +
                  (g.special ? ' is-special' : '') +
                  (isChecked ? ' is-checked' : '') +
                  '">' +
                  '<input type="checkbox" class="req-check-box" data-check-key="' +
                  escapeHtml(it.key) +
                  '"' +
                  (isChecked ? ' checked' : '') +
                  ' />' +
                  '<span class="req-check-text">' +
                  tagHtml +
                  escapeHtml(it.text) +
                  '</span></label>'
                );
              })
              .join('');
            return (
              '<div><div class="req-group-title">' +
              escapeHtml(g.title) +
              '</div><div class="req-check-list">' +
              listHtml +
              '</div></div>'
            );
          })
          .join('');
        updateChecklistProgress(item.formasi_id);
      } else {
        clWrap.classList.add('hidden');
        clBody.innerHTML = '';
      }
    }

    const catEl = $('detail-req-catatan');
    if (catEl) {
      if (isComplete && p.catatan_penting) {
        catEl.classList.remove('hidden');
        catEl.textContent = 'Catatan resmi: ' + p.catatan_penting;
      } else {
        catEl.classList.add('hidden');
        catEl.textContent = '';
      }
    }
  }

  function recalculateSimulation() {
    const item = state.activeDetail;
    if (!item) return;

    const sliderVal = Number($('sim-tukin-pct').value || 50) / 100;
    const status = $('sim-status').value;
    const kel = $('sim-keluarga').value;
    const lblMap = { 0: 'Min (Pelaksana)', 0.5: 'Mid', 1: 'Max' };
    $('sim-tukin-label').textContent = lblMap[sliderVal] || Math.round(sliderVal * 100) + '%';

    const gapok100 = Number(item.gapok_pp5_100 || 2184000);
    const gapok = status === 'cpns' ? Math.round(gapok100 * 0.8) : gapok100;

    let spousePct = 0;
    let kids = 0;
    if (kel === 'k0') spousePct = 0.1;
    if (kel === 'k1') { spousePct = 0.1; kids = 1; }
    if (kel === 'k2') { spousePct = 0.1; kids = 2; }

    const tunjPasangan = Math.round(gapok * spousePct);
    const tunjAnak = Math.round(gapok * (0.02 * kids));
    const jiwaCount = 1 + (spousePct > 0 ? 1 : 0) + kids;
    const tunjBeras = jiwaCount * 72420;
    const totalKeluarga = tunjPasangan + tunjAnak + tunjBeras;

    const tMin = Number(item.tukin_min || 2575000);
    const tMax = Number(item.tukin_max || 46950000);
    const tukin = Math.round(tMin + (tMax - tMin) * sliderVal);

    const kotor = gapok + totalKeluarga + tukin;
    const iwp = Math.round((gapok + tunjPasangan + tunjAnak) * 0.1);
    const bersih = kotor - iwp;

    $('slip-gapok').textContent = formatRp(gapok);
    $('slip-tunj-keluarga').textContent = formatRp(totalKeluarga);
    $('slip-tukin').textContent = formatRp(tukin);
    $('slip-kotor').textContent = formatRp(kotor);
    $('slip-pot-iwp').textContent = '- ' + formatRp(iwp);
    $('slip-bersih').textContent = formatRp(bersih);
  }

  async function openDetailModal(formasiId) {
    const backdrop = $('modal-detail');
    const loading = $('modal-detail-loading');
    const loadingLabel = loading ? loading.querySelector('span') : null;
    if (backdrop.classList.contains('hidden')) {
      state.lastFocusedEl = document.activeElement;
    }
    state.activeDetailId = formasiId;
    syncStateToUrl();
    backdrop.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    const modalBody = backdrop.querySelector('.modal-body');
    if (modalBody) modalBody.scrollTop = 0;

    if (state.detailAbortController) {
      state.detailAbortController.abort();
    }
    const controller = new AbortController();
    state.detailAbortController = controller;

    let didTimeout = false;
    let slowTimer = null;
    let timeoutTimer = null;
    const cached = state.detailCache.get(formasiId);
    if (!cached) {
      if (loadingLabel) loadingLabel.textContent = 'Memuat detail formasi...';
      loading.classList.remove('hidden');
      slowTimer = setTimeout(() => {
        if (loadingLabel && state.detailAbortController === controller) {
          loadingLabel.textContent = 'Menghubungi server (mungkin sedang bangun / sibuk)...';
        }
      }, 3500);
      timeoutTimer = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, 25000);
    } else {
      loading.classList.add('hidden');
    }

    try {
      const item =
        cached || (await apiGet('/formasi/' + encodeURIComponent(formasiId), null, { signal: controller.signal }));
      if (!cached) {
        if (state.detailCache.size >= 100) {
          const oldestKey = state.detailCache.keys().next().value;
          state.detailCache.delete(oldestKey);
        }
        state.detailCache.set(formasiId, item);
      }
      if (state.detailAbortController !== controller) return;
      state.activeDetail = item;
      $('modal-detail-badge').textContent = item.status_keketatan
        ? item.status_keketatan
        : 'Menunggu rilis pelamar SSCASN';
      $('modal-detail-title').textContent = item.jabatan_nm;
      $('modal-detail-sub').textContent = item.instansi_nm + ' • ' + item.unit_eselon1;

      $('detail-kpi-kuota').textContent = formatQuota(item.jumlah_formasi);
      const hasPelamarDetail = item.jumlah_pelamar !== null && item.jumlah_pelamar !== undefined;
      $('detail-kpi-rasio').textContent = hasPelamarDetail
        ? formatInt(item.jumlah_pelamar) +
          (item.rasio_kompetisi !== null && item.rasio_kompetisi !== undefined ? ' (' + item.rasio_kompetisi + ')' : '')
        : '—';
      if ($('detail-kpi-rasio-sub')) {
        $('detail-kpi-rasio-sub').textContent = hasPelamarDetail
          ? 'Resmi SSCASN 2026'
          : 'Per formasi belum rilis API SSCASN';
      }
      $('detail-kpi-gaji').textContent = formatSalaryRange(item.gaji_min, item.gaji_max);
      if ($('detail-kpi-gaji-sub')) {
        const isSscasnSalary = (item.sumber_dokumen || '').includes('SSCASN');
        $('detail-kpi-gaji-sub').textContent =
          item.gaji_min > 0 ? (isSscasnSalary ? 'Resmi BKN (SSCASN)' : 'Pengumuman Instansi') : 'Belum dipublikasikan';
      }
      $('detail-kpi-no').textContent = 'No. ' + item.no_urut;
      if ($('detail-kpi-sumber')) {
        $('detail-kpi-sumber').textContent = item.sumber_dokumen || '—';
      }

      const fmtNum = (val, dec = 2) => {
        if (val === null || val === undefined) return '—';
        return Number(val).toLocaleString('id-ID', {
          minimumFractionDigits: dec,
          maximumFractionDigits: dec,
        });
      };

      const skd2026Note =
        'Acuan Ambang Batas SKD 2026 (KepmenPANRB No. 674/2026): Umum TWK ≥ 65 · TIU ≥ 80 · TKP ≥ 166; Cum Laude & Diaspora ≥ 311 (TIU ≥ 85); Disabilitas & Papua ≥ 286 (TIU ≥ 60).';
      const scoresGrid = $('detail-compare-2024-scores-grid');

      if ($('detail-compare-2024-text') && $('detail-compare-2024-badge')) {
        if (item.kursi_2024 !== null && item.kursi_2024 !== undefined) {
          const peluangStr = Number(item.peluang_2024_pct || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
          $('detail-compare-2024-badge').className = 'badge ' + (
            (item.status_keketatan_2024 || '').includes('Longgar') ? 'badge-loose'
              : (item.status_keketatan_2024 || '').includes('Ketat') ? 'badge-tight'
              : item.status_keketatan_2024 === 'Tanpa Pelamar' ? 'badge-neutral' : 'badge-mod'
          );
          $('detail-compare-2024-badge').textContent = item.status_keketatan_2024 || '—';
          $('detail-compare-2024-text').textContent =
            'Di CPNS 2024 (' + (item.match_label_2024 || 'Posisi sejenis') + '): ada ' +
            formatInt(item.kursi_2024) + ' kursi dan ' + formatInt(item.pelamar_2024) +
            ' pelamar, dengan keketatan ' + (item.status_keketatan_2024 || '—') +
            ' (rasio ' + formatRasio2024(item) + ', peluang ' + peluangStr + '%).';
        } else {
          $('detail-compare-2024-badge').className = 'badge badge-neutral';
          $('detail-compare-2024-badge').textContent = 'Tidak ada di 2024';
          $('detail-compare-2024-text').textContent =
            'Tidak ada pembanding di 2024 — tidak ditemukan formasi atau jabatan yang sama pada instansi ini di database SSCASN CPNS 2024.';
        }
      }

      const has2024Scores =
        item.nilai_akhir_2024_median !== null && item.nilai_akhir_2024_median !== undefined;
      if (scoresGrid) {
        if (has2024Scores) {
          scoresGrid.classList.remove('hidden');
          $('detail-score-2024-na').textContent = 'Median ' + fmtNum(item.nilai_akhir_2024_median, 3);
          $('detail-score-2024-na-sub').textContent =
            'Min ' + fmtNum(item.nilai_akhir_2024_min, 3) + ' · Maks ' + fmtNum(item.nilai_akhir_2024_max, 3);
          $('detail-score-2024-skd').textContent = 'Median ' + fmtNum(item.skd_2024_lulus_median, 1);
          $('detail-score-2024-skd-sub').textContent =
            'Min ' + formatInt(item.skd_2024_lulus_min) + ' · Maks ' + formatInt(item.skd_2024_lulus_max);
          $('detail-score-2024-skb-floor').textContent =
            item.skd_2024_skb_min !== null && item.skd_2024_skb_min !== undefined
              ? 'SKD ≥ ' + formatInt(item.skd_2024_skb_min)
              : '—';
          $('detail-score-2024-skb-floor-sub').textContent =
            item.n_peserta_skb_2024 !== null && item.n_peserta_skb_2024 !== undefined
              ? formatInt(item.n_peserta_skb_2024) + ' peserta ikut SKB'
              : '—';
          $('detail-score-2024-skb').textContent = 'Median ' + fmtNum(item.skb_2024_lulus_median, 2);
          $('detail-score-2024-skb-sub').textContent =
            'Min ' + fmtNum(item.skb_2024_lulus_min, 2) + ' · ' + formatInt(item.n_lulus_2024) + ' lulus P/L';
        } else {
          scoresGrid.classList.add('hidden');
        }
      }

      if ($('detail-compare-2024-nilai-note')) {
        if (has2024Scores) {
          $('detail-compare-2024-nilai-note').textContent =
            'Sumber nilai resmi 2024: ' + (item.sumber_nilai_2024 || 'Hasil Integrasi SKD–SKB BKN') + '. ' + skd2026Note;
        } else if (item.kursi_2024 !== null && item.kursi_2024 !== undefined && item.sumber_nilai_2024) {
          $('detail-compare-2024-nilai-note').textContent =
            'Pada formasi pembanding 2024 ini tidak terdapat peserta lulus akhir (P/L) pada lampiran hasil integrasi (' +
            item.sumber_nilai_2024 + '). ' + skd2026Note;
        } else {
          $('detail-compare-2024-nilai-note').textContent = skd2026Note;
        }
      }

      $('detail-eselon1').textContent = item.unit_eselon1;
      $('detail-jenis').textContent = item.jenis_formasi || '— (Tidak dirinci pada dokumen)';
      $('detail-lokasi').textContent = item.lokasi_nm;
      $('detail-jenjang').textContent = item.jenjang;
      $('thp-golongan-pill').textContent = 'Gol. ' + item.golongan_kode + ' (Acuan PP 5/2024)';
      if ($('sim-tukin-source-note')) {
        $('sim-tukin-source-note').textContent = item.tukin_sumber || 'Perpres Tukin Instansi';
      }
      if ($('slip-tukin-label')) {
        $('slip-tukin-label').textContent = 'Tukin ' + (item.instansi_nm || 'Instansi') + ' (Acuan)';
      }

      const cloud = $('detail-majors-cloud');
      const majorsList = Array.isArray(item.jurusan_list) ? item.jurusan_list : [];
      if (majorsList.length) {
        cloud.innerHTML = majorsList
          .map(
            (m) =>
              '<button type="button" class="major-filter-btn" data-pick-jurusan="' +
              escapeHtml(m) +
              '">' +
              escapeHtml(m) +
              '</button>'
          )
          .join('');
      } else {
        const emptyNote =
          item.instansi_id === 'KEMENDIKDASMEN' && String(item.jabatan_nm || '').startsWith('GURU ')
            ? 'Field program studi dikosongkan pada API SSCASN untuk JF Guru. Acuan resmi Pengumuman Kemendikdasmen: S-1/D-IV linear + Sertifikat Pendidik (PPG) sesuai bidang studi.'
            : 'Daftar program studi spesifik tidak dirinci pada API SSCASN untuk baris ini; cek pengumuman resmi instansi di bawah.';
        cloud.innerHTML = '<span class="muted-note">' + escapeHtml(emptyNote) + '</span>';
      }

      renderRequirementsPanel(item);
      updateDetailBookmarkBtn();
      recalculateSimulation();
      if ($('btn-close-detail')) $('btn-close-detail').focus();
    } catch (e) {
      if (state.detailAbortController !== controller) return;
      if (controller.signal.aborted && !didTimeout) return;
      showToast(
        didTimeout
          ? 'Server terlalu lama merespons (timeout). Silakan coba klik ulang.'
          : 'Gagal memuat detail formasi.',
        'warn'
      );
      closeModal('modal-detail');
    } finally {
      if (slowTimer) clearTimeout(slowTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (state.detailAbortController === controller) {
        loading.classList.add('hidden');
      }
    }
  }

  function renderCompareItems(items) {
    const body = $('compare-body');
    if (!body) return;
    state.compareItems = Array.isArray(items) ? items : [];
    if ($('btn-copy-saved-summary')) $('btn-copy-saved-summary').disabled = !state.compareItems.length;
    if ($('btn-clear-bookmarks')) $('btn-clear-bookmarks').disabled = !state.bookmarks.length;
    if (!state.compareItems.length) {
      body.innerHTML =
        '<div class="empty-state" style="padding:28px;"><p class="empty-desc">Belum ada formasi yang disimpan. Klik ikon ★ di daftar tabel untuk menyimpan hingga ' +
        MAX_BOOKMARKS +
        ' formasi.</p></div>';
      return;
    }
    if (window.innerWidth < 768) {
      body.innerHTML =
        '<div class="compare-mobile-stack">' +
        state.compareItems
          .map((it) => {
            const p = it.persyaratan_daftar || {};
            const pdfLinks = renderPdfLinksHtml(p, true);
            if (isSafeHttpUrl(p.portal_resmi)) {
              pdfLinks.push(
                '<a href="' +
                  escapeHtml(p.portal_resmi.trim()) +
                  '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Portal Instansi ↗</a>'
              );
            }
            const banding24 =
              it.kursi_2024 !== null && it.kursi_2024 !== undefined
                ? '<span class="num">' +
                  formatInt(it.kursi_2024) +
                  ' kursi • ' +
                  formatInt(it.pelamar_2024) +
                  ' pelamar</span> (' +
                  escapeHtml(it.status_keketatan_2024 || '') +
                  ', ' +
                  escapeHtml(formatRasio2024(it)) +
                  ')'
                : '<span class="muted-note">Tidak ada pembanding di 2024</span>';
            const usiaIpk = [];
            if (p.usia_formasi || p.usia_ringkas) {
              usiaIpk.push('<div><strong>Usia:</strong> ' + escapeHtml(p.usia_formasi || p.usia_ringkas) + '</div>');
            }
            if (p.ipk_minimal) {
              usiaIpk.push('<div style="margin-top:3px;"><strong>IPK:</strong> ' + escapeHtml(p.ipk_minimal) + '</div>');
            }
            const skbParts = [];
            if (p.tahapan_skb) {
              skbParts.push('<div><strong>SKB:</strong> ' + escapeHtml(p.tahapan_skb) + '</div>');
            }
            if (p.jobdesc) {
              skbParts.push('<div style="margin-top:3px;"><strong>Tugas:</strong> ' + escapeHtml(p.jobdesc) + '</div>');
            }
            if (p.ikatan_dinas) {
              skbParts.push('<div style="margin-top:3px;"><strong>Ikatan Dinas:</strong> ' + escapeHtml(p.ikatan_dinas) + '</div>');
            }
            return (
              '<article class="compare-mobile-card">' +
              '<div class="compare-mobile-card-head">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<span style="font-size:0.75rem;color:var(--color-accent-ink);font-weight:600;">' +
              escapeHtml(it.instansi_nm) +
              '</span>' +
              '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-compare-open-detail="' +
              escapeHtml(it.formasi_id) +
              '">Detail →</button>' +
              '<button type="button" class="btn btn-danger-soft btn-sm" data-compare-remove-fid="' +
              escapeHtml(it.formasi_id) +
              '" aria-label="Hapus formasi ini dari tersimpan">Hapus</button>' +
              '</div>' +
              '</div>' +
              '<div style="font-weight:700;font-size:0.9rem;color:var(--color-text-primary);">#' +
              escapeHtml(it.no_urut) +
              ' ' +
              escapeHtml(it.jabatan_nm) +
              '</div>' +
              '<div style="font-size:0.75rem;color:var(--color-text-muted);">' +
              escapeHtml(it.unit_eselon1) +
              '</div>' +
              '</div>' +
              '<div class="compare-mobile-kv-grid">' +
              '<div class="compare-mobile-kv"><span class="compare-mobile-kv-lbl">Alokasi CPNS</span><strong class="num">' +
              formatQuota(it.jumlah_formasi) +
              '</strong></div>' +
              '<div class="compare-mobile-kv"><span class="compare-mobile-kv-lbl">Jenjang</span><span><span class="badge badge-accent">' +
              escapeHtml(it.jenjang) +
              '</span></span></div>' +
              '<div class="compare-mobile-kv"><span class="compare-mobile-kv-lbl">Gaji Resmi</span>' +
              (it.gaji_min > 0
                ? '<span class="num">' + formatSalaryRange(it.gaji_min, it.gaji_max) + '</span>'
                : '<span class="muted-note">—</span>') +
              '</div>' +
              '<div class="compare-mobile-kv"><span class="compare-mobile-kv-lbl">Jalur Formasi</span><span>' +
              (it.jenis_formasi ? escapeHtml(it.jenis_formasi) : '<span class="muted-note">—</span>') +
              '</span></div>' +
              '<div class="compare-mobile-kv is-full"><span class="compare-mobile-kv-lbl">Unit Penempatan</span><span>' +
              escapeHtml(it.lokasi_nm) +
              '</span></div>' +
              '<div class="compare-mobile-kv is-full"><span class="compare-mobile-kv-lbl">Kualifikasi Pendidikan</span><span>' +
              escapeHtml(it.pendidikan_nm) +
              '</span></div>' +
              '<div class="compare-mobile-kv is-full"><span class="compare-mobile-kv-lbl">Pembanding CPNS 2024</span><span>' +
              banding24 +
              '</span></div>' +
              '</div>' +
              (usiaIpk.length
                ? '<div class="compare-mobile-section"><span class="compare-mobile-kv-lbl">Usia &amp; IPK Minimal</span><div style="font-size:0.78rem;">' +
                  usiaIpk.join('') +
                  '</div></div>'
                : '') +
              (skbParts.length
                ? '<div class="compare-mobile-section"><span class="compare-mobile-kv-lbl">SKB &amp; Ikatan Dinas</span><div style="font-size:0.78rem;">' +
                  skbParts.join('') +
                  '</div></div>'
                : '') +
              (pdfLinks.length
                ? '<div class="compare-mobile-section"><span class="compare-mobile-kv-lbl">PDF Pengumuman &amp; Portal</span><div class="compare-pdf-links">' +
                  pdfLinks.join('') +
                  '</div></div>'
                : '') +
              '<div class="compare-mobile-section"><span class="compare-mobile-kv-lbl">Checklist Berkas Pendaftaran</span>' +
              renderCompareChecklistCell(it) +
              '</div>' +
              '</article>'
            );
          })
          .join('') +
        '</div>';
    } else {
      const cols = state.compareItems
        .map(
          (it) =>
            '<th><div style="font-size:0.75rem;color:var(--color-accent-ink);font-weight:600;">' +
            escapeHtml(it.instansi_nm) +
            '</div><div style="font-weight:700;margin-top:2px;">#' +
            escapeHtml(it.no_urut) +
            ' ' +
            escapeHtml(it.jabatan_nm) +
            '</div><div style="font-size:0.75rem;color:var(--color-text-muted);font-weight:500;">' +
            escapeHtml(it.unit_eselon1) +
            '</div><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;"><button type="button" class="btn btn-ghost btn-sm" data-compare-open-detail="' +
            escapeHtml(it.formasi_id) +
            '">Detail Lengkap →</button><button type="button" class="btn btn-danger-soft btn-sm" data-compare-remove-fid="' +
            escapeHtml(it.formasi_id) +
            '" aria-label="Hapus formasi ini dari tersimpan">Hapus</button></div></th>'
        )
        .join('');

      function rowHtml(lbl, fn) {
        return (
          '<tr><th class="compare-row-label">' +
          escapeHtml(lbl) +
          '</th>' +
          state.compareItems.map((it) => '<td>' + fn(it) + '</td>').join('') +
          '</tr>'
        );
      }

      body.innerHTML =
        '<div class="compare-scroll"><table class="compare-table"><thead><tr><th class="compare-row-label">Atribut</th>' +
        cols +
        '</tr></thead><tbody>' +
        rowHtml('Unit Penempatan', (it) => escapeHtml(it.lokasi_nm)) +
        rowHtml('Jenjang', (it) => '<span class="badge badge-accent">' + escapeHtml(it.jenjang) + '</span>') +
        rowHtml('Kualifikasi Pendidikan', (it) => escapeHtml(it.pendidikan_nm)) +
        rowHtml('Alokasi CPNS', (it) => '<strong class="num">' + formatQuota(it.jumlah_formasi) + '</strong>') +
        rowHtml('Jalur Formasi', (it) => (it.jenis_formasi ? escapeHtml(it.jenis_formasi) : '<span class="muted-note">— (Belum rilis)</span>')) +
        rowHtml('Jumlah Pelamar', (it) => (it.jumlah_pelamar !== null ? formatInt(it.jumlah_pelamar) : '<span class="muted-note">— (Belum rilis)</span>')) +
        rowHtml('Gaji Resmi', (it) => (it.gaji_min > 0 ? '<span class="num">' + formatSalaryRange(it.gaji_min, it.gaji_max) + '</span>' : '<span class="muted-note">— (Belum rilis)</span>')) +
        rowHtml('Pembanding CPNS 2024', (it) => (
          it.kursi_2024 !== null && it.kursi_2024 !== undefined
            ? '<span class="num">' + formatInt(it.kursi_2024) + ' kursi • ' + formatInt(it.pelamar_2024) + ' pelamar</span> (' + escapeHtml(it.status_keketatan_2024 || '') + ', ' + escapeHtml(formatRasio2024(it)) + ')'
            : '<span class="muted-note">Tidak ada pembanding di 2024</span>'
        )) +
        rowHtml('Simulasi Gapok CPNS 80%', (it) => '<span class="num">' + formatRp(it.gapok_cpns_80) + ' (Gol. ' + escapeHtml(it.golongan_kode) + ')</span>') +
        rowHtml('Tukin Instansi (Regulasi)', (it) => (it.tukin_min && it.tukin_max ? '<span class="num">' + formatRp(it.tukin_min) + ' – ' + formatRp(it.tukin_max) + '</span>' : '<span class="muted-note">—</span>')) +
        rowHtml('Usia & IPK Minimal', (it) => {
          const p = it.persyaratan_daftar || {};
          const parts = [];
          if (p.usia_formasi || p.usia_ringkas) {
            parts.push('<div><strong>Usia:</strong> ' + escapeHtml(p.usia_formasi || p.usia_ringkas) + '</div>');
          }
          if (p.ipk_minimal) {
            parts.push('<div style="margin-top:4px;"><strong>IPK:</strong> ' + escapeHtml(p.ipk_minimal) + '</div>');
          }
          return parts.length ? parts.join('') : '<span class="muted-note">— (Menunggu pengumuman resmi)</span>';
        }) +
        rowHtml('Uraian Tugas & SKB', (it) => {
          const p = it.persyaratan_daftar || {};
          const parts = [];
          if (p.jobdesc) {
            parts.push('<div><strong>Uraian Tugas:</strong> ' + escapeHtml(p.jobdesc) + '</div>');
          }
          if (p.tahapan_skb) {
            parts.push('<div style="margin-top:4px;"><strong>SKB:</strong> ' + escapeHtml(p.tahapan_skb) + '</div>');
          }
          if (p.ikatan_dinas) {
            parts.push('<div style="margin-top:4px;"><strong>Ikatan Dinas:</strong> ' + escapeHtml(p.ikatan_dinas) + '</div>');
          }
          return parts.length ? parts.join('') : '<span class="muted-note">— (Menunggu pengumuman resmi)</span>';
        }) +
        rowHtml('PDF Pengumuman & Portal', (it) => {
          const p = it.persyaratan_daftar || {};
          const links = renderPdfLinksHtml(p, true);
          if (isSafeHttpUrl(p.portal_resmi)) {
            links.push(
              '<a href="' +
                escapeHtml(p.portal_resmi.trim()) +
                '" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Portal Instansi ↗</a>'
            );
          }
          return links.length
            ? '<div class="compare-pdf-links">' + links.join('') + '</div>'
            : '<span class="muted-note">—</span>';
        }) +
        rowHtml('Checklist Berkas Pendaftaran', (it) => renderCompareChecklistCell(it)) +
        '</tbody></table></div>';
    }
  }

  async function openCompareModal() {
    const backdrop = $('modal-compare');
    const body = $('compare-body');
    if (backdrop.classList.contains('hidden')) {
      state.lastFocusedEl = document.activeElement;
    }
    backdrop.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');

    if (state.compareAbortController) {
      state.compareAbortController.abort();
      state.compareAbortController = null;
    }

    if (!state.bookmarks.length) {
      renderCompareItems([]);
      if ($('btn-close-compare')) $('btn-close-compare').focus();
      return;
    }

    const controller = new AbortController();
    state.compareAbortController = controller;
    state.compareItems = [];
    if ($('btn-copy-saved-summary')) $('btn-copy-saved-summary').disabled = true;
    if ($('btn-clear-bookmarks')) $('btn-clear-bookmarks').disabled = false;
    body.innerHTML = '<div style="padding:24px;text-align:center;">Memuat perbandingan...</div>';
    try {
      const items = await apiGet(
        '/formasi-batch',
        { ids: state.bookmarks.join(','), include_persyaratan: '1' },
        { signal: controller.signal }
      );
      if (state.compareAbortController !== controller) return;
      pruneOrphanedBookmarks(items);
      if (!items.length) {
        state.compareItems = [];
        if ($('btn-copy-saved-summary')) $('btn-copy-saved-summary').disabled = true;
        if ($('btn-clear-bookmarks')) $('btn-clear-bookmarks').disabled = !state.bookmarks.length;
        body.innerHTML = '<div class="empty-state"><p class="empty-desc">Formasi tersimpan tidak ditemukan.</p></div>';
        if ($('btn-close-compare')) $('btn-close-compare').focus();
        return;
      }
      renderCompareItems(items);
      if ($('btn-close-compare')) $('btn-close-compare').focus();
    } catch (e) {
      if (state.compareAbortController !== controller || (e && e.name === 'AbortError')) return;
      body.innerHTML = '<div class="empty-state"><p class="empty-desc">Gagal memuat data perbandingan.</p></div>';
      if ($('btn-close-compare')) $('btn-close-compare').focus();
    }
  }

  function closeModal(id) {
    if (id === 'modal-detail' && state.detailAbortController) {
      state.detailAbortController.abort();
      state.detailAbortController = null;
    }
    if (id === 'modal-compare' && state.compareAbortController) {
      state.compareAbortController.abort();
      state.compareAbortController = null;
    }
    const el = $(id);
    if (!el) return;
    const wasVisible = !el.classList.contains('hidden');
    el.classList.add('hidden');
    if (id === 'modal-detail') {
      if ($('modal-detail-loading')) {
        $('modal-detail-loading').classList.add('hidden');
      }
      state.activeDetail = null;
      if (state.activeDetailId) {
        state.activeDetailId = '';
        syncStateToUrl();
      }
    }
    if ($('modal-detail').classList.contains('hidden') && $('modal-compare').classList.contains('hidden')) {
      document.body.classList.remove('overflow-hidden');
      if (wasVisible && state.lastFocusedEl && typeof state.lastFocusedEl.focus === 'function') {
        try { state.lastFocusedEl.focus(); } catch (e) {}
        state.lastFocusedEl = null;
      }
    }
    if (id === 'modal-detail' && wasVisible) {
      window.dispatchEvent(new CustomEvent('sscasn:value-action', { detail: { type: 'detail_close' } }));
    }
  }

  function resetAllFilters(skipLoad) {
    cancelFilterTimers();
    if ($('jurusan-popover')) $('jurusan-popover').classList.add('hidden');
    state.page = 1;
    state.only_saved = false;
    state.q = '';
    state.instansi = '';
    state.jurusan = '';
    state.eselon1 = '';
    state.jabatan = '';
    state.lokasi = '';
    state.jenjang = '';
    state.jenis_formasi = '';
    state.min_kuota = '';
    state.keketatan_2024 = '';
    state.skb_mode = '';
    state.skb_tag_logic = 'has';
    state.skb_tags = [];
    state.sort_by = 'no_urut';

    $('filter-q').value = '';
    if ($('filter-instansi')) $('filter-instansi').value = '';
    $('filter-jurusan').value = '';
    $('filter-eselon1').value = '';
    $('filter-jabatan').value = '';
    $('filter-lokasi').value = '';
    $('filter-jenjang').value = '';
    if ($('filter-jenis-formasi')) $('filter-jenis-formasi').value = '';
    $('filter-min-kuota').value = '';
    if ($('filter-keketatan-2024')) $('filter-keketatan-2024').value = '';
    if ($('filter-skb-mode')) $('filter-skb-mode').value = '';
    syncSkbChecklistUi();
    $('filter-sort').value = 'no_urut';
    if (!skipLoad) {
      loadFormasiTable();
    }
  }

  function updateThemeUi(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    const lbl = $('theme-label-text');
    const btn = $('btn-theme-toggle');
    if (lbl) lbl.textContent = theme === 'dark' ? 'Terang' : 'Gelap';
    if (btn) btn.setAttribute('aria-label', theme === 'dark' ? 'Ganti ke mode terang' : 'Ganti ke mode gelap');
  }

  function bindEvents() {
    updateThemeUi(document.documentElement.getAttribute('data-theme') || 'dark');

    $('btn-theme-toggle').addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
      const next = cur === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (e) {}
      updateThemeUi(next);
    });

    $('btn-toggle-mobile-filters').addEventListener('click', () => {
      const panel = $('workbench-panel');
      const expanded = panel.classList.toggle('is-expanded-mobile');
      $('btn-toggle-mobile-filters').setAttribute('aria-expanded', String(expanded));
      $('mobile-filter-toggle-label').textContent = expanded ? 'Tutup Filter' : 'Filter Lengkap';
    });

    $('btn-toggle-analytics').addEventListener('click', () => {
      state.analyticsOpen = !state.analyticsOpen;
      $('analytics-drawer').classList.toggle('hidden', !state.analyticsOpen);
      $('btn-toggle-analytics').setAttribute('aria-expanded', String(state.analyticsOpen));
      if (state.analyticsOpen) {
        if (state.only_saved) {
          showToast('Analitik menampilkan ringkasan filter umum (bukan daftar Tersimpan lokal).', 'warn');
        }
        loadAnalytics();
      }
    });

    $('btn-reset-filters').addEventListener('click', () => resetAllFilters(false));
    $('btn-empty-reset').addEventListener('click', () => resetAllFilters(false));

    if ($('btn-copy-filter-link')) {
      $('btn-copy-filter-link').addEventListener('click', async () => {
        if (state.only_saved) {
          showToast('Daftar Tersimpan tersimpan lokal di browser. Buka modal Tersimpan → Salin Ringkasan untuk dibagikan.', 'warn');
          return;
        }
        const link = buildShareableFilterUrl();
        const ok = await copyTextToClipboard(link);
        if (ok) {
          showToast('Tautan filter berhasil disalin! Siap dibagikan.', 'success');
          window.dispatchEvent(new CustomEvent('sscasn:value-action', { detail: { type: 'copy_link' } }));
        } else {
          showToast('Gagal menyalin otomatis. Salin dari address bar browser.', 'warn');
        }
      });
    }

    $('filter-q').addEventListener('input', (e) => {
      state.q = e.target.value;
      state.only_saved = false;
      state.page = 1;
      clearTimeout(qTimer);
      qTimer = setTimeout(loadFormasiTable, 260);
    });
    $('btn-clear-q').addEventListener('click', () => {
      clearTimeout(qTimer);
      state.q = '';
      state.page = 1;
      $('filter-q').value = '';
      loadFormasiTable();
    });

    $('filter-lokasi').addEventListener('input', (e) => {
      state.lokasi = e.target.value;
      state.only_saved = false;
      state.page = 1;
      clearTimeout(lokTimer);
      lokTimer = setTimeout(loadFormasiTable, 260);
    });
    $('btn-clear-lokasi').addEventListener('click', () => {
      clearTimeout(lokTimer);
      state.lokasi = '';
      state.page = 1;
      $('filter-lokasi').value = '';
      loadFormasiTable();
    });

    const jurInput = $('filter-jurusan');
    jurInput.addEventListener('input', (e) => {
      state.jurusan = e.target.value;
      state.only_saved = false;
      state.page = 1;
      handleJurusanInput(e.target.value);
      clearTimeout(jurTableTimer);
      jurTableTimer = setTimeout(loadFormasiTable, 300);
    });
    jurInput.addEventListener('focus', () => handleJurusanInput(jurInput.value));
    $('btn-clear-jurusan').addEventListener('click', () => {
      cancelFilterTimers();
      state.jurusan = '';
      state.page = 1;
      jurInput.value = '';
      $('jurusan-popover').classList.add('hidden');
      loadFormasiTable();
    });

    $('jurusan-popover').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-val]');
      if (!btn) return;
      cancelFilterTimers();
      state.jurusan = btn.getAttribute('data-val') || '';
      jurInput.value = state.jurusan;
      state.only_saved = false;
      state.page = 1;
      $('jurusan-popover').classList.add('hidden');
      loadFormasiTable();
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#filter-jurusan') && !e.target.closest('#jurusan-popover')) {
        $('jurusan-popover').classList.add('hidden');
      }
    });

    if ($('filter-instansi')) {
      $('filter-instansi').addEventListener('change', (e) => {
        state.instansi = e.target.value;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
      });
    }
    $('filter-eselon1').addEventListener('change', (e) => {
      state.eselon1 = e.target.value;
      state.only_saved = false;
      state.page = 1;
      loadFormasiTable();
    });
    $('filter-jabatan').addEventListener('change', (e) => {
      state.jabatan = e.target.value;
      state.only_saved = false;
      state.page = 1;
      loadFormasiTable();
    });
    $('filter-jenjang').addEventListener('change', (e) => {
      state.jenjang = e.target.value;
      state.only_saved = false;
      state.page = 1;
      loadFormasiTable();
    });
    if ($('filter-jenis-formasi')) {
      $('filter-jenis-formasi').addEventListener('change', (e) => {
        state.jenis_formasi = e.target.value;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
      });
    }
    $('filter-min-kuota').addEventListener('change', (e) => {
      state.min_kuota = e.target.value;
      state.only_saved = false;
      state.page = 1;
      loadFormasiTable();
    });
    if ($('filter-keketatan-2024')) {
      $('filter-keketatan-2024').addEventListener('change', (e) => {
        state.keketatan_2024 = e.target.value;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
      });
    }
    if ($('filter-skb-mode')) {
      $('filter-skb-mode').addEventListener('change', (e) => {
        state.skb_mode = e.target.value;
        if (state.skb_mode === 'cat_only') {
          state.skb_tags = [];
          syncSkbChecklistUi();
        }
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
      });
    }
    document.querySelectorAll('[data-skb-logic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLogic = btn.getAttribute('data-skb-logic') === 'exclude' ? 'exclude' : 'has';
        if (state.skb_tag_logic === nextLogic) return;
        state.skb_tag_logic = nextLogic;
        if (nextLogic === 'has' && state.skb_tags.length && state.skb_mode === 'cat_only') {
          state.skb_mode = '';
          if ($('filter-skb-mode')) $('filter-skb-mode').value = '';
        }
        syncSkbChecklistUi();
        if (state.skb_tags.length) {
          state.only_saved = false;
          state.page = 1;
          loadFormasiTable();
        }
      });
    });
    if ($('filter-skb-tags-list')) {
      $('filter-skb-tags-list').addEventListener('change', (e) => {
        const cb = e.target.closest('input[type="checkbox"]');
        if (!cb) return;
        const val = cb.value;
        if (cb.checked) {
          if (!state.skb_tags.includes(val)) state.skb_tags.push(val);
          if (state.skb_tag_logic === 'has' && state.skb_mode === 'cat_only') {
            state.skb_mode = '';
            if ($('filter-skb-mode')) $('filter-skb-mode').value = '';
          }
        } else {
          state.skb_tags = state.skb_tags.filter((t) => t !== val);
        }
        syncSkbChecklistUi();
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
      });
    }
    $('filter-sort').addEventListener('change', (e) => {
      state.sort_by = e.target.value;
      state.page = 1;
      loadFormasiTable();
    });

    document.querySelector('.quick-presets-cluster').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset]');
      if (!btn) return;
      const p = btn.getAttribute('data-preset');
      if (p === 'saved') {
        state.only_saved = !state.only_saved;
        state.page = 1;
        loadFormasiTable();
        return;
      }
      resetAllFilters(true);
      if (p === 'skb_cat_only') {
        state.skb_mode = 'cat_only';
        if ($('filter-skb-mode')) $('filter-skb-mode').value = 'cat_only';
      } else if (p === 'sma') {
        state.jenjang = 'SMA/SMK';
        $('filter-jenjang').value = 'SMA/SMK';
      } else if (p === 's1') {
        state.jenjang = 'D-IV/S-1';
        $('filter-jenjang').value = 'D-IV/S-1';
      } else if (p === 'd3') {
        state.jenjang = 'D-III';
        $('filter-jenjang').value = 'D-III';
      } else if (p === 'big_kuota') {
        state.min_kuota = '10';
        $('filter-min-kuota').value = '10';
      }
      loadFormasiTable();
    });

    $('active-chips-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-clear-key]');
      if (!btn) return;
      cancelFilterTimers();
      const key = btn.getAttribute('data-clear-key');
      if (key === 'saved') state.only_saved = false;
      else if (key === 'q') { state.q = ''; $('filter-q').value = ''; }
      else if (key === 'instansi') { state.instansi = ''; if ($('filter-instansi')) $('filter-instansi').value = ''; }
      else if (key === 'jurusan') { state.jurusan = ''; $('filter-jurusan').value = ''; }
      else if (key === 'eselon1') { state.eselon1 = ''; $('filter-eselon1').value = ''; }
      else if (key === 'jabatan') { state.jabatan = ''; $('filter-jabatan').value = ''; }
      else if (key === 'lokasi') { state.lokasi = ''; $('filter-lokasi').value = ''; }
      else if (key === 'jenjang') { state.jenjang = ''; $('filter-jenjang').value = ''; }
      else if (key === 'jenis_formasi') { state.jenis_formasi = ''; if ($('filter-jenis-formasi')) $('filter-jenis-formasi').value = ''; }
      else if (key === 'min_kuota') { state.min_kuota = ''; $('filter-min-kuota').value = ''; }
      else if (key === 'keketatan_2024') { state.keketatan_2024 = ''; if ($('filter-keketatan-2024')) $('filter-keketatan-2024').value = ''; }
      else if (key === 'skb_mode') { state.skb_mode = ''; if ($('filter-skb-mode')) $('filter-skb-mode').value = ''; }
      else if (key && key.startsWith('skb_tag:')) {
        const tag = key.slice('skb_tag:'.length);
        state.skb_tags = state.skb_tags.filter((t) => t !== tag);
        syncSkbChecklistUi();
      }
      state.page = 1;
      loadFormasiTable();
    });

    $('analytics-drawer').addEventListener('click', (e) => {
      const jBtn = e.target.closest('[data-chart-jurusan]');
      if (jBtn) {
        const val = jBtn.getAttribute('data-chart-jurusan');
        state.jurusan = state.jurusan === val ? '' : val;
        $('filter-jurusan').value = state.jurusan;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
        return;
      }
      const eBtn = e.target.closest('[data-chart-eselon1]');
      if (eBtn) {
        const val = eBtn.getAttribute('data-chart-eselon1');
        state.eselon1 = state.eselon1 === val ? '' : val;
        $('filter-eselon1').value = state.eselon1;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
        return;
      }
      const jabBtn = e.target.closest('[data-chart-jabatan]');
      if (jabBtn) {
        const val = jabBtn.getAttribute('data-chart-jabatan');
        state.jabatan = state.jabatan === val ? '' : val;
        $('filter-jabatan').value = state.jabatan;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
        return;
      }
      const jenjBtn = e.target.closest('[data-chart-jenjang]');
      if (jenjBtn) {
        const val = jenjBtn.getAttribute('data-chart-jenjang');
        state.jenjang = state.jenjang === val ? '' : val;
        $('filter-jenjang').value = state.jenjang;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
        return;
      }
      const k24Btn = e.target.closest('[data-chart-keketatan24]');
      if (k24Btn) {
        const val = k24Btn.getAttribute('data-chart-keketatan24');
        state.keketatan_2024 = state.keketatan_2024 === val ? '' : val;
        if ($('filter-keketatan-2024')) $('filter-keketatan-2024').value = state.keketatan_2024;
        state.only_saved = false;
        state.page = 1;
        loadFormasiTable();
      }
    });

    $('btn-view-table').addEventListener('click', () => { state.viewMode = 'table'; renderCurrentView(); });
    $('btn-view-cards').addEventListener('click', () => { state.viewMode = 'cards'; renderCurrentView(); });
    $('page-size-select').addEventListener('change', (e) => {
      state.limit = Number(e.target.value) || 20;
      state.page = 1;
      loadFormasiTable();
    });

    $('pagination-controls').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn || btn.disabled) return;
      state.page = Number(btn.getAttribute('data-page')) || 1;
      loadFormasiTable();
      $('section-table').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('section-table').addEventListener('click', (e) => {
      const bm = e.target.closest('[data-toggle-bookmark]');
      if (bm) {
        toggleBookmark(bm.getAttribute('data-toggle-bookmark'));
        return;
      }
      const det = e.target.closest('[data-open-detail]');
      if (det) {
        openDetailModal(det.getAttribute('data-open-detail'));
      }
    });

    $('btn-close-detail').addEventListener('click', () => closeModal('modal-detail'));
    $('btn-detail-close-footer').addEventListener('click', () => closeModal('modal-detail'));

    if ($('detail-req-checklist-body')) {
      $('detail-req-checklist-body').addEventListener('change', (e) => {
        const cb = e.target.closest('input[type="checkbox"][data-check-key]');
        if (!cb || !state.activeDetail) return;
        const key = cb.getAttribute('data-check-key');
        setFormasiChecklistItem(state.activeDetail.formasi_id, key, cb.checked);
        const label = cb.closest('.req-check-item');
        if (label) label.classList.toggle('is-checked', cb.checked);
        updateChecklistProgress(state.activeDetail.formasi_id);
      });
    }

    if ($('btn-reset-checklist')) {
      $('btn-reset-checklist').addEventListener('click', () => {
        if (!state.activeDetail) return;
        clearFormasiChecklist(state.activeDetail.formasi_id);
        const body = $('detail-req-checklist-body');
        if (body) {
          body.querySelectorAll('input[type="checkbox"][data-check-key]').forEach((cb) => {
            cb.checked = false;
            const lbl = cb.closest('.req-check-item');
            if (lbl) lbl.classList.remove('is-checked');
          });
        }
        updateChecklistProgress(state.activeDetail.formasi_id);
        showToast('Checklist berkas untuk formasi ini direset.', 'warn');
      });
    }
    $('btn-detail-bookmark').addEventListener('click', () => {
      if (state.activeDetail) toggleBookmark(state.activeDetail.formasi_id);
    });
    $('detail-majors-cloud').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-jurusan]');
      if (!btn) return;
      state.jurusan = btn.getAttribute('data-pick-jurusan') || '';
      $('filter-jurusan').value = state.jurusan;
      state.only_saved = false;
      state.page = 1;
      closeModal('modal-detail');
      loadFormasiTable();
    });

    $('sim-tukin-pct').addEventListener('input', recalculateSimulation);
    $('sim-status').addEventListener('change', recalculateSimulation);
    $('sim-keluarga').addEventListener('change', recalculateSimulation);

    $('btn-open-compare').addEventListener('click', openCompareModal);
    $('btn-close-compare').addEventListener('click', () => closeModal('modal-compare'));
    $('btn-compare-close-footer').addEventListener('click', () => closeModal('modal-compare'));
    if ($('compare-body')) {
      $('compare-body').addEventListener('change', (e) => {
        const cb = e.target.closest('input[type="checkbox"][data-compare-fid][data-check-key]');
        if (!cb) return;
        const fid = cb.getAttribute('data-compare-fid');
        const key = cb.getAttribute('data-check-key');
        setFormasiChecklistItem(fid, key, cb.checked);
        const label = cb.closest('.compare-check-item');
        if (label) label.classList.toggle('is-checked', cb.checked);
        updateCompareChecklistProgress(fid);
      });
      $('compare-body').addEventListener('click', (e) => {
        const resetBtn = e.target.closest('[data-compare-reset-fid]');
        if (resetBtn) {
          const fid = resetBtn.getAttribute('data-compare-reset-fid');
          clearFormasiChecklist(fid);
          $('compare-body')
            .querySelectorAll('input[type="checkbox"][data-compare-fid]')
            .forEach((cb) => {
              if (cb.getAttribute('data-compare-fid') === fid) {
                cb.checked = false;
                const lbl = cb.closest('.compare-check-item');
                if (lbl) lbl.classList.remove('is-checked');
              }
            });
          updateCompareChecklistProgress(fid);
          showToast('Checklist berkas untuk formasi ini direset.', 'warn');
          return;
        }
        const removeBtn = e.target.closest('[data-compare-remove-fid]');
        if (removeBtn) {
          const fid = removeBtn.getAttribute('data-compare-remove-fid');
          state.bookmarks = state.bookmarks.filter((id) => id !== fid);
          saveBookmarks();
          const remaining = state.compareItems.filter((it) => it.formasi_id !== fid);
          renderCompareItems(remaining);
          updateDetailBookmarkBtn();
          if (state.only_saved) loadFormasiTable();
          else renderCurrentView();
          showToast('Formasi dihapus dari daftar Tersimpan.', 'warn');
          return;
        }
        const openBtn = e.target.closest('[data-compare-open-detail]');
        if (openBtn) {
          const fid = openBtn.getAttribute('data-compare-open-detail');
          closeModal('modal-compare');
          openDetailModal(fid);
        }
      });
    }
    $('btn-clear-bookmarks').addEventListener('click', () => {
      state.bookmarks = [];
      saveBookmarks();
      openCompareModal();
      if (state.only_saved) loadFormasiTable();
      else renderCurrentView();
    });

    [$('modal-detail'), $('modal-compare')].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if ($('jurusan-popover') && !$('jurusan-popover').classList.contains('hidden')) {
          cancelFilterTimers();
          $('jurusan-popover').classList.add('hidden');
        }
        closeModal('modal-detail');
        closeModal('modal-compare');
        return;
      }
      if (e.key === 'Tab') {
        const openModal = !$('modal-detail').classList.contains('hidden')
          ? $('modal-detail')
          : !$('modal-compare').classList.contains('hidden')
          ? $('modal-compare')
          : null;
        if (openModal) {
          const focusables = Array.from(
            openModal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')
          ).filter((el) => el.offsetParent !== null);
          if (focusables.length) {
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }
      }
    });

    if ($('btn-share-detail')) {
      $('btn-share-detail').addEventListener('click', async () => {
        if (!state.activeDetail || !state.activeDetail.formasi_id) return;
        const link = buildShareableFilterUrl(state.activeDetail.formasi_id);
        const ok = await copyTextToClipboard(link);
        if (ok) {
          showToast('Tautan langsung formasi berhasil disalin!', 'success');
          window.dispatchEvent(new CustomEvent('sscasn:value-action', { detail: { type: 'copy_link' } }));
        } else {
          showToast('Gagal menyalin otomatis.', 'warn');
        }
      });
    }

    if ($('btn-copy-saved-summary')) {
      $('btn-copy-saved-summary').addEventListener('click', async () => {
        if (!state.compareItems || !state.compareItems.length) {
          showToast('Belum ada formasi tersimpan untuk disalin.', 'warn');
          return;
        }
        const summary = buildSavedSummaryText(state.compareItems);
        const ok = await copyTextToClipboard(summary);
        if (ok) {
          showToast('Ringkasan ' + state.compareItems.length + ' formasi & checklist disalin!', 'success');
          window.dispatchEvent(new CustomEvent('sscasn:value-action', { detail: { type: 'copy_summary' } }));
        } else {
          showToast('Gagal menyalin ringkasan ke clipboard.', 'warn');
        }
      });
    }

    if ($('btn-toggle-bkn-pelamar')) {
      $('btn-toggle-bkn-pelamar').addEventListener('click', () => {
        state.bknPelamarOpen = !state.bknPelamarOpen;
        renderBknPelamarPanel();
      });
    }

    ['kpi-pelamar-wrap', 'kpi-submit-wrap'].forEach((id) => {
      const el = $(id);
      if (!el) return;
      el.style.cursor = 'pointer';
      el.addEventListener('click', () => {
        if (!state.bknPelamarData || !state.bknPelamarData.available) return;
        state.bknPelamarOpen = true;
        renderBknPelamarPanel();
        const sec = $('bkn-pelamar-section');
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });

    if ($('bkn-pelamar-drawer')) {
      $('bkn-pelamar-drawer').addEventListener('click', (e) => {
        const sortBtn = e.target.closest('[data-bkn-sort]');
        if (sortBtn) {
          state.bknPelamarSort = sortBtn.getAttribute('data-bkn-sort') || 'pelamar_desc';
          renderBknPelamarPanel();
          return;
        }
        const pickBtn = e.target.closest('[data-bkn-pick-instansi]');
        if (pickBtn) {
          const nm = pickBtn.getAttribute('data-bkn-pick-instansi') || '';
          state.instansi = nm;
          state.only_saved = false;
          state.page = 1;
          if ($('filter-instansi')) $('filter-instansi').value = nm;
          loadFormasiTable();
          showToast('Menampilkan formasi ' + nm, 'success');
          const tbl = $('section-table');
          if (tbl) tbl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    $('btn-copy-nmid').addEventListener('click', async () => {
      const ok = await copyTextToClipboard('ID1025421073475');
      if (ok) {
        showToast('NMID QRIS berhasil disalin.', 'success');
      } else {
        showToast('Salin manual NMID: ID1025421073475', 'warn');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadBookmarks();
    const initialDetailId = restoreStateFromUrl();
    bindEvents();
    loadStats();
    loadBknPelamarInstansi();
    loadFilters();
    loadFormasiTable();
    if (initialDetailId) {
      openDetailModal(initialDetailId);
    }
  });
})();
