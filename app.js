let currentView = "hari";
let timelineStartHour = 7;
let timelineTotalHours = 17;

// State Daftar Pegawai
let empActiveFilter = "all";
let empSearchQuery = "";
let selectedEmployeeId = null;
let empModalMode = "view"; // "view" | "add" | "edit"
let pendingEmpPhotoDataUrl = "";
let quickPhotoTargetEmpId = null;

// State Riwayat Rapat (Meeting History)
let repSearchQuery = "";
let repDomainFilter = "all";
let repStatusFilter = "all";
let selectedReportId = "";
let repShowAllLinks = false;
let subIssueQuery = "";
let subIssueCategory = "all";
let viewerCompactReport = false;

// State Knowledge Linkage Graph
let graphMode = "reports"; // "reports" | "themes"
let graphEdgeThreshold = 3;
let graphQuery = "";
let graphThemeId = "T15";
let graphSelectedId = "";
let graphNodes = {};
let graphZoom = 1;
let graphPan = { x: 0, y: 0 };
let graphDrag = null;
let graphPointerBound = false;

// State Multi-Select Pegawai pada Modal Kehadiran & Agenda Pimpinan
let selectedAttAgendaIds = [];
let selectedAttDinasIds = [];
let selectedAttCutiIds = [];
let selectedAttExtraIds = [];
let selectedLeadPesertaIds = [];
let selectedActPicEmpIds = [];

function isAdminMode() {
  return document.body && document.body.dataset.mode === "admin";
}

// Daftar Callout Percakapan Maskot Kojib
const MASCOT_QUOTES = [
  "Halo, ada kegiatan apa hari ini",
  "Pajak Kuat, Indonesia Maju",
  "Yo ayo, ayo Subdit Pengawasan Strategis"
];
let currentQuoteIdx = 0;
let mascotVisible = true;
let quoteIntervalId = null;

// Signature state untuk mendeteksi perubahan status real-time tanpa flicker
let lastRealtimeSignature = "";
let gsheetIntervalTimer = null;
let gsheetSyncInFlight = false;

// =========================================================
// DATE, TIME & AVATAR HELPERS
// =========================================================

function getNowParts(now = new Date()) {
  const todayISO = getLocalISODate(now);
  const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const nowHMS = secondsToHMS(nowSec);
  return { now, todayISO, nowSec, nowHMS };
}

function formatDateIDLong(dateObj) {
  return dateObj.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function formatDateIDWithDay(dateObj) {
  return dateObj.toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function formatCountdownShort(diffSec) {
  const sec = Math.max(0, Math.floor(diffSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatPctID(count, total) {
  if (!total || total <= 0) return "0%";
  return ((count / total) * 100).toFixed(1).replace(".", ",") + "%";
}

function getItemTimePhase(itemDateISO, startSeconds, endSeconds, todayISO, nowSec) {
  if (itemDateISO < todayISO) return "completed";
  if (itemDateISO > todayISO) return "upcoming";
  if (nowSec >= startSeconds && nowSec < endSeconds) return "ongoing";
  if (nowSec < startSeconds) return "upcoming";
  return "completed";
}

function sortItemsByRealtimePriority(items, todayISO, nowSec) {
  const rank = { ongoing: 0, upcoming: 1, completed: 2 };
  return [...items].sort((a, b) => {
    const phaseA = getItemTimePhase(a.date, a.startSeconds, a.endSeconds, todayISO, nowSec);
    const phaseB = getItemTimePhase(b.date, b.startSeconds, b.endSeconds, todayISO, nowSec);
    if (rank[phaseA] !== rank[phaseB]) return rank[phaseA] - rank[phaseB];
    return a.startSeconds - b.startSeconds;
  });
}

function sanitizeHMSInput(rawVal, fallbackHMS = "09:00:00") {
  if (!rawVal) return fallbackHMS;
  const cleaned = rawVal.trim().replace(/\./g, ":");
  if (/^\d{6}$/.test(cleaned)) {
    const h = Math.min(23, parseInt(cleaned.slice(0, 2), 10) || 0);
    const m = Math.min(59, parseInt(cleaned.slice(2, 4), 10) || 0);
    const s = Math.min(59, parseInt(cleaned.slice(4, 6), 10) || 0);
    return secondsToHMS(h * 3600 + m * 60 + s);
  }
  const parts = cleaned.split(":");
  if (parts.length >= 2) {
    return secondsToHMS(parseHMS(cleaned));
  }
  const numHour = parseFloat(cleaned);
  if (!Number.isNaN(numHour)) {
    return secondsToHMS(Math.round(numHour * 3600));
  }
  return fallbackHMS;
}

function getInitials(name) {
  if (!name || name === "Belum Diatur") return "--";
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join("");
}

function buildFallbackAvatarSrc(emp) {
  if (typeof makeDefaultEmployeeAvatar === "function") {
    return makeDefaultEmployeeAvatar(emp?.nama || "PG", emp?.kategori || "pegawai", Math.max(0, (Number(emp?.no) || 1) - 1));
  }
  const initials = getInitials(emp?.nama || "PG");
  if (emp?.kategori === "pimpinan") return makeAvatarSVGDataURI(initials, "#0C234B", "#FACC15");
  if (emp?.kategori === "kasi") return makeAvatarSVGDataURI(initials, "#1E3A7A", "#FEF08A");
  return makeAvatarSVGDataURI(initials, "#EEF2FF", "#152852");
}

function getEmployeeAvatarSrc(emp) {
  const fallback = buildFallbackAvatarSrc(emp);
  if (emp && emp.foto) {
    if (typeof SupabasePhotoClient !== "undefined") {
      return SupabasePhotoClient.resolvePhotoSrc(emp.foto, fallback);
    }
    return emp.foto;
  }
  return fallback;
}

function sbPhotoAttr(fotoUri) {
  const s = String(fotoUri || "").trim();
  return s.startsWith("sb://") ? `data-sb-photo="${escapeHTML(s)}"` : "";
}

function formatShortUnit(unit = "") {
  const u = String(unit || "").trim();
  if (!u) return "";
  return u
    .replace(/Pengawasan Wajib Pajak Strategis/gi, "PWPS")
    .replace(/Subdirektorat/gi, "Subdit");
}

function getTierLabel(kategori) {
  if (kategori === "pimpinan") return "Pimpinan";
  if (kategori === "kasi") return "Kepala Seksi";
  return "Pegawai";
}

function escapeHTML(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Kompres & crop persegi otomatis foto yang diunggah (maks 256x256 JPEG)
 * agar tajam di avatar dan hemat kuota LocalStorage.
 */
function processImageFileToJPEGBlob(file, size = 320) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("File bukan gambar yang valid."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format gambar tidak didukung."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const side = Math.min(img.width, img.height);
        const sx = Math.floor((img.width - side) / 2);
        const sy = Math.floor(Math.max(0, (img.height - side) * 0.18));
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else reject(new Error("Gagal mengonversi foto."));
          },
          "image/jpeg",
          0.86
        );
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadOrEncodeEmployeePhoto(file) {
  if (typeof SupabasePhotoClient !== "undefined" && SupabasePhotoClient.isReady() && VaultSecurity.role === "admin") {
    const jpegBlob = await processImageFileToJPEGBlob(file, 320);
    return await SupabasePhotoClient.uploadAvatarBlob(jpegBlob);
  }
  return await processImageFileToDataURL(file, 256);
}

function processImageFileToDataURL(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("File bukan gambar yang valid."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Gagal membaca file gambar."));
    reader.onload = (evt) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Format gambar tidak didukung."));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function closeModal(modalId) {
  hideHMSPopover();
  const el = document.getElementById(modalId);
  if (el) {
    el.classList.add("hidden");
    el.classList.remove("flex");
  }
}

function showModal(modalId, allowInViewer = false) {
  if (!allowInViewer && !isAdminMode()) return;
  const el = document.getElementById(modalId);
  if (el) {
    el.classList.remove("hidden");
    el.classList.add("flex");
  }
}

// =========================================================
// INTERACTIVE HH:MM:SS TIME PICKER POPOVER (ADMIN ONLY)
// =========================================================

let activeHMSInputEl = null;

function initHMSPopover() {
  const popover = document.getElementById("hms-popover");
  const colH = document.getElementById("hms-col-h");
  const colM = document.getElementById("hms-col-m");
  const colS = document.getElementById("hms-col-s");
  if (!popover || !colH || !colM || !colS) return;

  const buildButtons = (max, unit) =>
    Array.from({ length: max }, (_, i) => {
      const val = String(i).padStart(2, "0");
      return `<button type="button" data-hms-unit="${unit}" data-hms-val="${val}" class="w-full py-1 rounded text-xs font-mono font-bold text-slate-700 hover:bg-[#F7C600]/40 transition">${val}</button>`;
    }).join("");

  colH.innerHTML = buildButtons(24, "h");
  colM.innerHTML = buildButtons(60, "m");
  colS.innerHTML = buildButtons(60, "s");

  popover.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-hms-unit]");
    if (!btn || !activeHMSInputEl) return;
    const unit = btn.dataset.hmsUnit;
    const val = btn.dataset.hmsVal;
    const current = sanitizeHMSInput(activeHMSInputEl.value).split(":");
    if (unit === "h") current[0] = val;
    if (unit === "m") current[1] = val;
    if (unit === "s") current[2] = val;
    setActiveHMSValue(current.join(":"));
  });

  document.getElementById("hms-btn-now").addEventListener("click", () => {
    if (!activeHMSInputEl) return;
    const { nowHMS } = getNowParts();
    setActiveHMSValue(nowHMS, true);
  });

  document.getElementById("hms-btn-done").addEventListener("click", hideHMSPopover);

  document.querySelectorAll(".hms-input").forEach((inp) => {
    inp.addEventListener("focus", () => openHMSPopoverFor(inp));
    inp.addEventListener("click", () => openHMSPopoverFor(inp));
    inp.addEventListener("input", updateActivityRangePreview);
    inp.addEventListener("blur", () => {
      inp.value = sanitizeHMSInput(inp.value, inp.defaultValue || "09:00:00");
      updateActivityRangePreview();
    });
  });

  document.querySelectorAll("[data-hms-toggle]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetId = btn.dataset.hmsToggle;
      const inp = document.getElementById(targetId);
      if (inp) openHMSPopoverFor(inp);
    });
  });

  document.addEventListener("mousedown", (e) => {
    if (popover.classList.contains("hidden")) return;
    if (
      popover.contains(e.target) ||
      (activeHMSInputEl && activeHMSInputEl.contains(e.target)) ||
      e.target.closest("[data-hms-toggle]")
    ) {
      return;
    }
    hideHMSPopover();
  });
}

function setActiveHMSValue(hmsStr, scrollIntoView = false) {
  if (!activeHMSInputEl) return;
  activeHMSInputEl.value = hmsStr;
  document.getElementById("hms-current-preview").textContent = hmsStr;
  highlightHMSColumns(hmsStr, scrollIntoView);
  updateActivityRangePreview();
}

function highlightHMSColumns(hmsStr, scrollIntoView = false) {
  const [hh, mm, ss] = sanitizeHMSInput(hmsStr).split(":");
  const map = { h: hh, m: mm, s: ss };
  ["h", "m", "s"].forEach((unit) => {
    const col = document.getElementById(`hms-col-${unit}`);
    if (!col) return;
    col.querySelectorAll("[data-hms-val]").forEach((btn) => {
      const active = btn.dataset.hmsVal === map[unit];
      btn.className = active
        ? "w-full py-1 rounded text-xs font-mono font-extrabold bg-[#152852] text-[#F7C600]"
        : "w-full py-1 rounded text-xs font-mono font-bold text-slate-700 hover:bg-[#F7C600]/40 transition";
      if (active && scrollIntoView) {
        btn.scrollIntoView({ block: "center" });
      }
    });
  });
}

function openHMSPopoverFor(inputEl) {
  const popover = document.getElementById("hms-popover");
  if (!popover) return;
  activeHMSInputEl = inputEl;
  const normalized = sanitizeHMSInput(inputEl.value, "09:00:00");
  document.getElementById("hms-current-preview").textContent = normalized;
  popover.classList.remove("hidden");

  const rect = inputEl.getBoundingClientRect();
  const popW = 250;
  const popH = 260;
  let left = Math.min(window.innerWidth - popW - 12, Math.max(12, rect.left));
  let top = rect.bottom + 6;
  if (top + popH > window.innerHeight - 12) {
    top = Math.max(12, rect.top - popH - 6);
  }
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;

  highlightHMSColumns(normalized, true);
}

function hideHMSPopover() {
  const popover = document.getElementById("hms-popover");
  if (popover) popover.classList.add("hidden");
  activeHMSInputEl = null;
}

function updateActivityRangePreview() {
  const startInput = document.getElementById("act-start-time");
  const durInput = document.getElementById("act-duration");
  const previewEl = document.getElementById("act-range-preview");
  if (!startInput || !durInput || !previewEl) return;

  const startHMS = sanitizeHMSInput(startInput.value, "09:00:00");
  const startSec = parseHMS(startHMS);
  const durHours = Math.max(0.1, parseFloat(durInput.value) || 1);
  const endSec = Math.min(86399, startSec + Math.round(durHours * 3600));
  previewEl.textContent = `${secondsToHMS(startSec)} - ${secondsToHMS(endSec)}`;
}

// =========================================================
// MASCOT CALLOUT CONTROLLER
// =========================================================

function updateMascotQuote(index) {
  currentQuoteIdx = (index + MASCOT_QUOTES.length) % MASCOT_QUOTES.length;
  const textEl = document.getElementById("mascot-speech-text");
  const dotsEl = document.getElementById("mascot-dots");
  if (!textEl || !dotsEl) return;

  textEl.style.opacity = "0";
  setTimeout(() => {
    textEl.textContent = `"${MASCOT_QUOTES[currentQuoteIdx]}"`;
    textEl.style.opacity = "1";
  }, 150);

  dotsEl.innerHTML = MASCOT_QUOTES.map((_, idx) => `
    <span class="h-1.5 ${idx === currentQuoteIdx ? "w-4 bg-[#152852]" : "w-1.5 bg-slate-300"} rounded-full transition-all"></span>
  `).join("");
}

function startMascotCarousel() {
  if (quoteIntervalId) clearInterval(quoteIntervalId);
  quoteIntervalId = setInterval(() => {
    updateMascotQuote(currentQuoteIdx + 1);
  }, 5000);
}

// =========================================================
// DYNAMIC EMPLOYEE DROPDOWN & MULTI-CHIP HELPERS
// =========================================================

function resolveEmployeeNamesFromIds(empIds = [], fallbackNamesStr = "") {
  const resolved = empIds
    .map(id => MandorDB.getEmployeeById(id))
    .filter(Boolean)
    .map(e => e.nama);
  if (resolved.length > 0) return resolved.join(", ");
  return fallbackNamesStr || "";
}

function buildEmployeeSelectOptions(placeholderText = "-- Pilih dari Daftar Pegawai --", selectedIdsToExclude = [], currentSelectedId = "") {
  const employees = MandorDB.data.employees || [];
  if (employees.length === 0) {
    return `<option value="">(Daftar Pegawai kosong — isi di menu Daftar Pegawai)</option>`;
  }

  const tierOrder = { pimpinan: 0, kasi: 1, pegawai: 2 };
  const sorted = [...employees].sort((a, b) => {
    const tA = tierOrder[a.kategori] ?? 2;
    const tB = tierOrder[b.kategori] ?? 2;
    if (tA !== tB) return tA - tB;
    const nA = Number(a.no) || 9999;
    const nB = Number(b.no) || 9999;
    if (nA !== nB) return nA - nB;
    return a.nama.localeCompare(b.nama, "id");
  });

  const options = sorted.map((emp) => {
    const excluded = selectedIdsToExclude.includes(String(emp.id));
    const selectedAttr = String(emp.id) === String(currentSelectedId) ? "selected" : "";
    const disabledAttr = excluded ? "disabled" : "";
    const shortUnit = formatShortUnit(emp.unit);
    const roleLabel = shortUnit ? `${emp.jabatan} - ${shortUnit}` : emp.jabatan;
    return `<option value="${escapeHTML(emp.id)}" ${selectedAttr} ${disabledAttr}>${escapeHTML(emp.nama)} — ${escapeHTML(roleLabel)} (${escapeHTML(emp.nip)})${excluded ? " ✓" : ""}</option>`;
  }).join("");

  return `<option value="">${escapeHTML(placeholderText)}</option>${options}`;
}

function renderSelectedEmployeeChips(containerId, empIds, removeCallbackName) {
  const box = document.getElementById(containerId);
  if (!box) return;

  if (!empIds || empIds.length === 0) {
    box.innerHTML = `<span class="text-[11px] text-slate-400 italic">Belum ada pegawai dipilih</span>`;
    return;
  }

  box.innerHTML = empIds.map((id) => {
    const emp = MandorDB.getEmployeeById(id);
    const label = emp ? emp.nama : id;
    const avatarSrc = getEmployeeAvatarSrc(emp || { nama: label });
    return `
      <span class="inline-flex items-center gap-1.5 bg-white border border-slate-300 rounded-full pl-1 pr-2 py-0.5 text-xs font-bold text-[#152852] shadow-2xs">
        <img src="${avatarSrc}" ${sbPhotoAttr(emp?.foto)} alt="" class="w-4 h-4 rounded-full object-cover shrink-0" />
        <span class="truncate max-w-[130px]">${escapeHTML(label)}</span>
        <button type="button" onclick="${removeCallbackName}('${escapeHTML(id)}')" class="text-rose-500 hover:text-rose-700 font-extrabold leading-none ml-0.5">✕</button>
      </span>
    `;
  }).join("");
}

// =========================================================
// VIEW ROUTING & RENDER FUNCTIONS
// =========================================================

function computeRealtimeSignature(todayISO, nowSec, currentHour) {
  const db = MandorDB.data;
  const actSig = db.activities
    .filter(a => a.date === todayISO)
    .map(a => `${a.id}:${getItemTimePhase(a.date, a.startSeconds, a.endSeconds, todayISO, nowSec)}:${a.nomorNd || ""}:${a.lokasi || ""}:${a.pic || ""}:${(a.picEmpIds || []).join("+")}:${a.unitInCharge || ""}:${(a.reportIds || []).join("+")}`)
    .join(",");
  const leadSig = db.leadershipAgenda
    .filter(l => l.date === todayISO)
    .map(l => `${l.id}:${getItemTimePhase(l.date, l.startSeconds, l.endSeconds, todayISO, nowSec)}:${(l.reportIds || []).join("+")}`)
    .join(",");
  return `${todayISO}|H${currentHour}|V:${currentView}|E:${db.employees.length}|R:${(db.reports || []).length}|LNK:${(db.links || []).length}|A:${actSig}|L:${leadSig}`;
}

function switchMainView(viewName, opts = {}) {
  currentView = viewName;
  if (opts.reportId) {
    selectedReportId = String(opts.reportId);
    repShowAllLinks = false;
  }
  if (opts.graphSelect !== undefined) {
    graphSelectedId = String(opts.graphSelect);
  }
  if (opts.graphMode) {
    graphMode = opts.graphMode;
  }
  if (opts.themeId) {
    graphThemeId = String(opts.themeId);
    graphMode = "themes";
    graphSelectedId = String(opts.themeId);
  }

  document.querySelectorAll(".nav-btn").forEach((b) => {
    const isAct = b.dataset.view === currentView;
    if (isAct) {
      b.classList.add("active", "bg-[#F7C600]", "text-[#152852]", "font-bold", "shadow-sm");
      b.classList.remove("text-white/85", "font-semibold");
    } else {
      b.classList.remove("active", "bg-[#F7C600]", "text-[#152852]", "font-bold", "shadow-sm");
      b.classList.add("text-white/85", "font-semibold");
    }
  });

  renderAll();
}

function renderAll(now = new Date()) {
  const { todayISO, nowSec } = getNowParts(now);

  const wallboardEl = document.getElementById("wallboard-main");
  const pegawaiEl = document.getElementById("pegawai-main");
  const riwayatEl = document.getElementById("riwayat-main");
  const graphEl = document.getElementById("graph-main");

  [wallboardEl, pegawaiEl, riwayatEl, graphEl].forEach((el) => {
    if (el) el.classList.add("hidden");
  });

  renderHeaderStatus();

  if (currentView === "pegawai") {
    if (pegawaiEl) pegawaiEl.classList.remove("hidden");
    renderEmployeeDirectory();
  } else if (currentView === "riwayat") {
    if (riwayatEl) riwayatEl.classList.remove("hidden");
    renderMeetingHistory();
  } else if (currentView === "graph") {
    if (graphEl) graphEl.classList.remove("hidden");
    renderLinkageGraph();
  } else {
    if (wallboardEl) wallboardEl.classList.remove("hidden");
    renderAttendance();
    renderLeadership(todayISO, nowSec);
    renderTodayFeed(todayISO, nowSec);
    renderActiveView(now, todayISO, nowSec);
    updateLiveDOMIndicators(now, todayISO, nowSec);
  }

  lastRealtimeSignature = computeRealtimeSignature(todayISO, nowSec, now.getHours());
}

function getTotalAttendancePegawai() {
  const s = MandorDB.data.attendanceSummary;
  const extraSum = MandorDB.data.extraAttendance.reduce((acc, x) => acc + (Number(x.count) || 0), 0);
  return Math.max(s.hadirCount, s.agendaCount) + s.dinasCount + s.cutiCount + extraSum;
}

function renderHeaderStatus() {
  const badge = document.getElementById("header-subtext");
  const db = MandorDB.data;
  const empTotal = db.employees.length;
  const repTotal = (db.reports || []).length;
  const navRepBadge = document.getElementById("nav-reports-badge");
  if (navRepBadge) navRepBadge.textContent = String(repTotal);

  const gcfg = db.gsheetConfig || {};
  const viewerLink = document.getElementById("viewer-gsheet-link");
  if (viewerLink && gcfg.spreadsheetUrl) {
    viewerLink.href = gcfg.spreadsheetUrl;
  }
  const gdot = document.getElementById("gsheet-header-dot");
  if (gdot) {
    gdot.className = gcfg.autoSync
      ? "w-2 h-2 rounded-full bg-emerald-800 live-dot"
      : "w-2 h-2 rounded-full bg-slate-500";
  }

  if (!badge) return;
  const sheetNote = gcfg.autoSync ? "📊 Sheet Auto-Sync" : "Lokal";
  if (isAdminMode()) {
    badge.textContent = `● ${sheetNote} • ${empTotal} Pegawai • ${repTotal} Riwayat Rapat`;
  } else {
    badge.textContent = `● ${sheetNote} • ${empTotal} Pegawai • ${repTotal} Riwayat Rapat`;
  }
}

// =========================================================
// RENDER DAFTAR PEGAWAI (COMMAND THEME DIRECTORY)
// =========================================================

function renderEmployeeDirectory() {
  const gridEl = document.getElementById("employee-grid");
  const gridSectionEl = document.getElementById("employee-grid-section");
  const emptyEl = document.getElementById("emp-empty-state");
  const summaryEl = document.getElementById("emp-roster-summary");
  const statusEl = document.getElementById("emp-filter-status");
  const badgeEl = document.getElementById("employees-badge");
  if (!gridEl) return;

  const admin = isAdminMode();
  const employees = MandorDB.data.employees || [];
  const q = empSearchQuery.trim().toLowerCase();
  const tierOrder = { pimpinan: 0, kasi: 1, pegawai: 2 };

  const filtered = employees
    .filter((emp) => {
      const matchTier = empActiveFilter === "all" || emp.kategori === empActiveFilter;
      const matchQuery =
        !q ||
        emp.nama.toLowerCase().includes(q) ||
        emp.nip.toLowerCase().includes(q) ||
        emp.jabatan.toLowerCase().includes(q) ||
        String(emp.unit || "").toLowerCase().includes(q);
      return matchTier && matchQuery;
    })
    .sort((a, b) => {
      const tA = tierOrder[a.kategori] ?? 2;
      const tB = tierOrder[b.kategori] ?? 2;
      if (tA !== tB) return tA - tB;
      const nA = Number(a.no) || 9999;
      const nB = Number(b.no) || 9999;
      if (nA !== nB) return nA - nB;
      return a.nama.localeCompare(b.nama, "id");
    });

  const cPimp = employees.filter(e => e.kategori === "pimpinan").length;
  const cKasi = employees.filter(e => e.kategori === "kasi").length;
  const cStaf = employees.filter(e => e.kategori === "pegawai").length;

  if (summaryEl) summaryEl.textContent = `${cPimp} PIMPINAN • ${cKasi} KASI • ${cStaf} PEGAWAI`;
  if (statusEl) statusEl.textContent = `Menampilkan ${filtered.length} dari ${employees.length} pegawai`;
  if (badgeEl) badgeEl.textContent = String(filtered.length);

  if (filtered.length === 0) {
    if (gridSectionEl) gridSectionEl.classList.add("hidden");
    if (emptyEl) {
      emptyEl.classList.remove("hidden");
      const titleEl = document.getElementById("emp-empty-title");
      const descEl = document.getElementById("emp-empty-desc");
      const resetBtn = document.getElementById("btn-reset-emp-filter");
      const seedBtn = document.getElementById("btn-seed-employees");

      if (employees.length === 0) {
        if (titleEl) titleEl.textContent = "Database Daftar Pegawai Kosong";
        if (descEl) descEl.textContent = admin
          ? "Silakan tambahkan data pegawai baru (Nama, NIP, Jabatan, Foto) atau muat contoh data placeholder."
          : "Belum ada data pegawai yang ditambahkan oleh Administrator.";
        if (resetBtn) resetBtn.classList.add("hidden");
        if (seedBtn && admin) seedBtn.classList.remove("hidden");
      } else {
        if (titleEl) titleEl.textContent = "Pegawai Tidak Ditemukan";
        if (descEl) descEl.textContent = "Coba hapus kata kunci pencarian atau pilih kategori Semua Pegawai.";
        if (resetBtn) resetBtn.classList.remove("hidden");
        if (seedBtn) seedBtn.classList.add("hidden");
      }
    }
    return;
  }

  if (emptyEl) emptyEl.classList.add("hidden");
  if (gridSectionEl) gridSectionEl.classList.remove("hidden");

  gridEl.innerHTML = filtered.map((emp) => {
    const isPimp = emp.kategori === "pimpinan";
    const isKasi = emp.kategori === "kasi";

    const photoRing = isPimp
      ? "border-4 border-[#FACC15] shadow-sm"
      : isKasi
      ? "border-2 border-[#0C234B] shadow-sm"
      : "border-2 border-white shadow-sm";

    const nipBadgeClass = isPimp
      ? "bg-[#0C234B] text-[#FACC15] font-bold"
      : isKasi
      ? "bg-[#FEF9C3] text-[#0C234B] border border-[#FDE047] font-bold"
      : "bg-white border border-[#E2E8F0] text-[#0C234B] font-semibold";

    const avatarSrc = getEmployeeAvatarSrc(emp);

    return `
      <div onclick="openEmployeeViewModal('${escapeHTML(emp.id)}')" role="button" tabindex="0"
        class="group bg-[#F3F5F9] border border-[#E2E8F0] rounded-2xl p-5 flex flex-col items-center text-center gap-3 cursor-pointer hover:bg-[#EEF2FF]/65 hover:border-[#0C234B] hover:shadow-md transition-all">
        <div class="relative">
          <div class="w-20 h-20 rounded-full overflow-hidden bg-[#EEF2FF] shrink-0 flex items-center justify-center ${photoRing}">
            <img src="${avatarSrc}" ${sbPhotoAttr(emp.foto)} alt="${escapeHTML(emp.nama)}" class="w-full h-full object-cover" />
          </div>
          ${admin ? `
            <button type="button" onclick="triggerQuickPhotoUpload(event, '${escapeHTML(emp.id)}')" title="Ubah Foto ${escapeHTML(emp.nama)}"
              class="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#0C234B] hover:bg-[#1E3A7A] text-[#FACC15] border-2 border-white shadow flex items-center justify-center text-xs transition transform hover:scale-110">
              📷
            </button>
          ` : ""}
        </div>

        <div class="flex flex-col items-center gap-1 min-w-0 w-full">
          <h3 class="text-sm font-extrabold text-[#0C234B] leading-snug line-clamp-2">${escapeHTML(emp.nama)}</h3>
          <p class="text-xs font-bold text-[#334155] line-clamp-1">${escapeHTML(emp.jabatan)}</p>
          ${emp.unit ? `<p class="text-[11px] font-medium text-[#475569] leading-tight line-clamp-2">${escapeHTML(emp.unit)}</p>` : ""}
          <span class="mt-1.5 inline-flex items-center px-3 py-0.5 rounded-full font-mono text-[11px] tabular-nums ${nipBadgeClass}">
            ${escapeHTML(emp.nip)}
          </span>
        </div>
      </div>
    `;
  }).join("");
}

function triggerQuickPhotoUpload(event, empId) {
  event.stopPropagation();
  if (!isAdminMode()) return;
  quickPhotoTargetEmpId = empId;
  const input = document.getElementById("quick-photo-input");
  if (input) {
    input.value = "";
    input.click();
  }
}

function openEmployeeViewModal(empId) {
  const emp = MandorDB.getEmployeeById(empId);
  if (!emp) return;
  selectedEmployeeId = String(emp.id);
  empModalMode = "view";

  document.getElementById("emp-modal-title").textContent = "Profil Pegawai";
  document.getElementById("emp-modal-subtitle").textContent = "Detail data kepegawaian Subdit Pengawasan Strategis";

  const detailImg = document.getElementById("emp-detail-photo");
  detailImg.src = getEmployeeAvatarSrc(emp);
  detailImg.alt = emp.nama;
  if (emp.foto && String(emp.foto).startsWith("sb://")) detailImg.dataset.sbPhoto = emp.foto;
  else delete detailImg.dataset.sbPhoto;
  document.getElementById("emp-detail-tier").textContent = getTierLabel(emp.kategori);
  document.getElementById("emp-detail-nama").textContent = emp.nama;
  document.getElementById("emp-detail-jabatan").textContent = emp.jabatan;
  const detailUnitEl = document.getElementById("emp-detail-unit");
  if (detailUnitEl) {
    detailUnitEl.textContent = emp.unit || "Subdirektorat Pengawasan Wajib Pajak Strategis";
  }
  document.getElementById("emp-detail-nip").textContent = `NIP: ${emp.nip}`;

  const viewBox = document.getElementById("emp-modal-view");
  const formBox = document.getElementById("form-employee");
  if (viewBox) viewBox.classList.remove("hidden");
  if (formBox) formBox.classList.add("hidden");

  showModal("modal-employee", true);
}

function openEmployeeFormModal(mode = "add", empId = null) {
  if (!isAdminMode()) return;
  empModalMode = mode;
  const emp = mode === "edit" ? MandorDB.getEmployeeById(empId || selectedEmployeeId) : null;

  document.getElementById("emp-modal-title").textContent = mode === "edit" ? "Edit Data Pegawai" : "Tambah Pegawai Baru";
  document.getElementById("emp-modal-subtitle").textContent = "Kelola Nama, NIP, Jabatan, dan Foto Profil Pegawai";

  document.getElementById("emp-field-id").value = emp ? emp.id : "";
  document.getElementById("emp-field-nama").value = emp ? emp.nama : "";
  document.getElementById("emp-field-nip").value = emp ? emp.nip : "";
  document.getElementById("emp-field-jabatan").value = emp ? emp.jabatan : "";
  const unitField = document.getElementById("emp-field-unit");
  if (unitField) {
    unitField.value = emp ? (emp.unit || "Subdirektorat Pengawasan Wajib Pajak Strategis") : "Seksi Perencanaan Pengawasan Wajib Pajak Strategis";
  }
  document.getElementById("emp-field-kategori").value = emp ? emp.kategori : "pegawai";

  pendingEmpPhotoDataUrl = emp ? (emp.foto || "") : "";
  refreshEmpFormPhotoPreview();

  const fileInput = document.getElementById("emp-field-photo-file");
  if (fileInput) fileInput.value = "";

  const viewBox = document.getElementById("emp-modal-view");
  const formBox = document.getElementById("form-employee");
  if (viewBox) viewBox.classList.add("hidden");
  if (formBox) formBox.classList.remove("hidden");

  showModal("modal-employee", false);
  setTimeout(() => document.getElementById("emp-field-nama")?.focus(), 50);
}

function refreshEmpFormPhotoPreview() {
  const previewImg = document.getElementById("emp-form-photo-preview");
  if (!previewImg) return;
  const tempNama = document.getElementById("emp-field-nama")?.value || "PG";
  const tempKat = document.getElementById("emp-field-kategori")?.value || "pegawai";
  if (pendingEmpPhotoDataUrl) {
    previewImg.src = getEmployeeAvatarSrc({ nama: tempNama, kategori: tempKat, foto: pendingEmpPhotoDataUrl });
    if (String(pendingEmpPhotoDataUrl).startsWith("sb://")) previewImg.dataset.sbPhoto = pendingEmpPhotoDataUrl;
    else delete previewImg.dataset.sbPhoto;
  } else {
    delete previewImg.dataset.sbPhoto;
    previewImg.src = getEmployeeAvatarSrc({ nama: tempNama, kategori: tempKat, foto: "" });
  }
}

// =========================================================
// RENDER WALLBOARD PANELS (DAFTAR HADIR, PIMPINAN, KEGIATAN)
// =========================================================

function renderAttendance() {
  const container = document.getElementById("attendance-list");
  if (!container) return;
  const s = MandorDB.data.attendanceSummary;
  const extra = MandorDB.data.extraAttendance;
  const admin = isAdminMode();

  const effectiveHadir = Math.max(s.hadirCount, s.agendaCount);
  const diRuangan = Math.max(0, effectiveHadir - s.agendaCount);
  const extraSum = extra.reduce((acc, x) => acc + (Number(x.count) || 0), 0);
  const totalPegawai = effectiveHadir + s.dinasCount + s.cutiCount + extraSum;

  document.getElementById("total-pegawai").textContent = totalPegawai;

  const resolvedAgendaNames = resolveEmployeeNamesFromIds(s.agendaEmpIds, s.agendaNames);
  const resolvedDinasNames = resolveEmployeeNamesFromIds(s.dinasEmpIds, s.dinasNames);
  const resolvedCutiNames = resolveEmployeeNamesFromIds(s.cutiEmpIds, s.cutiNames);

  const agendaSubtitleHTML =
    resolvedAgendaNames || s.agendaUnit
      ? `
        <span class="truncate">${escapeHTML(resolvedAgendaNames || "-")}</span>
        ${s.agendaUnit ? `<span class="inline-flex items-center gap-1 font-extrabold text-[#1E40AF] shrink-0"><i class="w-1.5 h-1.5 rounded-full bg-[#2563EB]"></i>${escapeHTML(s.agendaUnit)}</span>` : ""}
      `
      : admin
      ? `<span class="text-slate-400 italic">Klik untuk pilih pegawai</span>`
      : `<span class="text-slate-400">-</span>`;

  const dinasSubText = resolvedDinasNames
    ? escapeHTML(resolvedDinasNames)
    : admin
    ? `<span class="italic text-slate-400">Klik untuk pilih pegawai</span>`
    : `-`;

  const cutiSubText = resolvedCutiNames
    ? escapeHTML(resolvedCutiNames)
    : admin
    ? `<span class="italic text-slate-400">Klik untuk pilih pegawai</span>`
    : `-`;

  const extraHTML = extra.map((item) => {
    const names = resolveEmployeeNamesFromIds(item.empIds, item.sub);
    return `
      <div class="group flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] transition">
        <div class="flex items-center gap-3 min-w-0">
          <span class="w-3 h-3 rounded-full shrink-0" style="background:${item.color}"></span>
          <div class="min-w-0">
            <div class="text-xs font-extrabold text-[#152852] truncate">${escapeHTML(item.status)}</div>
            <div class="text-[11px] text-[#64748B] truncate">${escapeHTML(names || "-")}</div>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="text-lg font-extrabold text-[#152852] tabular-nums">${item.count}</span>
          <span class="text-xs font-bold text-[#64748B] tabular-nums">${formatPctID(item.count, totalPegawai)}</span>
          ${admin ? `<button onclick="deleteExtraAttendanceItem(${item.id})" title="Hapus baris" class="opacity-0 group-hover:opacity-100 p-1 rounded bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-700 text-[10px] font-bold transition">✕</button>` : ""}
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="rounded-2xl bg-[#EEF5FF] border border-[#C7DDFD] overflow-hidden transition ${admin ? "hover:border-[#93C5FD]" : ""}">
      <div ${admin ? `onclick="openAttendanceModal('hadir')" title="Klik untuk ubah data Hadir"` : ""} class="${admin ? "cursor-pointer hover:bg-[#E3EEFF]/70" : "cursor-default"} px-3.5 py-2.5 flex items-center justify-between gap-2 transition">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-8 h-8 rounded-xl bg-white/80 text-[#1E3A8A] flex items-center justify-center shrink-0 shadow-2xs">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" class="w-4 h-4">
              <path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
            </svg>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-extrabold text-[#152852] leading-tight">Hadir</div>
            <div class="text-xs text-[#475569] font-medium truncate">${diRuangan} di ruangan</div>
          </div>
        </div>
        <div class="flex items-baseline gap-1.5 shrink-0">
          <span class="text-2xl font-extrabold text-[#152852] tabular-nums">${effectiveHadir}</span>
          <span class="text-xs font-bold text-[#3B5998] tabular-nums min-w-[38px] text-right">${formatPctID(effectiveHadir, totalPegawai)}</span>
        </div>
      </div>

      <div class="border-t border-[#CFE2FF] mx-3.5"></div>

      <div ${admin ? `onclick="openAttendanceModal('agenda')" title="Klik untuk pilih pegawai Agenda"` : ""} class="${admin ? "cursor-pointer hover:bg-[#E3EEFF]/70" : "cursor-default"} px-3.5 py-2 flex items-center justify-between gap-2 transition">
        <div class="min-w-0 pl-1">
          <div class="text-xs font-extrabold text-[#152852] leading-tight">Agenda</div>
          <div class="flex items-center gap-1.5 text-[11px] text-[#475569] font-medium mt-0.5 min-w-0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-3.5 h-3.5 text-[#2563EB] shrink-0">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            ${agendaSubtitleHTML}
          </div>
        </div>
        <div class="flex items-baseline gap-1.5 shrink-0">
          <span class="text-lg font-extrabold text-[#1D4ED8] tabular-nums">${s.agendaCount}</span>
          <span class="text-xs font-bold text-[#3B5998] tabular-nums min-w-[38px] text-right">${formatPctID(s.agendaCount, totalPegawai)}</span>
        </div>
      </div>
    </div>

    <div ${admin ? `onclick="openAttendanceModal('dinas')" title="Klik untuk pilih pegawai Dinas"` : ""} class="${admin ? "cursor-pointer hover:border-[#A78BFA]" : "cursor-default"} px-3.5 py-2.5 rounded-2xl bg-[#F4F3FF] border border-[#DDD6FE] flex items-center justify-between gap-2 transition">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-8 h-8 rounded-xl bg-white/85 text-[#4338CA] flex items-center justify-center shrink-0 shadow-2xs">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-4 h-4">
            <path stroke-linecap="round" stroke-linejoin="round" d="M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
          </svg>
        </div>
        <div class="min-w-0">
          <div class="text-sm font-extrabold text-[#1E1B4B] leading-tight">Dinas</div>
          <div class="text-xs text-[#64748B] font-medium truncate">${dinasSubText}</div>
        </div>
      </div>
      <div class="flex items-baseline gap-1.5 shrink-0">
        <span class="text-2xl font-extrabold text-[#312E81] tabular-nums">${s.dinasCount}</span>
        <span class="text-xs font-bold text-[#4338CA] tabular-nums min-w-[38px] text-right">${formatPctID(s.dinasCount, totalPegawai)}</span>
      </div>
    </div>

    <div ${admin ? `onclick="openAttendanceModal('cuti')" title="Klik untuk pilih pegawai Cuti"` : ""} class="${admin ? "cursor-pointer hover:border-[#F59E0B]" : "cursor-default"} px-3.5 py-2.5 rounded-2xl bg-[#FEFCE8] border border-[#FDE68A] flex items-center justify-between gap-2 transition">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-8 h-8 rounded-xl bg-white/85 text-[#D97706] flex items-center justify-center shrink-0 shadow-2xs">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-4 h-4">
            <circle cx="12" cy="12" r="4"></circle>
            <path stroke-linecap="round" d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
          </svg>
        </div>
        <div class="min-w-0">
          <div class="text-sm font-extrabold text-[#78350F] leading-tight">Cuti</div>
          <div class="text-xs text-[#78716C] font-medium truncate">${cutiSubText}</div>
        </div>
      </div>
      <div class="flex items-baseline gap-1.5 shrink-0">
        <span class="text-2xl font-extrabold text-[#92400E] tabular-nums">${s.cutiCount}</span>
        <span class="text-xs font-bold text-[#B45309] tabular-nums min-w-[38px] text-right">${formatPctID(s.cutiCount, totalPegawai)}</span>
      </div>
    </div>

    ${extraHTML}
  `;
}

function renderStatusBadgeHTML(phase, startSec, endSec) {
  if (phase === "ongoing") {
    return `
      <span class="inline-flex items-center gap-1 text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-full">
        <i class="w-1.5 h-1.5 rounded-full bg-emerald-600 live-dot"></i>
        <span>Berlangsung</span>
        <span class="font-mono" data-live-timer="ongoing" data-start="${startSec}" data-end="${endSec}"></span>
      </span>
    `;
  }
  if (phase === "upcoming") {
    return `
      <span class="inline-flex items-center gap-1 text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">
        <span>Akan Datang</span>
        <span class="font-mono" data-live-timer="upcoming" data-start="${startSec}" data-end="${endSec}"></span>
      </span>
    `;
  }
  return `
    <span class="inline-flex items-center gap-1 text-[10px] font-bold bg-slate-200/80 text-slate-600 px-2 py-0.5 rounded-full">
      ✓ Selesai
    </span>
  `;
}

function renderLeadership(todayISO, nowSec) {
  const container = document.getElementById("leadership-agenda-list");
  if (!container) return;
  const subtitleEl = document.getElementById("leadership-subtitle");
  const admin = isAdminMode();
  const allToday = MandorDB.data.leadershipAgenda.filter(item => item.date === todayISO);
  const sorted = sortItemsByRealtimePriority(allToday, todayISO, nowSec);
  const prof = MandorDB.data.pimpinanProfile;
  const linkedLeader = prof.employeeId ? MandorDB.getEmployeeById(prof.employeeId) : null;

  const ongoingCount = sorted.filter(i => getItemTimePhase(i.date, i.startSeconds, i.endSeconds, todayISO, nowSec) === "ongoing").length;
  const upcomingCount = sorted.filter(i => getItemTimePhase(i.date, i.startSeconds, i.endSeconds, todayISO, nowSec) === "upcoming").length;

  if (subtitleEl) {
    subtitleEl.textContent = sorted.length === 0
      ? "Status & agenda hari ini"
      : `${ongoingCount} berlangsung • ${upcomingCount} akan datang`;
  }

  const displayName = linkedLeader ? linkedLeader.nama : prof.name;
  const displayRole = linkedLeader
    ? (linkedLeader.unit ? `${linkedLeader.jabatan} • ${linkedLeader.unit}` : linkedLeader.jabatan)
    : prof.role;
  const displayPhoto = linkedLeader ? linkedLeader.foto : prof.photo;

  const avatarBox = document.getElementById("pimpinan-avatar-box");
  if (avatarBox) {
    if (displayPhoto) {
      const resolvedChiefSrc = getEmployeeAvatarSrc({ nama: displayName, kategori: "pimpinan", foto: displayPhoto });
      avatarBox.innerHTML = `<img src="${resolvedChiefSrc}" ${sbPhotoAttr(displayPhoto)} alt="${escapeHTML(displayName)}" class="w-9 h-9 rounded-full object-cover border-2 border-[#F7C600]" />`;
    } else {
      avatarBox.innerHTML = `<div class="w-9 h-9 rounded-full bg-[#152852] text-[#F7C600] font-extrabold text-xs flex items-center justify-center">${escapeHTML(getInitials(displayName))}</div>`;
    }
  }
  document.getElementById("pimpinan-name").textContent = displayName;
  document.getElementById("pimpinan-role").textContent =
    !admin && String(displayRole).startsWith("Klik ikon") ? "Belum diatur" : displayRole;

  const statusBadge = document.getElementById("pimpinan-status-badge");
  const effectiveStatus = ongoingCount > 0 && prof.status === "Hadir" ? "Sedang Rapat" : prof.status;
  statusBadge.textContent = effectiveStatus;
  statusBadge.className = "text-[11px] font-bold px-2 py-0.5 rounded-full " + (
    effectiveStatus === "Sedang Rapat"
      ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
      : prof.status === "Hadir"
      ? "bg-emerald-100 text-emerald-800"
      : prof.status === "Belum Diatur"
      ? "bg-slate-200 text-slate-600"
      : "bg-amber-100 text-amber-800"
  );

  if (sorted.length === 0) {
    container.innerHTML = `
      <div class="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center my-auto">
        <p class="text-xs font-semibold text-slate-400">Belum ada agenda pimpinan hari ini.</p>
        ${admin ? `<button onclick="openLeadershipModal()" class="mt-1.5 text-xs font-extrabold text-[#152852] hover:underline">+ Tambah Agenda Pimpinan</button>` : ""}
      </div>
    `;
    return;
  }

  container.innerHTML = sorted.map(item => {
    const phase = getItemTimePhase(item.date, item.startSeconds, item.endSeconds, todayISO, nowSec);
    const cardTone =
      phase === "ongoing"
        ? "bg-emerald-50/60 ring-1 ring-emerald-300"
        : phase === "completed"
        ? "opacity-60 bg-slate-50"
        : "hover:bg-[#F8FAFC]";

    const leaderObj = item.leaderEmpId ? MandorDB.getEmployeeById(item.leaderEmpId) : null;
    const leaderLabel = leaderObj ? leaderObj.nama : item.leaderName;

    const pesertaObjs = (item.pesertaEmpIds || [])
      .map(id => MandorDB.getEmployeeById(id))
      .filter(Boolean);
    const pesertaDisplayNames = pesertaObjs.length > 0
      ? pesertaObjs.map(p => p.nama)
      : (item.pesertaNames || []);

    const pesertaHTML = pesertaDisplayNames.length > 0
      ? `
        <div class="mt-1.5 pt-1 border-t border-slate-200/70 flex items-center gap-1.5 min-w-0">
          <div class="flex -space-x-1.5 shrink-0">
            ${pesertaObjs.slice(0, 4).map(p => `
              <img src="${getEmployeeAvatarSrc(p)}" ${sbPhotoAttr(p.foto)} alt="${escapeHTML(p.nama)}" title="${escapeHTML(p.nama)}" class="w-4 h-4 rounded-full object-cover ring-1 ring-white" />
            `).join("")}
          </div>
          <span class="text-[10px] font-semibold text-[#1E3A8A] truncate" title="Peserta: ${escapeHTML(pesertaDisplayNames.join(", "))}">
            Peserta: ${escapeHTML(pesertaDisplayNames.join(", "))}
          </span>
        </div>
      `
      : "";

    const reportBadgesHTML = renderAgendaReportBadgesHTML(item.reportIds, "lead", item.id, admin);

    return `
      <div class="group relative pl-3 ${admin ? "pr-14" : "pr-3"} py-2 rounded-xl transition ${cardTone}" style="border-left: 4px solid ${item.dotColor}">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-xs font-mono font-extrabold text-[#152852]">${item.startTime} - ${item.endTime}</span>
          ${renderStatusBadgeHTML(phase, item.startSeconds, item.endSeconds)}
        </div>
        <div class="text-xs font-bold text-slate-800 mt-1 leading-snug ${phase === "completed" ? "line-through" : ""}">${escapeHTML(item.title)}</div>
        <div class="text-[11px] text-[#64748B] mt-0.5 flex flex-wrap items-center gap-1">
          <span>${escapeHTML(item.location)}</span>
          ${leaderLabel ? `<span class="text-[#152852] font-bold">• ${escapeHTML(leaderLabel)}</span>` : ""}
        </div>
        ${pesertaHTML}
        ${reportBadgesHTML}
        ${phase === "ongoing" ? `
          <div class="mt-1.5 h-1 w-full bg-emerald-200/70 rounded-full overflow-hidden">
            <div class="h-full bg-emerald-600 transition-all duration-700" data-live-progress="1" data-start="${item.startSeconds}" data-end="${item.endSeconds}" style="width:0%"></div>
          </div>
        ` : ""}
        ${admin ? `
          <div class="opacity-0 group-hover:opacity-100 absolute right-1.5 top-2 flex items-center gap-1 transition">
            <button onclick="openReportModalForAgenda('lead', ${item.id})" title="Catat Resume Rapat" class="p-1 rounded bg-amber-100 hover:bg-[#FACC15] text-[#152852] text-[11px] font-extrabold">📝</button>
            <button onclick="openLeadershipModal(${item.id})" title="Edit" class="p-1 rounded bg-slate-200 hover:bg-[#F7C600] text-[#152852] text-[11px] font-bold">✎</button>
            <button onclick="deleteLeadershipItem(${item.id})" title="Hapus" class="p-1 rounded bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-700 text-[11px] font-bold">✕</button>
          </div>
        ` : ""}
      </div>
    `;
  }).join("");
}

function getActivityPicInfo(act) {
  const picObjs = (act.picEmpIds || [])
    .map((id) => MandorDB.getEmployeeById(id))
    .filter(Boolean);
  const empNames = picObjs.map((e) => e.nama);
  const extraText = String(act.pic || "").trim();
  const parts = [...empNames];
  if (extraText && !empNames.some((n) => n.toLowerCase() === extraText.toLowerCase())) {
    parts.push(extraText);
  }
  return {
    picObjs,
    picLabel: parts.join(", ")
  };
}

function renderTodayFeed(todayISO, nowSec) {
  const feed = document.getElementById("today-feed");
  if (!feed) return;
  const subtitleEl = document.getElementById("today-feed-subtitle");
  const admin = isAdminMode();
  const todayItems = sortItemsByRealtimePriority(
    MandorDB.data.activities.filter(a => a.date === todayISO),
    todayISO,
    nowSec
  );

  const ongoingCount = todayItems.filter(a => getItemTimePhase(a.date, a.startSeconds, a.endSeconds, todayISO, nowSec) === "ongoing").length;
  const upcomingCount = todayItems.filter(a => getItemTimePhase(a.date, a.startSeconds, a.endSeconds, todayISO, nowSec) === "upcoming").length;
  const completedCount = todayItems.length - ongoingCount - upcomingCount;

  document.getElementById("agenda-count").textContent = todayItems.length;
  if (subtitleEl) {
    subtitleEl.textContent = todayItems.length === 0
      ? "Urutan otomatis sesuai waktu"
      : `${ongoingCount} aktif • ${upcomingCount} berikutnya • ${completedCount} selesai`;
  }

  if (todayItems.length === 0) {
    const otherDatesCount = MandorDB.data.activities.length;
    feed.innerHTML = `
      <div class="border-2 border-dashed border-slate-200 rounded-xl p-5 text-center my-auto space-y-1.5">
        <p class="text-xs font-semibold text-slate-400">Belum ada agenda untuk hari ini (${escapeHTML(todayISO)}).</p>
        ${otherDatesCount > 0 ? `<p class="text-[11px] font-bold text-[#1E3A8A]">📊 Tersinkron ${otherDatesCount} kegiatan pada tanggal lain (cek menu Bulan / Minggu).</p>` : ""}
        ${admin ? `<button onclick="openActivityModal(null, '${todayISO}', 'Agenda Hari Ini')" class="mt-1 inline-block text-xs font-extrabold text-[#152852] hover:underline">+ Tambah Agenda Hari Ini</button>` : ""}
      </div>
    `;
    return;
  }

  feed.innerHTML = todayItems.map(act => {
    const phase = getItemTimePhase(act.date, act.startSeconds, act.endSeconds, todayISO, nowSec);
    const cardTone =
      phase === "ongoing"
        ? "border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/20 shadow-sm"
        : phase === "completed"
        ? "border-slate-200 bg-slate-50/80 opacity-65"
        : "border-[#E2E8F0] bg-[#F8FAFC]";

    const { picObjs, picLabel } = getActivityPicInfo(act);

    return `
      <div class="group p-3 rounded-xl border transition ${cardTone}">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[11px] font-mono font-extrabold text-[#152852] bg-[#F7C600]/45 px-2 py-0.5 rounded-md">
              Mulai ${act.startTime}
            </span>
            ${renderStatusBadgeHTML(phase, act.startSeconds, act.endSeconds)}
          </div>
          ${admin ? `
            <div class="flex items-center gap-1">
              <button onclick="openReportModalForAgenda('act', ${act.id})" title="Catat Resume Rapat" class="px-2 py-0.5 rounded bg-amber-100 hover:bg-[#FACC15] text-[#152852] text-[11px] font-extrabold transition">
                📝 + Resume
              </button>
              <button onclick="openActivityModal(${act.id}, null, 'Agenda Hari Ini')" title="Edit Agenda" class="px-2 py-0.5 rounded bg-slate-200/80 hover:bg-[#F7C600] text-[#152852] text-[11px] font-bold transition">
                Edit
              </button>
              <button onclick="deleteActivityItem(${act.id})" title="Hapus Agenda" class="px-2 py-0.5 rounded bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-700 text-[11px] font-bold transition">
                ✕
              </button>
            </div>
          ` : ""}
        </div>
        <div class="text-xs font-bold text-slate-900 mt-1.5 leading-snug ${phase === "completed" ? "line-through text-slate-500" : ""}">${escapeHTML(act.title)}</div>
        ${act.nomorNd ? `
          <div class="mt-1">
            <span class="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#152852] bg-[#EEF2FF] border border-[#C7D2FE] px-2 py-0.5 rounded-md max-w-full truncate" title="Nomor ND: ${escapeHTML(act.nomorNd)}">
              📄 ${escapeHTML(act.nomorNd)}
            </span>
          </div>
        ` : ""}
        <div class="flex items-center justify-between gap-2 mt-1 text-[11px] text-[#64748B]">
          <span class="truncate" title="${escapeHTML(act.lokasi || "-")}">📍 ${escapeHTML(act.lokasi || "-")}</span>
          <span class="font-mono font-semibold shrink-0">Selesai ${act.endTime}</span>
        </div>
        ${picLabel ? `
          <div class="mt-1 flex items-center gap-1.5 text-[11px] text-[#152852] min-w-0">
            ${picObjs.length > 0 ? `
              <div class="flex -space-x-1.5 shrink-0">
                ${picObjs.slice(0, 3).map(p => `
                  <img src="${getEmployeeAvatarSrc(p)}" ${sbPhotoAttr(p.foto)} alt="${escapeHTML(p.nama)}" title="${escapeHTML(p.nama)}" class="w-4 h-4 rounded-full object-cover ring-1 ring-white" />
                `).join("")}
              </div>
            ` : `<span class="shrink-0">👤</span>`}
            <span class="font-semibold truncate" title="PIC: ${escapeHTML(picLabel)}">PIC: ${escapeHTML(picLabel)}</span>
          </div>
        ` : ""}
        ${act.unitInCharge ? `
          <div class="mt-1 text-[10px] font-bold text-[#1E3A8A] truncate" title="Unit In Charge: ${escapeHTML(act.unitInCharge)}">
            🏢 UIC: ${escapeHTML(act.unitInCharge)}
          </div>
        ` : ""}
        ${renderAgendaReportBadgesHTML(act.reportIds, "act", act.id, admin)}
        ${phase === "ongoing" ? `
          <div class="mt-2 h-1.5 w-full bg-emerald-200/70 rounded-full overflow-hidden">
            <div class="h-full bg-emerald-600 transition-all duration-700" data-live-progress="1" data-start="${act.startSeconds}" data-end="${act.endSeconds}" style="width:0%"></div>
          </div>
        ` : ""}
        ${act.details ? `<div class="text-[11px] text-slate-500 mt-1.5 pt-1.5 border-t border-slate-200/70">${escapeHTML(act.details)}</div>` : ""}
      </div>
    `;
  }).join("");
}

function renderHariIni(now, todayISO, nowSec) {
  const container = document.getElementById("schedule-container");
  if (!container) return;
  const subtitle = document.getElementById("center-subtitle");
  const admin = isAdminMode();
  const todayActivities = MandorDB.data.activities
    .filter(a => a.date === todayISO)
    .sort((a, b) => a.startSeconds - b.startSeconds);

  const ongoingCount = todayActivities.filter(a => getItemTimePhase(a.date, a.startSeconds, a.endSeconds, todayISO, nowSec) === "ongoing").length;
  subtitle.textContent = `Jadwal Harian • ${formatDateIDWithDay(now)} (${todayActivities.length} kegiatan${ongoingCount > 0 ? `, ${ongoingCount} berlangsung` : ""})`;

  const currentHour = now.getHours();
  const earliestActHour = todayActivities.length > 0
    ? Math.floor(Math.min(...todayActivities.map(a => a.startSeconds / 3600)))
    : 7;
  timelineStartHour = Math.max(0, Math.min(7, currentHour, earliestActHour));
  timelineTotalHours = Math.max(1, 24 - timelineStartHour);
  const hours = Array.from({ length: timelineTotalHours }, (_, i) => i + timelineStartHour);

  const themeClasses = {
    navy: "bg-[#4F23C8] text-white border-l-4 border-[#FACC15]",
    gold: "bg-[#FACC15] text-[#152852] border-l-4 border-[#152852]",
    royal: "bg-[#1D63DC] text-white border-l-4 border-[#93C5FD]"
  };

  const weekdayName = now.toLocaleDateString("id-ID", { weekday: "long" });

  const rowsHtml = hours.map(h => {
    const label = `${String(h).padStart(2, "0")}.00`;
    const isNow = h === currentHour;
    return `
      <div class="timeline-grid flex-1 min-h-0 border-b border-slate-100/90 relative items-center">
        <div class="text-[11px] font-mono font-bold ${isNow ? "text-[#152852] bg-[#FACC15]/55 rounded px-1" : "text-[#64748B]"} pr-2 text-right leading-none">
          ${label}
        </div>
        <div class="border-l border-slate-200 h-full relative"></div>
      </div>
    `;
  }).join("");

  const eventsHtml = todayActivities.map((act, index) => {
    const phase = getItemTimePhase(act.date, act.startSeconds, act.endSeconds, todayISO, nowSec);
    const topPct = Math.max(0, (((act.startSeconds / 3600) - timelineStartHour) / timelineTotalHours) * 100);
    const rawHeightPct = (act.durationHours / timelineTotalHours) * 100;
    const heightPct = Math.min(100 - topPct, Math.max(4.8, rawHeightPct));
    const colIndex = index % 3;
    const leftPct = colIndex * 33 + 1;

    const phaseRing =
      phase === "ongoing"
        ? "ring-2 ring-emerald-400 shadow-md"
        : phase === "completed"
        ? "opacity-55 saturate-75"
        : "";

    const phasePill =
      phase === "ongoing"
        ? `<span class="inline-flex items-center gap-1 bg-emerald-500 text-white text-[9px] font-extrabold px-1.5 py-0.5 rounded-full shrink-0"><i class="w-1.5 h-1.5 rounded-full bg-white live-dot"></i>LIVE</span>`
        : phase === "completed"
        ? `<span class="bg-black/25 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0">Selesai</span>`
        : "";

    const { picLabel } = getActivityPicInfo(act);
    const metaParts = [act.lokasi, picLabel, act.unitInCharge].filter(Boolean);
    const metaLine = metaParts.join(" • ");
    const tooltipDetails = [
      `${act.title} (${act.timeLabel})`,
      act.nomorNd ? `ND: ${act.nomorNd}` : "",
      act.lokasi ? `Lokasi: ${act.lokasi}` : "",
      picLabel ? `PIC: ${picLabel}` : "",
      act.unitInCharge ? `UIC: ${act.unitInCharge}` : ""
    ].filter(Boolean).join(" | ");

    const tag = admin ? "button" : "div";
    const clickAttr = admin
      ? `onclick="openActivityModal(${act.id}, null, 'Update Kegiatan')" title="Klik untuk Edit / Hapus — ${escapeHTML(tooltipDetails)}"`
      : `title="${escapeHTML(tooltipDetails)}"`;

    return `
      <${tag} ${clickAttr}
        style="top:${topPct.toFixed(3)}%; height:${heightPct.toFixed(3)}%; left:${leftPct}%; width:31.5%;"
        class="absolute rounded-xl px-2.5 py-1.5 text-left shadow-sm ${admin ? "cursor-pointer hover:brightness-105" : "cursor-default"} transition overflow-hidden flex flex-col justify-between z-10 ${themeClasses[act.theme] || themeClasses.navy} ${phaseRing}">
        <div class="min-w-0">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-mono font-extrabold opacity-95 truncate">${act.startTime} - ${act.endTime}</span>
            ${phasePill}
          </div>
          <div class="text-xs font-extrabold leading-tight mt-0.5 line-clamp-2">${escapeHTML(act.title)}</div>
        </div>
        <div class="text-[10px] opacity-90 truncate">${escapeHTML(metaLine || act.nomorNd || "")}</div>
      </${tag}>
    `;
  }).join("");

  const nowTopPct = Math.min(100, Math.max(0, (((nowSec / 3600) - timelineStartHour) / timelineTotalHours) * 100));

  container.innerHTML = `
    <div class="h-full w-full flex flex-col min-h-0">
      <div class="shrink-0 timeline-grid border-b border-slate-200 pb-1.5 mb-0.5 items-center">
        <div class="text-[11px] font-bold text-[#64748B] pr-2 text-right">Jadwal</div>
        <div class="text-xs font-extrabold text-[#152852] text-center">${escapeHTML(weekdayName)}</div>
      </div>
      <div class="relative flex-1 min-h-0 w-full flex flex-col">
        ${rowsHtml}
        <div class="absolute inset-y-0 left-[54px] right-0 pointer-events-auto">
          <div id="live-timeline-line" style="top:${nowTopPct.toFixed(4)}%;" class="absolute inset-x-0 border-t-2 border-red-500 z-20 pointer-events-none flex items-center">
            <span class="text-red-500 text-[10px] leading-none -ml-2.5 select-none">▶</span>
            <span id="live-timeline-badge" class="ml-1.5 bg-red-600 text-white text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded shadow">
              ${secondsToHMS(nowSec)}
            </span>
          </div>
          ${eventsHtml}
        </div>
      </div>
    </div>
  `;
}

function renderMinggu(now, todayISO, nowSec) {
  const container = document.getElementById("schedule-container");
  if (!container) return;
  const subtitle = document.getElementById("center-subtitle");
  const admin = isAdminMode();

  const dayOfWeek = now.getDay();
  const mondayOffset = (dayOfWeek + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);

  const allSevenDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const iso = getLocalISODate(d);
    const label = d.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
    return { dateObj: d, iso, label };
  });

  const hasWeekendItems = MandorDB.data.activities.some(
    a => a.date === allSevenDays[5].iso || a.date === allSevenDays[6].iso
  );
  const showFullWeek = dayOfWeek === 0 || dayOfWeek === 6 || hasWeekendItems;
  const visibleDays = showFullWeek ? allSevenDays : allSevenDays.slice(0, 5);

  const firstLabel = visibleDays[0].dateObj.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  const lastLabel = visibleDays[visibleDays.length - 1].dateObj.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
  subtitle.textContent = `Jadwal Mingguan • ${firstLabel} – ${lastLabel}`;

  const gridColsClass = visibleDays.length === 7 ? "md:grid-cols-7" : "md:grid-cols-5";

  container.innerHTML = `
    <div class="grid grid-cols-1 ${gridColsClass} gap-2.5 h-full min-h-0">
      ${visibleDays.map(d => {
        const isToday = d.iso === todayISO;
        const dayActs = sortItemsByRealtimePriority(
          MandorDB.data.activities.filter(a => a.date === d.iso),
          todayISO,
          nowSec
        );

        return `
          <div class="h-full min-h-0 rounded-xl border ${isToday ? "border-[#152852] bg-[#152852]/5 ring-1 ring-[#152852]/20" : "border-[#E2E8F0] bg-[#F8FAFC]"} p-2.5 flex flex-col gap-2 overflow-hidden">
            <div class="shrink-0 text-xs font-extrabold ${isToday ? "text-[#152852]" : "text-[#64748B]"} pb-1.5 border-b border-slate-200 flex justify-between items-center gap-1">
              <span class="truncate">${d.label}</span>
              ${admin ? `<button onclick="openActivityModal(null, '${d.iso}', 'Update Kegiatan')" title="Tambah pada ${d.label}" class="text-[11px] bg-white border border-slate-300 hover:border-[#152852] px-1.5 rounded text-[#152852] shrink-0">+</button>` : ""}
            </div>
            <div class="flex-1 min-h-0 overflow-hidden space-y-1.5">
              ${dayActs.length > 0
                ? dayActs.map(a => {
                    const phase = getItemTimePhase(a.date, a.startSeconds, a.endSeconds, todayISO, nowSec);
                    return `
                      <div ${admin ? `onclick="openActivityModal(${a.id}, null, 'Update Kegiatan')"` : ""} class="${admin ? "cursor-pointer" : "cursor-default"} p-2 rounded-lg ${phase === "ongoing" ? "bg-emerald-700 ring-2 ring-[#F7C600]" : phase === "completed" ? "bg-slate-500/75 opacity-75" : "bg-[#152852]"} text-white text-[11px] font-semibold transition">
                        <div class="flex items-center justify-between gap-1">
                          <span class="text-[#F7C600] font-mono text-[10px]">${a.startTime}</span>
                          ${phase === "ongoing" ? `<span class="text-[9px] bg-[#F7C600] text-[#152852] font-extrabold px-1 rounded">LIVE</span>` : ""}
                        </div>
                        <div class="line-clamp-2 mt-0.5 ${phase === "completed" ? "line-through" : ""}">${escapeHTML(a.title)}</div>
                      </div>
                    `;
                  }).join("")
                : `<div class="text-[11px] text-slate-400 italic py-6 text-center">Kosong</div>`
              }
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderBulan(now, todayISO) {
  const container = document.getElementById("schedule-container");
  if (!container) return;
  const subtitle = document.getElementById("center-subtitle");
  const admin = isAdminMode();

  const year = now.getFullYear();
  const month = now.getMonth();
  const monthName = now.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  subtitle.textContent = admin
    ? `Kalender Bulanan • ${monthName} (Klik tanggal untuk tambah kegiatan)`
    : `Kalender Bulanan • ${monthName}`;

  const firstWeekday = new Date(year, month, 1).getDay();
  const emptyOffset = (firstWeekday + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: daysInMonth }, (_, i) => i + 1);

  container.innerHTML = `
    <div class="h-full min-h-0 flex flex-col">
      <div class="shrink-0 grid grid-cols-7 gap-1.5 mb-1">
        ${["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map(d => `
          <div class="text-center text-xs font-extrabold text-[#152852] py-0.5">${d}</div>
        `).join("")}
      </div>
      <div class="flex-1 min-h-0 grid grid-cols-7 auto-rows-fr gap-1.5">
        ${Array.from({ length: emptyOffset }, () => `<div></div>`).join("")}
        ${cells.map(dayNum => {
          const cellISO = `${year}-${String(month + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
          const isToday = cellISO === todayISO;
          const isPast = cellISO < todayISO;
          const count = MandorDB.data.activities.filter(a => a.date === cellISO).length;
          return `
            <div ${admin ? `onclick="openActivityModal(null, '${cellISO}', 'Update Kegiatan')"` : ""} class="${admin ? "cursor-pointer hover:border-[#152852]" : "cursor-default"} min-h-0 rounded-xl border p-2 flex flex-col justify-between transition ${isToday ? "bg-[#152852] text-white border-[#F7C600] ring-2 ring-[#F7C600]" : isPast ? "bg-slate-100/70 border-[#E2E8F0] opacity-80" : "bg-[#F8FAFC] border-[#E2E8F0]"}">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold ${isToday ? "text-[#F7C600]" : "text-slate-700"}">${dayNum}</span>
                ${isToday ? `<span class="text-[8px] font-extrabold bg-[#F7C600] text-[#152852] px-1 rounded">HARI INI</span>` : ""}
              </div>
              ${count > 0
                ? `<div class="text-[10px] bg-[#F7C600] text-[#152852] font-bold px-1.5 py-0.5 rounded truncate">${count} Kegiatan</div>`
                : admin
                ? `<div class="text-[10px] ${isToday ? "text-white/55" : "text-slate-300"}">+ Tambah</div>`
                : `<div></div>`
              }
            </div>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function renderActiveView(now = new Date(), todayISO = getLocalISODate(now), nowSec = 0) {
  if (currentView === "hari") renderHariIni(now, todayISO, nowSec);
  if (currentView === "minggu") renderMinggu(now, todayISO, nowSec);
  if (currentView === "bulan") renderBulan(now, todayISO);
}

function updateLiveDOMIndicators(now, todayISO, nowSec) {
  const line = document.getElementById("live-timeline-line");
  const badge = document.getElementById("live-timeline-badge");
  if (line && badge && currentView === "hari") {
    const topPct = Math.min(100, Math.max(0, (((nowSec / 3600) - timelineStartHour) / timelineTotalHours) * 100));
    line.style.top = `${topPct.toFixed(4)}%`;
    badge.textContent = secondsToHMS(nowSec);
  }

  document.querySelectorAll("[data-live-timer]").forEach((el) => {
    const mode = el.dataset.liveTimer;
    const startSec = Number(el.dataset.start) || 0;
    const endSec = Number(el.dataset.end) || 0;
    if (mode === "ongoing") {
      const rem = Math.max(0, endSec - nowSec);
      el.textContent = `• -${formatCountdownShort(rem)}`;
    } else if (mode === "upcoming") {
      const wait = Math.max(0, startSec - nowSec);
      el.textContent = wait <= 7200 ? `• dlm ${formatCountdownShort(wait)}` : "";
    }
  });

  document.querySelectorAll("[data-live-progress]").forEach((bar) => {
    const startSec = Number(bar.dataset.start) || 0;
    const endSec = Number(bar.dataset.end) || startSec + 1;
    const pct = Math.min(100, Math.max(0, ((nowSec - startSec) / Math.max(1, endSec - startSec)) * 100));
    bar.style.width = `${pct.toFixed(1)}%`;
  });
}

// =========================================================
// CRUD HANDLERS: DAFTAR HADIR PEGAWAI (DYNAMIC DROPDOWNS)
// =========================================================

function refreshAttendanceDropdownsAndChips() {
  const agendaSel = document.getElementById("att-agenda-emp-select");
  const dinasSel = document.getElementById("att-dinas-emp-select");
  const cutiSel = document.getElementById("att-cuti-emp-select");
  const extraSel = document.getElementById("att-extra-emp-select");

  if (agendaSel) agendaSel.innerHTML = buildEmployeeSelectOptions("+ Pilih Pegawai Agenda...", selectedAttAgendaIds);
  if (dinasSel) dinasSel.innerHTML = buildEmployeeSelectOptions("+ Pilih Pegawai Dinas...", selectedAttDinasIds);
  if (cutiSel) cutiSel.innerHTML = buildEmployeeSelectOptions("+ Pilih Pegawai Cuti...", selectedAttCutiIds);
  if (extraSel) extraSel.innerHTML = buildEmployeeSelectOptions("+ Pilih Pegawai...", selectedAttExtraIds);

  renderSelectedEmployeeChips("att-agenda-chips", selectedAttAgendaIds, "removeAttAgendaEmp");
  renderSelectedEmployeeChips("att-dinas-chips", selectedAttDinasIds, "removeAttDinasEmp");
  renderSelectedEmployeeChips("att-cuti-chips", selectedAttCutiIds, "removeAttCutiEmp");
  renderSelectedEmployeeChips("att-extra-chips", selectedAttExtraIds, "removeAttExtraEmp");

  const rosterBtn = document.getElementById("btn-sync-hadir-roster");
  if (rosterBtn) {
    rosterBtn.textContent = `Hitung dari Daftar Pegawai (${MandorDB.data.employees.length} org)`;
  }
}

function removeAttAgendaEmp(empId) {
  selectedAttAgendaIds = selectedAttAgendaIds.filter(id => id !== String(empId));
  document.getElementById("att-agenda-count").value = selectedAttAgendaIds.length;
  refreshAttendanceDropdownsAndChips();
  updateAttendanceFormPreview();
}

function removeAttDinasEmp(empId) {
  selectedAttDinasIds = selectedAttDinasIds.filter(id => id !== String(empId));
  document.getElementById("att-dinas-count").value = selectedAttDinasIds.length;
  refreshAttendanceDropdownsAndChips();
  updateAttendanceFormPreview();
}

function removeAttCutiEmp(empId) {
  selectedAttCutiIds = selectedAttCutiIds.filter(id => id !== String(empId));
  document.getElementById("att-cuti-count").value = selectedAttCutiIds.length;
  refreshAttendanceDropdownsAndChips();
  updateAttendanceFormPreview();
}

function removeAttExtraEmp(empId) {
  selectedAttExtraIds = selectedAttExtraIds.filter(id => id !== String(empId));
  document.getElementById("att-extra-count").value = Math.max(1, selectedAttExtraIds.length);
  refreshAttendanceDropdownsAndChips();
}

function updateAttendanceFormPreview() {
  if (!document.getElementById("att-hadir-count")) return;
  const rawHadir = Math.max(0, parseInt(document.getElementById("att-hadir-count").value, 10) || 0);
  const agenda = Math.max(0, parseInt(document.getElementById("att-agenda-count").value, 10) || 0);
  const dinas = Math.max(0, parseInt(document.getElementById("att-dinas-count").value, 10) || 0);
  const cuti = Math.max(0, parseInt(document.getElementById("att-cuti-count").value, 10) || 0);
  const extraSum = MandorDB.data.extraAttendance.reduce((acc, x) => acc + (Number(x.count) || 0), 0);

  const effectiveHadir = Math.max(rawHadir, agenda);
  const diRuangan = Math.max(0, effectiveHadir - agenda);
  const total = effectiveHadir + dinas + cuti + extraSum;

  document.getElementById("att-preview-total").textContent = total;
  document.getElementById("att-preview-ruangan").textContent = `${diRuangan} di ruangan`;
  document.getElementById("att-hadir-pct-preview").textContent = formatPctID(effectiveHadir, total);
  document.getElementById("att-agenda-pct-preview").textContent = formatPctID(agenda, total);
  document.getElementById("att-dinas-pct-preview").textContent = formatPctID(dinas, total);
  document.getElementById("att-cuti-pct-preview").textContent = formatPctID(cuti, total);
}

function renderExtraAttendanceInModal() {
  const box = document.getElementById("att-extra-modal-list");
  if (!box) return;
  const extra = MandorDB.data.extraAttendance;
  if (extra.length === 0) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = extra.map((item) => {
    const names = resolveEmployeeNamesFromIds(item.empIds, item.sub);
    return `
      <div class="flex items-center justify-between bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-xs">
        <span><strong>${escapeHTML(item.status)}</strong> (${item.count}) — ${escapeHTML(names || "-")}</span>
        <button type="button" onclick="deleteExtraAttendanceItem(${item.id})" class="text-rose-600 hover:text-rose-800 font-bold px-1">✕</button>
      </div>
    `;
  }).join("");
}

function openAttendanceModal(focusCategory = null) {
  if (!isAdminMode()) return;
  const s = MandorDB.data.attendanceSummary;

  selectedAttAgendaIds = (s.agendaEmpIds || []).filter(id => Boolean(MandorDB.getEmployeeById(id)));
  selectedAttDinasIds = (s.dinasEmpIds || []).filter(id => Boolean(MandorDB.getEmployeeById(id)));
  selectedAttCutiIds = (s.cutiEmpIds || []).filter(id => Boolean(MandorDB.getEmployeeById(id)));
  selectedAttExtraIds = [];

  document.getElementById("att-hadir-count").value = s.hadirCount;
  document.getElementById("att-agenda-count").value = s.agendaCount;
  document.getElementById("att-agenda-unit").value = s.agendaUnit;
  document.getElementById("att-dinas-count").value = s.dinasCount;
  document.getElementById("att-cuti-count").value = s.cutiCount;

  refreshAttendanceDropdownsAndChips();
  renderExtraAttendanceInModal();
  updateAttendanceFormPreview();
  showModal("modal-attendance");

  const focusMap = {
    hadir: "att-hadir-count",
    agenda: "att-agenda-emp-select",
    dinas: "att-dinas-emp-select",
    cuti: "att-cuti-emp-select"
  };
  if (focusCategory && focusMap[focusCategory]) {
    setTimeout(() => document.getElementById(focusMap[focusCategory])?.focus(), 60);
  }
}

function deleteExtraAttendanceItem(id) {
  if (!isAdminMode()) return;
  MandorDB.deleteExtraAttendance(id);
  renderExtraAttendanceInModal();
  updateAttendanceFormPreview();
  renderAll();
}

// =========================================================
// CRUD HANDLERS: AGENDA PIMPINAN (+ PESERTA DROPDOWN)
// =========================================================

function refreshLeadershipDropdowns() {
  const leaderSelect = document.getElementById("lead-leader-select");
  const pesertaSelect = document.getElementById("lead-peserta-select");
  const currentLeaderVal = leaderSelect ? leaderSelect.value : "";

  if (leaderSelect) {
    leaderSelect.innerHTML = buildEmployeeSelectOptions("-- Pilih Pimpinan dari Daftar Pegawai --", [], currentLeaderVal);
  }
  if (pesertaSelect) {
    pesertaSelect.innerHTML = buildEmployeeSelectOptions("+ Pilih Peserta dari Daftar Pegawai...", selectedLeadPesertaIds);
  }
  renderSelectedEmployeeChips("lead-peserta-chips", selectedLeadPesertaIds, "removeLeadPesertaEmp");
}

function removeLeadPesertaEmp(empId) {
  selectedLeadPesertaIds = selectedLeadPesertaIds.filter(id => id !== String(empId));
  refreshLeadershipDropdowns();
}

function openLeadershipModal(id = null) {
  if (!isAdminMode()) return;
  const form = document.getElementById("form-leadership");
  form.reset();
  const { todayISO, nowSec } = getNowParts();

  if (id) {
    const item = MandorDB.data.leadershipAgenda.find(x => x.id === Number(id));
    if (!item) return;
    document.getElementById("modal-lead-heading").textContent = "Edit Agenda Pimpinan";
    document.getElementById("lead-id").value = item.id;
    document.getElementById("lead-date").value = item.date || todayISO;
    document.getElementById("lead-start-time").value = item.startTime || "09:00:00";
    document.getElementById("lead-end-time").value = item.endTime || "11:00:00";
    document.getElementById("lead-title").value = item.title;
    document.getElementById("lead-location").value = item.location;
    document.getElementById("lead-color").value = item.dotColor;

    selectedLeadPesertaIds = (item.pesertaEmpIds || []).filter(eid => Boolean(MandorDB.getEmployeeById(eid)));
    refreshLeadershipDropdowns();
    document.getElementById("lead-leader-select").value = item.leaderEmpId || "";
  } else {
    document.getElementById("modal-lead-heading").textContent = "Tambah Agenda Pimpinan";
    document.getElementById("lead-id").value = "";
    document.getElementById("lead-date").value = todayISO;
    document.getElementById("lead-start-time").value = secondsToHMS(nowSec);
    document.getElementById("lead-end-time").value = secondsToHMS(Math.min(86399, nowSec + 3600));

    selectedLeadPesertaIds = [];
    refreshLeadershipDropdowns();
    const defaultLeaderId = MandorDB.data.pimpinanProfile.employeeId || "";
    if (defaultLeaderId && MandorDB.getEmployeeById(defaultLeaderId)) {
      document.getElementById("lead-leader-select").value = defaultLeaderId;
    }
  }
  showModal("modal-leadership");
}

function deleteLeadershipItem(id) {
  if (!isAdminMode()) return;
  MandorDB.deleteLeadership(id);
  renderAll();
}

function openPimpinanProfileModal() {
  if (!isAdminMode()) return;
  const prof = MandorDB.data.pimpinanProfile;
  const empSelect = document.getElementById("prof-emp-select");
  if (empSelect) {
    empSelect.innerHTML = buildEmployeeSelectOptions("-- Pilih Pegawai dari Daftar Pegawai --", [], prof.employeeId || "");
  }
  document.getElementById("prof-name").value = prof.name === "Belum Diatur" ? "" : prof.name;
  document.getElementById("prof-role").value =
    prof.role.startsWith("Klik ikon") || prof.role === "Belum ada jabatan" ? "" : prof.role;
  document.getElementById("prof-status").value = prof.status;
  showModal("modal-pimpinan-profile");
}

// =========================================================
// CRUD HANDLERS: AGENDA HARI INI & UPDATE KEGIATAN
// =========================================================

function refreshActivityPicDropdown() {
  const picSelect = document.getElementById("act-pic-emp-select");
  if (picSelect) {
    picSelect.innerHTML = buildEmployeeSelectOptions("+ Pilih PIC dari Daftar Pegawai...", selectedActPicEmpIds);
  }
  renderSelectedEmployeeChips("act-pic-chips", selectedActPicEmpIds, "removeActPicEmp");
}

function removeActPicEmp(empId) {
  selectedActPicEmpIds = selectedActPicEmpIds.filter(id => id !== String(empId));
  refreshActivityPicDropdown();
}

function openActivityModal(id = null, presetDateISO = null, sourceLabel = "Agenda Hari Ini") {
  if (!isAdminMode()) return;
  const form = document.getElementById("form-activity");
  const deleteBtn = document.getElementById("btn-delete-activity");
  form.reset();

  const { todayISO, nowHMS } = getNowParts();
  const targetDate = presetDateISO || todayISO;

  if (id) {
    const act = MandorDB.data.activities.find(x => x.id === Number(id));
    if (!act) return;
    document.getElementById("modal-act-heading").textContent = `Edit ${sourceLabel}`;
    document.getElementById("act-id").value = act.id;
    document.getElementById("act-title").value = act.title;
    document.getElementById("act-nomor-nd").value = act.nomorNd || "";
    document.getElementById("act-lokasi").value = act.lokasi || "";
    selectedActPicEmpIds = (act.picEmpIds || []).filter(eid => Boolean(MandorDB.getEmployeeById(eid)));
    refreshActivityPicDropdown();
    document.getElementById("act-pic-text").value = act.pic || "";
    document.getElementById("act-uic").value = act.unitInCharge || "";
    document.getElementById("act-date").value = act.date || todayISO;
    document.getElementById("act-start-time").value = act.startTime || "09:00:00";
    document.getElementById("act-duration").value = Number(act.durationHours.toFixed(2));
    document.getElementById("act-theme").value = act.theme;
    document.getElementById("act-details").value = act.details || "";

    deleteBtn.classList.remove("hidden");
    deleteBtn.onclick = () => {
      MandorDB.deleteActivity(act.id);
      closeModal("modal-activity");
      renderAll();
    };
    const resumeBtn = document.getElementById("btn-record-act-resume");
    if (resumeBtn) {
      resumeBtn.classList.remove("hidden");
      resumeBtn.onclick = () => {
        closeModal("modal-activity");
        openReportModalForAgenda("act", act.id);
      };
    }
  } else {
    document.getElementById("modal-act-heading").textContent = `Tambah ${sourceLabel}`;
    document.getElementById("act-id").value = "";
    document.getElementById("act-nomor-nd").value = "";
    document.getElementById("act-lokasi").value = "";
    selectedActPicEmpIds = [];
    refreshActivityPicDropdown();
    document.getElementById("act-pic-text").value = "";
    document.getElementById("act-uic").value = "";
    document.getElementById("act-date").value = targetDate;
    document.getElementById("act-start-time").value = nowHMS;
    document.getElementById("act-duration").value = "1";
    deleteBtn.classList.add("hidden");
    document.getElementById("btn-record-act-resume")?.classList.add("hidden");
  }
  updateActivityRangePreview();
  showModal("modal-activity");
}

function deleteActivityItem(id) {
  if (!isAdminMode()) return;
  MandorDB.deleteActivity(id);
  renderAll();
}

// =========================================================
// EVENT BINDINGS (DIRECTORY + ADMIN FORMS)
// =========================================================

function initEmployeeDirectoryBindings() {
  const searchInput = document.getElementById("emp-search-input");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      empSearchQuery = e.target.value;
      renderEmployeeDirectory();
    });
  }

  document.querySelectorAll(".emp-filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      empActiveFilter = pill.dataset.empFilter || "all";
      document.querySelectorAll(".emp-filter-pill").forEach((b) => {
        const active = b === pill;
        b.className = active
          ? "emp-filter-pill px-4 py-1.5 rounded-full text-xs font-extrabold bg-[#FACC15] text-[#0C234B] transition"
          : "emp-filter-pill px-4 py-1.5 rounded-full text-xs font-semibold text-white/85 hover:text-white transition";
      });
      renderEmployeeDirectory();
    });
  });

  const btnResetFilter = document.getElementById("btn-reset-emp-filter");
  if (btnResetFilter) {
    btnResetFilter.addEventListener("click", () => {
      empSearchQuery = "";
      if (searchInput) searchInput.value = "";
      empActiveFilter = "all";
      document.querySelectorAll(".emp-filter-pill").forEach((b) => {
        const active = b.dataset.empFilter === "all";
        b.className = active
          ? "emp-filter-pill px-4 py-1.5 rounded-full text-xs font-extrabold bg-[#FACC15] text-[#0C234B] transition"
          : "emp-filter-pill px-4 py-1.5 rounded-full text-xs font-semibold text-white/85 hover:text-white transition";
      });
      renderEmployeeDirectory();
    });
  }

  if (!isAdminMode()) return;

  const btnAddEmp = document.getElementById("btn-add-employee");
  if (btnAddEmp) {
    btnAddEmp.addEventListener("click", () => {
      selectedEmployeeId = null;
      openEmployeeFormModal("add");
    });
  }

  const btnSeedEmp = document.getElementById("btn-seed-employees");
  if (btnSeedEmp) {
    btnSeedEmp.addEventListener("click", () => {
      MandorDB.seedSampleEmployees();
      renderAll();
    });
  }

  const btnClearEmps = document.getElementById("btn-clear-employees");
  if (btnClearEmps) {
    let armed = false;
    let timer = null;
    btnClearEmps.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        btnClearEmps.textContent = "Klik lagi u/ Kosongkan";
        timer = setTimeout(() => {
          armed = false;
          btnClearEmps.textContent = "Kosongkan Pegawai";
        }, 3000);
      } else {
        clearTimeout(timer);
        armed = false;
        btnClearEmps.textContent = "Kosongkan Pegawai";
        MandorDB.clearAllEmployees();
        renderAll();
      }
    });
  }

  // Quick photo upload directly from card OR detail modal (Uploads straight to Supabase Storage!)
  const quickPhotoInput = document.getElementById("quick-photo-input");
  if (quickPhotoInput) {
    quickPhotoInput.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file || !quickPhotoTargetEmpId) return;
      const badge = document.getElementById("header-subtext");
      if (badge) badge.textContent = "⏳ Mengunggah foto ke Supabase Storage...";
      try {
        const photoUri = await uploadOrEncodeEmployeePhoto(file);
        MandorDB.updateEmployee(quickPhotoTargetEmpId, { foto: photoUri });
        if (selectedEmployeeId === quickPhotoTargetEmpId) {
          const updated = MandorDB.getEmployeeById(quickPhotoTargetEmpId);
          if (updated) {
            const dImg = document.getElementById("emp-detail-photo");
            dImg.src = getEmployeeAvatarSrc(updated);
            if (String(updated.foto).startsWith("sb://")) dImg.dataset.sbPhoto = updated.foto;
          }
        }
        renderAll();
      } catch (err) {
        alert(err.message);
        renderHeaderStatus();
      }
      e.target.value = "";
    });
  }

  const btnDetailPhoto = document.getElementById("btn-detail-change-photo");
  if (btnDetailPhoto) {
    btnDetailPhoto.addEventListener("click", () => {
      if (!selectedEmployeeId) return;
      quickPhotoTargetEmpId = selectedEmployeeId;
      document.getElementById("quick-photo-input")?.click();
    });
  }

  const btnEmpEdit = document.getElementById("btn-emp-edit");
  if (btnEmpEdit) {
    btnEmpEdit.addEventListener("click", () => {
      if (selectedEmployeeId) openEmployeeFormModal("edit", selectedEmployeeId);
    });
  }

  const btnEmpDelete = document.getElementById("btn-emp-delete");
  if (btnEmpDelete) {
    btnEmpDelete.addEventListener("click", () => {
      if (!selectedEmployeeId) return;
      MandorDB.deleteEmployee(selectedEmployeeId);
      selectedEmployeeId = null;
      closeModal("modal-employee");
      renderAll();
    });
  }

  const btnEmpCancel = document.getElementById("btn-emp-cancel-form");
  if (btnEmpCancel) {
    btnEmpCancel.addEventListener("click", () => {
      if (empModalMode === "edit" && selectedEmployeeId) {
        openEmployeeViewModal(selectedEmployeeId);
      } else {
        closeModal("modal-employee");
      }
    });
  }

  const empPhotoFile = document.getElementById("emp-field-photo-file");
  if (empPhotoFile) {
    empPhotoFile.addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      try {
        pendingEmpPhotoDataUrl = await uploadOrEncodeEmployeePhoto(file);
        refreshEmpFormPhotoPreview();
      } catch (err) {
        alert(err.message);
      }
    });
  }

  const btnClearPhoto = document.getElementById("btn-emp-clear-photo");
  if (btnClearPhoto) {
    btnClearPhoto.addEventListener("click", () => {
      pendingEmpPhotoDataUrl = "";
      const f = document.getElementById("emp-field-photo-file");
      if (f) f.value = "";
      refreshEmpFormPhotoPreview();
    });
  }

  document.getElementById("emp-field-nama")?.addEventListener("input", () => {
    if (!pendingEmpPhotoDataUrl) refreshEmpFormPhotoPreview();
  });
  document.getElementById("emp-field-kategori")?.addEventListener("change", () => {
    if (!pendingEmpPhotoDataUrl) refreshEmpFormPhotoPreview();
  });

  const formEmp = document.getElementById("form-employee");
  if (formEmp) {
    formEmp.addEventListener("submit", (e) => {
      e.preventDefault();
      const idVal = document.getElementById("emp-field-id").value;
      const payload = {
        nama: document.getElementById("emp-field-nama").value.trim(),
        nip: document.getElementById("emp-field-nip").value.trim(),
        jabatan: document.getElementById("emp-field-jabatan").value.trim(),
        unit: document.getElementById("emp-field-unit")?.value.trim() || "Subdirektorat Pengawasan Wajib Pajak Strategis",
        kategori: document.getElementById("emp-field-kategori").value,
        foto: pendingEmpPhotoDataUrl
      };

      if (idVal) {
        MandorDB.updateEmployee(idVal, payload);
      } else {
        MandorDB.addEmployee(payload);
      }
      closeModal("modal-employee");
      renderAll();
    });
  }
}

function initAdminFormBindings() {
  if (!isAdminMode()) return;

  // Dynamic Employee Selectors in Daftar Hadir Pegawai
  document.getElementById("att-agenda-emp-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val && !selectedAttAgendaIds.includes(val)) {
      selectedAttAgendaIds.push(val);
      document.getElementById("att-agenda-count").value = selectedAttAgendaIds.length;
      refreshAttendanceDropdownsAndChips();
      updateAttendanceFormPreview();
    }
    e.target.value = "";
  });

  document.getElementById("att-dinas-emp-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val && !selectedAttDinasIds.includes(val)) {
      selectedAttDinasIds.push(val);
      document.getElementById("att-dinas-count").value = selectedAttDinasIds.length;
      refreshAttendanceDropdownsAndChips();
      updateAttendanceFormPreview();
    }
    e.target.value = "";
  });

  document.getElementById("att-cuti-emp-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val && !selectedAttCutiIds.includes(val)) {
      selectedAttCutiIds.push(val);
      document.getElementById("att-cuti-count").value = selectedAttCutiIds.length;
      refreshAttendanceDropdownsAndChips();
      updateAttendanceFormPreview();
    }
    e.target.value = "";
  });

  document.getElementById("att-extra-emp-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val && !selectedAttExtraIds.includes(val)) {
      selectedAttExtraIds.push(val);
      document.getElementById("att-extra-count").value = selectedAttExtraIds.length;
      refreshAttendanceDropdownsAndChips();
    }
    e.target.value = "";
  });

  document.getElementById("btn-sync-hadir-roster")?.addEventListener("click", () => {
    const totalRoster = MandorDB.data.employees.length;
    const dinas = Math.max(0, parseInt(document.getElementById("att-dinas-count").value, 10) || 0);
    const cuti = Math.max(0, parseInt(document.getElementById("att-cuti-count").value, 10) || 0);
    const agenda = Math.max(0, parseInt(document.getElementById("att-agenda-count").value, 10) || 0);
    const extraSum = MandorDB.data.extraAttendance.reduce((acc, x) => acc + (Number(x.count) || 0), 0);
    const computedHadir = Math.max(agenda, totalRoster - dinas - cuti - extraSum);
    document.getElementById("att-hadir-count").value = computedHadir;
    updateAttendanceFormPreview();
  });

  document.querySelectorAll(".att-calc-input").forEach((inp) => {
    inp.addEventListener("input", updateAttendanceFormPreview);
  });

  document.getElementById("btn-add-extra-att")?.addEventListener("click", () => {
    const statusEl = document.getElementById("att-extra-status");
    const countEl = document.getElementById("att-extra-count");
    const status = statusEl.value.trim();
    if (!status) {
      statusEl.focus();
      return;
    }
    const names = resolveEmployeeNamesFromIds(selectedAttExtraIds, "");
    MandorDB.addExtraAttendance({
      status,
      empIds: [...selectedAttExtraIds],
      sub: names,
      count: selectedAttExtraIds.length > 0 ? selectedAttExtraIds.length : (parseInt(countEl.value, 10) || 1),
      color: "#059669"
    });
    statusEl.value = "";
    countEl.value = "1";
    selectedAttExtraIds = [];
    refreshAttendanceDropdownsAndChips();
    renderExtraAttendanceInModal();
    updateAttendanceFormPreview();
    renderAll();
  });

  document.getElementById("btn-clear-attendance")?.addEventListener("click", () => {
    selectedAttAgendaIds = [];
    selectedAttDinasIds = [];
    selectedAttCutiIds = [];
    selectedAttExtraIds = [];
    document.getElementById("att-hadir-count").value = 0;
    document.getElementById("att-agenda-count").value = 0;
    document.getElementById("att-agenda-unit").value = "";
    document.getElementById("att-dinas-count").value = 0;
    document.getElementById("att-cuti-count").value = 0;
    refreshAttendanceDropdownsAndChips();
    updateAttendanceFormPreview();
  });

  document.getElementById("form-attendance")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const rawHadir = Math.max(0, parseInt(document.getElementById("att-hadir-count").value, 10) || 0);
    const agendaCount = Math.max(0, parseInt(document.getElementById("att-agenda-count").value, 10) || 0);

    MandorDB.updateAttendanceSummary({
      hadirCount: Math.max(rawHadir, agendaCount),
      agendaCount,
      agendaEmpIds: [...selectedAttAgendaIds],
      agendaNames: resolveEmployeeNamesFromIds(selectedAttAgendaIds, ""),
      agendaUnit: document.getElementById("att-agenda-unit").value.trim(),
      dinasCount: Math.max(0, parseInt(document.getElementById("att-dinas-count").value, 10) || 0),
      dinasEmpIds: [...selectedAttDinasIds],
      dinasNames: resolveEmployeeNamesFromIds(selectedAttDinasIds, ""),
      cutiCount: Math.max(0, parseInt(document.getElementById("att-cuti-count").value, 10) || 0),
      cutiEmpIds: [...selectedAttCutiIds],
      cutiNames: resolveEmployeeNamesFromIds(selectedAttCutiIds, "")
    });

    closeModal("modal-attendance");
    renderAll();
  });

  // Dynamic Peserta Selector in Tambah Agenda Pimpinan
  document.getElementById("lead-peserta-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val && !selectedLeadPesertaIds.includes(val)) {
      selectedLeadPesertaIds.push(val);
      refreshLeadershipDropdowns();
    }
    e.target.value = "";
  });

  document.getElementById("btn-lead-peserta-all")?.addEventListener("click", () => {
    selectedLeadPesertaIds = MandorDB.data.employees.map(e => String(e.id));
    refreshLeadershipDropdowns();
  });

  document.getElementById("btn-lead-peserta-clear")?.addEventListener("click", () => {
    selectedLeadPesertaIds = [];
    refreshLeadershipDropdowns();
  });

  document.getElementById("form-leadership")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("lead-id").value;
    const date = document.getElementById("lead-date").value || getLocalISODate();
    const startTime = sanitizeHMSInput(document.getElementById("lead-start-time").value, "09:00:00");
    let endTime = sanitizeHMSInput(document.getElementById("lead-end-time").value, "11:00:00");

    if (parseHMS(endTime) <= parseHMS(startTime)) {
      endTime = secondsToHMS(Math.min(86399, parseHMS(startTime) + 1800));
    }

    const leaderEmpId = document.getElementById("lead-leader-select")?.value || "";
    const leaderObj = leaderEmpId ? MandorDB.getEmployeeById(leaderEmpId) : null;
    const pesertaNames = selectedLeadPesertaIds
      .map(eid => MandorDB.getEmployeeById(eid))
      .filter(Boolean)
      .map(emp => emp.nama);

    const payload = {
      date,
      startTime,
      endTime,
      time: `${startTime} - ${endTime}`,
      title: document.getElementById("lead-title").value.trim(),
      location: document.getElementById("lead-location").value.trim(),
      leaderEmpId,
      leaderName: leaderObj ? leaderObj.nama : "",
      pesertaEmpIds: [...selectedLeadPesertaIds],
      pesertaNames,
      dotColor: document.getElementById("lead-color").value
    };
    if (id) MandorDB.updateLeadership(id, payload);
    else MandorDB.addLeadership(payload);
    closeModal("modal-leadership");
    renderAll();
  });

  // Dynamic Employee Dropdown in Edit Profil Pimpinan
  document.getElementById("prof-emp-select")?.addEventListener("change", (e) => {
    const emp = MandorDB.getEmployeeById(e.target.value);
    if (emp) {
      document.getElementById("prof-name").value = emp.nama;
      document.getElementById("prof-role").value = emp.unit ? `${emp.jabatan} • ${emp.unit}` : emp.jabatan;
    }
  });

  document.getElementById("form-pimpinan-profile")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const selectedEmpId = document.getElementById("prof-emp-select")?.value || "";
    const emp = selectedEmpId ? MandorDB.getEmployeeById(selectedEmpId) : null;

    MandorDB.updatePimpinanProfile({
      employeeId: emp ? emp.id : "",
      name: emp ? emp.nama : (document.getElementById("prof-name").value.trim() || "Belum Diatur"),
      nip: emp ? emp.nip : "",
      role: emp ? (emp.unit ? `${emp.jabatan} • ${emp.unit}` : emp.jabatan) : (document.getElementById("prof-role").value.trim() || "-"),
      photo: emp ? emp.foto : "",
      status: document.getElementById("prof-status").value
    });
    closeModal("modal-pimpinan-profile");
    renderAll();
  });

  document.getElementById("act-pic-emp-select")?.addEventListener("change", (e) => {
    const val = e.target.value;
    if (val && !selectedActPicEmpIds.includes(val)) {
      selectedActPicEmpIds.push(val);
      refreshActivityPicDropdown();
      const uicInput = document.getElementById("act-uic");
      const pickedEmp = MandorDB.getEmployeeById(val);
      if (uicInput && !uicInput.value.trim() && pickedEmp?.unit) {
        uicInput.value = pickedEmp.unit;
      }
    }
    e.target.value = "";
  });

  document.getElementById("btn-act-pic-clear")?.addEventListener("click", () => {
    selectedActPicEmpIds = [];
    const picTextEl = document.getElementById("act-pic-text");
    if (picTextEl) picTextEl.value = "";
    refreshActivityPicDropdown();
  });

  document.getElementById("act-duration")?.addEventListener("input", updateActivityRangePreview);

  document.getElementById("form-activity")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("act-id").value;
    const dateISO = document.getElementById("act-date").value || getLocalISODate();
    const startTime = sanitizeHMSInput(document.getElementById("act-start-time").value, "09:00:00");
    const durationHours = Math.max(0.1, parseFloat(document.getElementById("act-duration").value) || 1);

    const payload = {
      date: dateISO,
      startTime,
      durationHours,
      title: document.getElementById("act-title").value.trim(),
      nomorNd: document.getElementById("act-nomor-nd")?.value.trim() || "",
      lokasi: document.getElementById("act-lokasi")?.value.trim() || "",
      picEmpIds: [...selectedActPicEmpIds],
      pic: document.getElementById("act-pic-text")?.value.trim() || "",
      unitInCharge: document.getElementById("act-uic")?.value.trim() || "",
      theme: document.getElementById("act-theme").value,
      details: document.getElementById("act-details").value.trim()
    };

    if (id) MandorDB.updateActivity(id, payload);
    else MandorDB.addActivity(payload);

    closeModal("modal-activity");
    // If user entered an agenda for a date other than today while viewing "Hari", switch to "Minggu" (same week) or "Bulan" so they immediately see it
    const now = new Date();
    const todayISO = getLocalISODate(now);
    if (dateISO !== todayISO && currentView === "hari") {
      const mondayOffset = (now.getDay() + 6) % 7;
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);
      const weekIsos = Array.from({ length: 7 }, (_, i) =>
        getLocalISODate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i))
      );
      currentView = weekIsos.includes(dateISO) ? "minggu" : "bulan";
    }
    renderAll();
  });

  document.getElementById("btn-export-json")?.addEventListener("click", () => MandorDB.exportJSON());

  document.getElementById("input-import-json")?.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        MandorDB.importJSON(evt.target.result);
        renderAll();
      } catch (err) {
        alert("Gagal memuat file JSON: " + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  document.getElementById("btn-reset-db")?.addEventListener("click", () => {
    if (confirm("Kosongkan data harian dashboard (Daftar Hadir, Agenda Pimpinan, dan Update Kegiatan)?")) {
      MandorDB.resetToEmpty();
      renderAll();
    }
  });

  initGSheetModalBindings();
}

// =========================================================
// GOOGLE SHEETS AUTO-SYNC CONTROLLER & MODAL HANDLERS
// =========================================================

function buildTwoWayAppsScriptCode() {
  const readKey = MandorDB.data?.gsheetConfig?.appsScriptReadToken || "";
  const writeKey = VaultSecurity.adminSecrets?.appsScriptWriteToken || "";
  return `/**
 * Google Apps Script 2-Way Bridge — Dashboard Operasional SUPAWPS
 * 1. Buka Google Sheet -> Extensions -> Apps Script -> Tempel seluruh kode ini.
 * 2. Klik Deploy -> New deployment -> Select type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 3. Salin Web App URL (.../exec) lalu tempel ke menu "Google Sheet Sync" di admin.html.
 */
const READ_TOKEN = ${JSON.stringify(readKey)};
const WRITE_TOKEN = ${JSON.stringify(writeKey)};

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function readTabDisplay(ss, name) {
  const sh = ss.getSheetByName(name);
  return sh ? sh.getDataRange().getDisplayValues() : [];
}

function doGet(e) {
  const key = (e && e.parameter && e.parameter.key) || "";
  if (READ_TOKEN && key !== READ_TOKEN && key !== WRITE_TOKEN) {
    return jsonOut({ ok: false, error: "Token baca tidak sesuai." });
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return jsonOut({
    ok: true,
    activities: readTabDisplay(ss, "Agenda Hari Ini"),
    leadership: readTabDisplay(ss, "Agenda Pimpinan"),
    attendance: readTabDisplay(ss, "Daftar Hadir Pegawai"),
    employees: readTabDisplay(ss, "Daftar Pegawai"),
    reports: readTabDisplay(ss, "Riwayat Rapat"),
    graph: readTabDisplay(ss, "Linkage Graph")
  });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (!WRITE_TOKEN || body.writeToken !== WRITE_TOKEN) {
      return jsonOut({ ok: false, error: "Token tulis Administrator tidak valid." });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tabs = body.tabs || {};
    const updated = [];

    Object.keys(tabs).forEach(function (tabName) {
      const spec = tabs[tabName];
      if (!spec || !Array.isArray(spec.rows) || spec.rows.length === 0) return;
      let sh = ss.getSheetByName(tabName);
      if (!sh) sh = ss.insertSheet(tabName);

      const rows = spec.rows;
      const numCols = spec.mode === "cols" ? (Number(spec.colCount) || rows[0].length) : rows[0].length;
      if (spec.mode === "cols") {
        // Hanya bersihkan kolom data A..G agar rumus ringkasan di kolom I..J tetap utuh!
        sh.getRange(1, 1, Math.max(sh.getLastRow(), rows.length + 1), numCols).clearContent();
      } else {
        sh.clearContents();
      }
      const padded = rows.map(function (r) {
        const arr = r.slice(0, numCols);
        while (arr.length < numCols) arr.push("");
        return arr;
      });
      sh.getRange(1, 1, padded.length, numCols).setValues(padded);
      updated.push(tabName);
    });

    SpreadsheetApp.flush();
    return jsonOut({ ok: true, updated: updated });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}`;
}

function refreshGSheetModalUI() {
  const cfg = MandorDB.data.gsheetConfig || {};
  const urlInp = document.getElementById("gsheet-url-input");
  const openLink = document.getElementById("gsheet-open-link");
  const chkAct = document.getElementById("gsheet-chk-activities");
  const chkLead = document.getElementById("gsheet-chk-leadership");
  const chkAtt = document.getElementById("gsheet-chk-attendance");
  const chkEmp = document.getElementById("gsheet-chk-employees");
  const chkRep = document.getElementById("gsheet-chk-reports");
  const chkGrp = document.getElementById("gsheet-chk-graph");
  const autoSel = document.getElementById("gsheet-autosync-select");
  const intSel = document.getElementById("gsheet-interval-select");
  const appUrlInp = document.getElementById("gsheet-apps-script-input");
  const statusTxt = document.getElementById("gsheet-status-text");
  const lastTxt = document.getElementById("gsheet-last-sync-text");

  if (urlInp) urlInp.value = cfg.spreadsheetUrl || "";
  if (openLink && cfg.spreadsheetUrl) openLink.href = cfg.spreadsheetUrl;
  if (chkAct) chkAct.checked = cfg.syncActivities !== false;
  if (chkLead) chkLead.checked = cfg.syncLeadership !== false;
  if (chkAtt) chkAtt.checked = cfg.syncAttendance !== false;
  if (chkEmp) chkEmp.checked = cfg.syncEmployees !== false;
  if (chkRep) chkRep.checked = cfg.syncReports !== false;
  if (chkGrp) chkGrp.checked = cfg.syncGraph !== false;
  if (autoSel) autoSel.value = cfg.autoSync !== false ? "on" : "off";
  if (intSel) intSel.value = String(cfg.intervalSeconds || 60);
  if (appUrlInp) appUrlInp.value = cfg.appsScriptUrl || "";
  if (statusTxt) statusTxt.textContent = `Status: ${cfg.lastSyncMessage || "Siap sinkronisasi"}`;
  if (lastTxt) lastTxt.textContent = `Terakhir sinkron: ${cfg.lastSyncAt || "-"}`;
}

function openGSheetModal() {
  if (!isAdminMode()) return;
  refreshGSheetModalUI();
  showModal("modal-gsheet");
}

function readGSheetModalDraftConfig() {
  return {
    spreadsheetUrl: document.getElementById("gsheet-url-input")?.value.trim() || "",
    syncActivities: Boolean(document.getElementById("gsheet-chk-activities")?.checked),
    syncLeadership: Boolean(document.getElementById("gsheet-chk-leadership")?.checked),
    syncAttendance: Boolean(document.getElementById("gsheet-chk-attendance")?.checked),
    syncEmployees: Boolean(document.getElementById("gsheet-chk-employees")?.checked),
    syncReports: Boolean(document.getElementById("gsheet-chk-reports")?.checked),
    syncGraph: Boolean(document.getElementById("gsheet-chk-graph")?.checked),
    autoSync: document.getElementById("gsheet-autosync-select")?.value === "on",
    intervalSeconds: parseInt(document.getElementById("gsheet-interval-select")?.value || "30", 10) || 30,
    appsScriptUrl: ""
  };
}

async function runGoogleSheetSyncCycle(isManual = false, draftOverride = null, forceSheetPull = false) {
  if (gsheetSyncInFlight) return;
  gsheetSyncInFlight = true;
  const syncBtn = document.getElementById("btn-gsheet-sync-now");
  const statusTxt = document.getElementById("gsheet-status-text");
  if (syncBtn) {
    syncBtn.disabled = true;
    syncBtn.textContent = "⏳ Menyinkronkan...";
  }
  try {
    await MandorDB.syncFromGoogleSheet(draftOverride, { forceSheetPull });
    refreshGSheetModalUI();
    renderAll();
  } catch (err) {
    if (isManual && statusTxt) {
      statusTxt.textContent = `Catatan: ${err.message}`;
    }
  } finally {
    gsheetSyncInFlight = false;
    if (syncBtn) {
      syncBtn.disabled = false;
      syncBtn.textContent = "🔄 Sync Sekarang";
    }
  }
}

function restartGoogleSheetAutoSyncTimer() {
  if (gsheetIntervalTimer) {
    clearInterval(gsheetIntervalTimer);
    gsheetIntervalTimer = null;
  }
  const cfg = MandorDB.data.gsheetConfig || {};
  if (!cfg.autoSync) return;
  const ms = Math.max(15, Number(cfg.intervalSeconds) || 60) * 1000;
  gsheetIntervalTimer = setInterval(() => {
    runGoogleSheetSyncCycle(false);
  }, ms);
}

function initGSheetModalBindings() {
  document.getElementById("gsheet-url-input")?.addEventListener("input", (e) => {
    const id = extractGoogleSpreadsheetId(e.target.value);
    const openLink = document.getElementById("gsheet-open-link");
    if (id && openLink) {
      openLink.href = `https://docs.google.com/spreadsheets/d/${id}/edit`;
    }
  });

  document.getElementById("btn-copy-gsheet-url")?.addEventListener("click", async (e) => {
    const url = document.getElementById("gsheet-url-input")?.value.trim() || MandorDB.data.gsheetConfig?.spreadsheetUrl || "";
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      const btn = e.currentTarget;
      const prev = btn.textContent;
      btn.textContent = "✓ Link Tersalin!";
      setTimeout(() => { btn.textContent = prev; }, 1800);
    } catch (err) {
      prompt("Salin link Google Sheet berikut:", url);
    }
  });

  document.getElementById("btn-gsheet-force-pull")?.addEventListener("click", async (e) => {
    const draft = readGSheetModalDraftConfig();
    MandorDB.updateGSheetConfig(draft);
    const btn = e.currentTarget;
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = "⏳ Menarik 6 Tab...";
    try {
      await runGoogleSheetSyncCycle(true, draft, true);
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  document.getElementById("btn-gsheet-push-all")?.addEventListener("click", async (e) => {
    const draft = readGSheetModalDraftConfig();
    MandorDB.updateGSheetConfig(draft);
    const btn = e.currentTarget;
    const statusTxt = document.getElementById("gsheet-status-text");
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = "⏳ Menyimpan ke Cloud...";
    try {
      await MandorDB.pushStateToSupabaseCloud(true);
      refreshGSheetModalUI();
    } catch (err) {
      if (statusTxt) statusTxt.textContent = `Catatan: ${err.message}`;
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  MandorDB.onSyncStateChange = (state, msg) => {
    const badge = document.getElementById("header-subtext");
    if (badge && msg) {
      badge.textContent = `● ${msg}`;
    }
    const statusTxt = document.getElementById("gsheet-status-text");
    if (statusTxt && msg) {
      statusTxt.textContent = `Status: ${msg}`;
    }
  };

  document.getElementById("btn-gsheet-sync-now")?.addEventListener("click", () => {
    const draft = readGSheetModalDraftConfig();
    MandorDB.updateGSheetConfig(draft);
    restartGoogleSheetAutoSyncTimer();
    runGoogleSheetSyncCycle(true, draft);
  });

  document.getElementById("form-gsheet")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const draft = readGSheetModalDraftConfig();
    MandorDB.updateGSheetConfig(draft);
    restartGoogleSheetAutoSyncTimer();
    runGoogleSheetSyncCycle(true, draft);
    closeModal("modal-gsheet");
    renderAll();
  });
}

// =========================================================
// VAULT PASSPHRASE GATE, INITIALIZATION & LIVE SYNC
// =========================================================

function openVaultRotateModal() {
  if (!isAdminMode() || !VaultSecurity.unlocked) return;
  const msg = document.getElementById("rotate-vault-msg");
  if (msg) msg.classList.add("hidden");
  document.getElementById("form-vault-rotate")?.reset();
  showModal("modal-vault-rotate");
}

function showVaultLockOverlay() {
  const overlay = document.getElementById("vault-lock-overlay");
  if (overlay) overlay.classList.remove("hidden");
  const pwInput = document.getElementById("vault-passphrase-input");
  if (pwInput) {
    pwInput.value = "";
    setTimeout(() => pwInput.focus(), 60);
  }
}

function hideVaultLockOverlay() {
  const overlay = document.getElementById("vault-lock-overlay");
  if (overlay) overlay.classList.add("hidden");
}

function onVaultUnlockedBoot() {
  hideVaultLockOverlay();
  renderAll();
  restartGoogleSheetAutoSyncTimer();
  if (MandorDB.data.gsheetConfig?.autoSync && MandorDB.data.gsheetConfig?.spreadsheetId) {
    setTimeout(() => runGoogleSheetSyncCycle(false), 900);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  MandorDB.init();
  initHMSPopover();
  initEmployeeDirectoryBindings();
  initMeetingIntelligenceBindings();
  initAdminFormBindings();

  // Passphrase show/hide toggle
  document.getElementById("btn-toggle-vault-pw")?.addEventListener("click", (e) => {
    const inp = document.getElementById("vault-passphrase-input");
    if (!inp) return;
    const isPw = inp.type === "password";
    inp.type = isPw ? "text" : "password";
    e.currentTarget.textContent = isPw ? "Sembunyi" : "Lihat";
  });

  // Passphrase unlock submit
  document.getElementById("form-vault-unlock")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const errBox = document.getElementById("vault-error-box");
    const btn = document.getElementById("btn-unlock-vault");
    const pw = document.getElementById("vault-passphrase-input")?.value || "";
    const remember = Boolean(document.getElementById("vault-remember-device")?.checked);
    const origLabel = btn ? btn.textContent : "";

    if (errBox) errBox.classList.add("hidden");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "🔐 Mendekripsi Vault AES-256-GCM...";
    }
    try {
      await VaultSecurity.unlockWithPassphrase(pw, isAdminMode(), remember);
      onVaultUnlockedBoot();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || "Gagal membuka Vault.";
        errBox.classList.remove("hidden");
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    }
  });

  // Lock button in header
  document.getElementById("btn-lock-vault")?.addEventListener("click", () => {
    if (gsheetIntervalTimer) {
      clearInterval(gsheetIntervalTimer);
      gsheetIntervalTimer = null;
    }
    VaultSecurity.lockSession();
    renderAll();
    showVaultLockOverlay();
  });

  // Passphrase rotation form (Admin only)
  document.getElementById("form-vault-rotate")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const vPass = document.getElementById("rotate-viewer-pass")?.value.trim() || "";
    const aPass = document.getElementById("rotate-admin-pass")?.value.trim() || "";
    const btn = document.getElementById("btn-submit-vault-rotate");
    const msg = document.getElementById("rotate-vault-msg");
    if (vPass === aPass) {
      if (msg) {
        msg.textContent = "Viewer Passphrase dan Admin Passphrase harus berbeda.";
        msg.className = "rounded-xl px-3 py-2 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200";
      }
      return;
    }
    const prevText = btn ? btn.textContent : "";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "⏳ Mengenkripsi PBKDF2 + AES-256-GCM...";
    }
    try {
      const jsSource = await VaultSecurity.buildRotatedVaultJS(vPass, aPass);
      const blob = new Blob([jsSource], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "vault-data.js";
      a.click();
      URL.revokeObjectURL(url);
      if (msg) {
        msg.textContent = "✓ Berkas vault-data.js baru berhasil diunduh! Ganti berkas vault-data.js di repositori GitHub Anda dengan berkas ini.";
        msg.className = "rounded-xl px-3 py-2 text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200";
      }
    } catch (err) {
      if (msg) {
        msg.textContent = err.message;
        msg.className = "rounded-xl px-3 py-2 text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200";
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevText;
      }
    }
  });

  window.addEventListener("storage", async (e) => {
    if (e.key === DB_STORAGE_KEY && VaultSecurity.unlocked) {
      if (isAdminMode() && (MandorDB.hasPendingCloudPush || MandorDB.cloudPushInFlight || Date.now() - MandorDB.lastLocalMutationAt < 4000)) {
        return;
      }
      await MandorDB.reloadFromStorage();
      renderAll();
    }
  });

  if (typeof MandorSyncChannel !== "undefined" && MandorSyncChannel) {
    MandorSyncChannel.addEventListener("message", async (e) => {
      if (e.data && e.data.type === "ENC_DB_UPDATED" && VaultSecurity.unlocked) {
        await MandorDB.reloadFromStorage();
        renderAll();
      }
    });
  }

  function tickRealtime() {
    const { now, todayISO, nowSec, nowHMS } = getNowParts();

    document.getElementById("live-clock").textContent = nowHMS;
    document.getElementById("live-date-small").textContent = now.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric"
    });
    document.getElementById("header-date-title").textContent = formatDateIDLong(now);

    if (!VaultSecurity.unlocked) return;

    const nextSignature = computeRealtimeSignature(todayISO, nowSec, now.getHours());
    if (nextSignature !== lastRealtimeSignature) {
      renderAll(now);
    } else if (!["pegawai", "riwayat", "graph"].includes(currentView)) {
      updateLiveDOMIndicators(now, todayISO, nowSec);
    }
  }

  tickRealtime();
  setInterval(tickRealtime, 1000);

  // Attempt auto-resume if session/trusted device key exists in browser
  const resumed = await VaultSecurity.tryResumeSession(isAdminMode());
  if (resumed) {
    onVaultUnlockedBoot();
  } else {
    showVaultLockOverlay();
  }

  // Mascot Callout Controls
  startMascotCarousel();
  document.getElementById("mascot-character")?.addEventListener("click", () => {
    updateMascotQuote(currentQuoteIdx + 1);
    startMascotCarousel();
  });
  document.getElementById("next-quote-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    updateMascotQuote(currentQuoteIdx + 1);
    startMascotCarousel();
  });
  document.getElementById("prev-quote-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    updateMascotQuote(currentQuoteIdx - 1);
    startMascotCarousel();
  });

  document.getElementById("btn-toggle-mascot")?.addEventListener("click", (e) => {
    mascotVisible = !mascotVisible;
    const widget = document.getElementById("mascot-widget");
    if (mascotVisible) {
      widget.classList.remove("opacity-0", "pointer-events-none", "translate-y-4");
      e.target.textContent = "🐝 Maskot: ON";
    } else {
      widget.classList.add("opacity-0", "pointer-events-none", "translate-y-4");
      e.target.textContent = "🐝 Maskot: OFF";
    }
  });

  // Navigation Tabs (Bulan | Minggu | Hari Ini | Daftar Pegawai | Riwayat Rapat | Linkage Graph)
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      switchMainView(btn.dataset.view);
    });
  });
});

// =========================================================
// WPS MEETING INTELLIGENCE: RIWAYAT RAPAT & LINKAGE GRAPH
// =========================================================

const WPS_DOMAIN_META = {
  regulasi: { label: "Regulasi & Kebijakan", short: "Regulasi", color: "#e2bb5f", badgeCls: "bg-amber-100 text-amber-900 border-amber-300" },
  data: { label: "Data, Sistem & ILAP/PKS", short: "Data & Sistem", color: "#55c6e0", badgeCls: "bg-sky-100 text-sky-900 border-sky-300" },
  operasional: { label: "Operasional & Proses Bisnis", short: "Operasional", color: "#ab9af1", badgeCls: "bg-violet-100 text-violet-900 border-violet-300" },
  kapasitas: { label: "Kapasitas & Kompetensi SDM", short: "Kapasitas SDM", color: "#77c6ab", badgeCls: "bg-emerald-100 text-emerald-900 border-emerald-300" },
  kompetensi: { label: "Kapasitas & Kompetensi SDM", short: "Kapasitas SDM", color: "#77c6ab", badgeCls: "bg-emerald-100 text-emerald-900 border-emerald-300" },
  lainnya: { label: "Lainnya", short: "Lainnya", color: "#c3d0df", badgeCls: "bg-slate-100 text-slate-700 border-slate-300" }
};

const WPS_STATUS_META = {
  "notula-diterima": { label: "Notula Resmi", cls: "bg-emerald-100 text-emerald-800 border-emerald-300" },
  "resume-diterima": { label: "Resume Diterima", cls: "bg-sky-100 text-sky-800 border-sky-300" },
  "bahan-diterima": { label: "Bahan Diterima", cls: "bg-amber-100 text-amber-900 border-amber-300" },
  "draft": { label: "Draft Internal", cls: "bg-slate-200 text-slate-700 border-slate-300" }
};

const WPS_EDGE_KIND_META = {
  lanjutan: { label: "Lanjutan Langsung", stroke: "#ebc465", dash: "", badge: "bg-amber-100 text-amber-900 border-amber-300" },
  irisan: { label: "Irisan Substansi", stroke: "#5ebfc4", dash: "", badge: "bg-cyan-100 text-cyan-900 border-cyan-300" },
  analitis: { label: "Sintesis Analitis", stroke: "#7a95b8", dash: "6 7", badge: "bg-indigo-100 text-indigo-900 border-indigo-300" },
  hipotesis: { label: "Hipotesis Eksploratif", stroke: "#d4b475", dash: "3 5", badge: "bg-orange-100 text-orange-900 border-orange-300" }
};

function formatMeetingDateDisplay(dStr) {
  if (!dStr) return "Tanggal belum tercatat";
  if (dStr.includes(" s.d. ")) {
    return dStr.split(" s.d. ").map(part => formatMeetingDateDisplay(part.trim())).join(" – ");
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dStr.trim())) {
    const dt = new Date(dStr.trim() + "T12:00:00");
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
    }
  }
  return dStr;
}

function renderAgendaReportBadgesHTML(reportIds = [], agendaKind = "act", agendaId = 0, admin = false) {
  const validReports = (reportIds || []).map(rid => MandorDB.getReportById(rid)).filter(Boolean);
  if (validReports.length === 0) return "";
  return `
    <div class="mt-1.5 pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center gap-1.5">
      ${validReports.map(rep => `
        <button type="button" onclick="openReportInHistory('${escapeHTML(rep.id)}')"
          title="Buka Resume #${escapeHTML(rep.id)}: ${escapeHTML(rep.title)}"
          class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold transition">
          <span>📄 Resume #${escapeHTML(rep.id)}</span>
          <span class="truncate max-w-[125px] font-semibold">• ${escapeHTML(rep.short || rep.title)}</span>
        </button>
      `).join("")}
    </div>
  `;
}

function openReportInHistory(repId) {
  switchMainView("riwayat", { reportId: String(repId) });
}

function openReportInGraph(repId) {
  graphMode = "reports";
  switchMainView("graph", { graphSelect: String(repId), graphMode: "reports" });
}

function openThemeInGraph(themeId) {
  switchMainView("graph", { themeId: String(themeId) });
}

function getFilteredReports() {
  const reports = MandorDB.data.reports || [];
  const q = repSearchQuery.trim().toLowerCase();

  return [...reports]
    .filter((r) => {
      if (repDomainFilter !== "all" && r.domain !== repDomainFilter) return false;
      const isLinked = Boolean(r.eventId || r.agendaRef);
      if (repStatusFilter === "linked" && !isLinked) return false;
      if (repStatusFilter === "legacy" && isLinked) return false;
      if (repStatusFilter === "notula-diterima" && r.status !== "notula-diterima") return false;
      if (repStatusFilter === "resume-diterima" && r.status !== "resume-diterima") return false;
      if (repStatusFilter === "bahan-diterima" && !["bahan-diterima", "draft"].includes(r.status)) return false;

      if (!q) return true;
      const emp = r.reporterEmpId ? MandorDB.getEmployeeById(r.reporterEmpId) : null;
      const subText = (r.subissues || []).map(s => `${s.id} ${s.category} ${s.issue} ${s.response}`).join(" ");
      const haystack = [
        `#${r.id}`,
        r.id,
        r.title,
        r.short,
        r.summary,
        r.reporter,
        emp ? emp.nama : "",
        emp ? emp.unit : "",
        (r.tags || []).join(" "),
        (r.findings || []).join(" "),
        (r.issues || []).join(" "),
        (r.followup || []).join(" "),
        (r.sources || []).join(" "),
        subText
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => {
      const dA = (a.meetingDate || a.reportDate || "").slice(0, 10);
      const dB = (b.meetingDate || b.reportDate || "").slice(0, 10);
      if (dA !== dB) return dB.localeCompare(dA);
      return (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0);
    });
}

function renderMeetingHistory() {
  const listEl = document.getElementById("rep-master-list");
  const detailEl = document.getElementById("rep-detail-pane");
  const chipEl = document.getElementById("rep-summary-chip");
  if (!listEl || !detailEl) return;

  const allReports = MandorDB.data.reports || [];
  const allLinks = MandorDB.data.links || [];
  const filtered = getFilteredReports();

  if (chipEl) {
    chipEl.textContent = `${filtered.length}/${allReports.length} Catatan • ${allLinks.length} Relasi`;
  }

  let activeReport = MandorDB.getReportById(selectedReportId);
  if (!activeReport || !filtered.some(r => r.id === activeReport.id)) {
    activeReport = filtered[0] || null;
    selectedReportId = activeReport ? activeReport.id : "";
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="border-2 border-dashed border-slate-200 rounded-2xl p-8 text-center my-auto">
        <p class="text-xs font-bold text-slate-500">Tidak ada catatan rapat yang cocok dengan filter pencarian.</p>
      </div>
    `;
    detailEl.innerHTML = `
      <div class="my-auto text-center py-12 text-slate-400 text-xs font-semibold">
        Pilih atau tambahkan catatan hasil rapat untuk melihat detail.
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered.map((r) => {
    const isSelected = activeReport && activeReport.id === r.id;
    const dMeta = WPS_DOMAIN_META[r.domain] || WPS_DOMAIN_META.lainnya;
    const sMeta = WPS_STATUS_META[r.status] || WPS_STATUS_META["notula-diterima"];
    const relCount = allLinks.filter(l => l.a === r.id || l.b === r.id).length;
    const emp = r.reporterEmpId ? MandorDB.getEmployeeById(r.reporterEmpId) : null;
    const repLabel = emp ? emp.nama : (r.reporter || "Belum tercatat");
    const isLinked = Boolean(r.eventId || r.agendaRef);

    return `
      <div onclick="selectHistoryReport('${escapeHTML(r.id)}')" role="button" tabindex="0"
        class="p-3 rounded-xl border cursor-pointer transition ${
          isSelected
            ? "bg-[#EEF4FF] border-[#152852] ring-2 ring-[#152852]/15 shadow-xs"
            : "bg-[#F8FAFC] border-[#E2E8F0] hover:bg-white hover:border-[#94A3B8]"
        }">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5">
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0C234B] text-[#FACC15] font-mono text-xs font-extrabold">
              #${escapeHTML(r.id)}
            </span>
            <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold ${dMeta.badgeCls}">
              <i class="w-2 h-2 rounded-full" style="background:${dMeta.color}"></i>
              ${escapeHTML(dMeta.short)}
            </span>
            ${r.subissues && r.subissues.length > 0 ? `<span class="px-2 py-0.5 rounded-full bg-purple-100 text-purple-900 text-[10px] font-extrabold">${r.subissues.length} Sub-Isu</span>` : ""}
          </div>
          <span class="text-[11px] font-mono font-semibold text-[#64748B]">${escapeHTML(formatMeetingDateDisplay(r.meetingDate || r.reportDate))}</span>
        </div>

        <div class="text-xs font-extrabold text-[#0C234B] mt-1.5 leading-snug line-clamp-2">
          ${escapeHTML(r.title)}
        </div>

        <div class="mt-2 flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 min-w-0">
            ${emp ? `<img src="${getEmployeeAvatarSrc(emp)}" alt="" class="w-4 h-4 rounded-full object-cover shrink-0" />` : ""}
            <span class="text-[11px] font-semibold text-[#475569] truncate">${escapeHTML(repLabel)}</span>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="px-2 py-0.5 rounded-full border text-[10px] font-bold ${sMeta.cls}">${escapeHTML(sMeta.label)}</span>
            ${isLinked ? `<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">Agenda</span>` : ""}
            <span class="px-1.5 py-0.5 rounded bg-slate-200/80 text-[#152852] font-mono text-[10px] font-extrabold" title="Jumlah relasi di Linkage Graph">🔗 ${relCount}</span>
          </div>
        </div>
      </div>
    `;
  }).join("");

  renderReportDetailPane(activeReport);
}

function selectHistoryReport(repId) {
  selectedReportId = String(repId);
  repShowAllLinks = false;
  subIssueQuery = "";
  subIssueCategory = "all";
  renderMeetingHistory();
}

function resolveWebsiteAgendaLabel(agendaRef, eventId) {
  if (agendaRef && agendaRef.startsWith("act:")) {
    const act = MandorDB.data.activities.find(a => a.id === Number(agendaRef.slice(4)));
    if (act) return `Jadwal Kegiatan: ${act.title} (${act.date} • ${act.startTime})`;
  }
  if (agendaRef && agendaRef.startsWith("lead:")) {
    const lead = MandorDB.data.leadershipAgenda.find(l => l.id === Number(agendaRef.slice(5)));
    if (lead) return `Agenda Pimpinan: ${lead.title} (${lead.date} • ${lead.startTime})`;
  }
  if (eventId) {
    return `Agenda Terdaftar (${eventId})`;
  }
  return "Arsip Historis / Lintas Forum";
}

function renderReportDetailPane(r) {
  const detailEl = document.getElementById("rep-detail-pane");
  if (!detailEl || !r) return;

  const admin = isAdminMode();
  const dMeta = WPS_DOMAIN_META[r.domain] || WPS_DOMAIN_META.lainnya;
  const sMeta = WPS_STATUS_META[r.status] || WPS_STATUS_META["notula-diterima"];
  const emp = r.reporterEmpId ? MandorDB.getEmployeeById(r.reporterEmpId) : null;
  const allLinks = MandorDB.data.links || [];
  const rels = allLinks
    .filter(l => l.a === r.id || l.b === r.id)
    .sort((a, b) => b.strength - a.strength);
  const memberThemes = (MandorDB.data.themes || []).filter(t => (t.members || []).includes(r.id));
  const visibleRels = repShowAllLinks ? rels : rels.slice(0, 6);

  // Epistemic Banner (note + sourceQuality)
  const epistemicBanner = (r.note || r.sourceQuality)
    ? `
      <div class="rounded-xl bg-amber-50 border-l-4 border-amber-500 p-3.5 text-xs text-amber-950 space-y-1">
        <div class="font-extrabold uppercase tracking-wider text-[10px] text-amber-800">⚠️ Kualifikasi Epistemik &amp; Status Sumber</div>
        ${r.sourceQuality ? `<div><strong>Kualitas Sumber:</strong> ${escapeHTML(r.sourceQuality)}</div>` : ""}
        ${r.note ? `<div><strong>Catatan Batasan:</strong> ${escapeHTML(r.note)}</div>` : ""}
      </div>
    `
    : "";

  // Sub-Issues Interactive Register (e.g. #016 FGD-001..FGD-064)
  let subIssuesHTML = "";
  if (Array.isArray(r.subissues) && r.subissues.length > 0) {
    const categories = [...new Set(r.subissues.map(s => s.category))];
    const sq = subIssueQuery.trim().toLowerCase();
    const filteredSubs = r.subissues.filter((s) => {
      const matchCat = subIssueCategory === "all" || s.category === subIssueCategory;
      const matchQ = !sq || `${s.id} ${s.category} ${s.issue} ${s.response} ${s.status}`.toLowerCase().includes(sq);
      return matchCat && matchQ;
    });

    subIssuesHTML = `
      <div class="rounded-2xl border border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-xs font-extrabold uppercase tracking-wider text-[#0C234B]">
              📋 Register Sub-Isu Terstruktur (${filteredSubs.length} dari ${r.subissues.length} entri)
            </h4>
            <p class="text-[11px] text-[#64748B]">Filter cepat berdasarkan kode FGD, topik, kategori sistem/data/proses bisnis, atau halaman sumber</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input type="search" value="${escapeHTML(subIssueQuery)}" oninput="updateSubIssueFilter(this.value, null)"
              placeholder="Cari FGD-001, SP2DK, STP..."
              class="bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs focus:outline-none focus:border-[#0C234B]" />
            <select onchange="updateSubIssueFilter(null, this.value)"
              class="bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#0C234B]">
              <option value="all">Semua Kategori (${r.subissues.length})</option>
              ${categories.map(c => `<option value="${escapeHTML(c)}" ${subIssueCategory === c ? "selected" : ""}>${escapeHTML(c)}</option>`).join("")}
            </select>
          </div>
        </div>

        <div class="max-h-72 overflow-y-auto custom-scroll border border-slate-200 rounded-xl bg-white">
          <table class="w-full text-left border-collapse text-xs">
            <thead class="sticky top-0 bg-[#0C234B] text-white text-[10px] uppercase tracking-wider">
              <tr>
                <th class="py-2 px-3">Kode</th>
                <th class="py-2 px-3">Isu &amp; Respons Pembahasan</th>
                <th class="py-2 px-3">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-200">
              ${filteredSubs.map(s => `
                <tr class="hover:bg-slate-50">
                  <td class="py-2 px-3 align-top whitespace-nowrap">
                    <div class="font-mono font-extrabold text-[#0C234B]">${escapeHTML(s.id)}</div>
                    <div class="text-[10px] text-[#64748B]">${escapeHTML(s.category)}</div>
                    ${s.sourcePage ? `<span class="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">hlm. ${s.sourcePage}</span>` : ""}
                  </td>
                  <td class="py-2 px-3 align-top">
                    <div class="font-bold text-slate-800">${escapeHTML(s.issue)}</div>
                    <div class="text-[11px] text-[#475569] mt-0.5">→ ${escapeHTML(s.response)}</div>
                  </td>
                  <td class="py-2 px-3 align-top whitespace-nowrap">
                    <span class="px-2 py-0.5 rounded-full bg-[#EEF2FF] text-[#1E3A8A] font-bold text-[10px]">${escapeHTML(s.status)}</span>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  const showFullSections = admin || !viewerCompactReport;

  detailEl.innerHTML = `
    <div class="space-y-4">
      <!-- Top Header & Action Buttons -->
      <div class="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
        <div class="space-y-1.5 min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-0.5 rounded-lg bg-[#0C234B] text-[#FACC15] font-mono text-xs font-extrabold">CATATAN #${escapeHTML(r.id)}</span>
            <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-extrabold ${dMeta.badgeCls}">
              <i class="w-2 h-2 rounded-full" style="background:${dMeta.color}"></i>
              ${escapeHTML(dMeta.label)}
            </span>
            <span class="px-2.5 py-0.5 rounded-full border text-xs font-extrabold ${sMeta.cls}">${escapeHTML(sMeta.label)}</span>
          </div>
          <h3 class="text-lg md:text-xl font-extrabold text-[#0C234B] leading-snug">${escapeHTML(r.title)}</h3>
          <div class="flex flex-wrap items-center gap-3 text-xs text-[#64748B] font-medium">
            <span>📅 Rapat: <strong class="text-[#152852]">${escapeHTML(formatMeetingDateDisplay(r.meetingDate))}</strong></span>
            ${r.reportDate ? `<span>• Dilaporkan: <strong class="text-[#152852]">${escapeHTML(formatMeetingDateDisplay(r.reportDate))}</strong></span>` : ""}
            <span>• Label Graph: <code class="bg-slate-100 px-1.5 py-0.5 rounded text-[#0C234B] font-bold">${escapeHTML(r.short)}</code></span>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 shrink-0">
          ${!admin ? `
            <button type="button" onclick="toggleViewerCompactReport()"
              class="px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[#152852] text-xs font-extrabold transition">
              ${viewerCompactReport ? "📖 Tampilkan Detail Lengkap" : "📋 Mode Ringkas Eksekutif"}
            </button>
          ` : ""}
          <button type="button" onclick="openReportInGraph('${escapeHTML(r.id)}')"
            class="px-3.5 py-1.5 rounded-xl bg-[#0C234B] hover:bg-[#1E3A7A] text-[#FACC15] text-xs font-extrabold transition shadow-xs">
            ◇ Lihat di Linkage Graph →
          </button>
          ${admin ? `
            <button type="button" onclick="openLinkModal(null, '${escapeHTML(r.id)}')"
              class="px-3 py-1.5 rounded-xl bg-[#EEF2FF] hover:bg-[#DBEAFE] text-[#1E3A8A] text-xs font-extrabold transition">
              🔗 + Relasi
            </button>
            <button type="button" onclick="openReportComposerModal('${escapeHTML(r.id)}')"
              class="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-[#FACC15] text-[#0C234B] text-xs font-extrabold transition">
              ✎ Edit
            </button>
            <button type="button" onclick="confirmDeleteReport('${escapeHTML(r.id)}', this)"
              class="px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-700 text-xs font-extrabold transition">
              🗑
            </button>
          ` : ""}
        </div>
      </div>

      ${epistemicBanner}

      <!-- Reporter (Bound to 23-Employee Daftar Pegawai) & Agenda / Theme Lineage -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-2xl p-3.5">
        <div class="flex items-center gap-3 min-w-0">
          <img src="${getEmployeeAvatarSrc(emp || { nama: r.reporter })}" alt=""
            class="w-11 h-11 rounded-full object-cover border-2 border-[#FACC15] bg-white shrink-0" />
          <div class="min-w-0">
            <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">Pelapor / Penyusun Resume</div>
            <div class="text-xs font-extrabold text-[#0C234B] truncate">
              ${emp ? escapeHTML(emp.nama) : escapeHTML(r.reporter || "Belum tercatat")}
              ${emp && r.reporter && !emp.nama.toLowerCase().includes(r.reporter.toLowerCase()) ? `<span class="font-semibold text-[#64748B]">(${escapeHTML(r.reporter)})</span>` : ""}
            </div>
            <div class="text-[11px] text-[#475569] truncate">
              ${emp ? `${escapeHTML(emp.jabatan)} • ${escapeHTML(formatShortUnit(emp.unit))}` : "Arsip Pelapor Rapat"}
            </div>
          </div>
        </div>

        <div class="space-y-1.5 min-w-0">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">Asal Agenda &amp; Klaster Tema</div>
          <div class="text-xs font-bold text-[#152852] truncate">${escapeHTML(resolveWebsiteAgendaLabel(r.agendaRef, r.eventId))}</div>
          <div class="flex flex-wrap gap-1">
            ${memberThemes.length > 0
              ? memberThemes.map(t => `
                  <button type="button" onclick="openThemeInGraph('${escapeHTML(t.id)}')"
                    class="px-2 py-0.5 rounded-full bg-[#FEF9C3] hover:bg-[#FACC15] text-[#0C234B] border border-[#FDE047] text-[10px] font-extrabold transition">
                    ◎ ${escapeHTML(t.id)} · ${escapeHTML(t.short)}
                  </button>
                `).join("")
              : `<span class="text-[11px] text-slate-400 italic">Belum dikelompokkan ke tema</span>`
            }
          </div>
        </div>
      </div>

      <!-- Executive Summary -->
      <div class="rounded-2xl bg-white border border-[#E2E8F0] p-4">
        <div class="text-[11px] font-extrabold uppercase tracking-wider text-[#152852] mb-1.5">📌 Inti Pembahasan (Executive Summary)</div>
        <p class="text-xs md:text-sm text-slate-800 leading-relaxed font-medium">${escapeHTML(r.summary)}</p>
      </div>

      ${showFullSections ? `
        <!-- Findings & Open Issues -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div class="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4">
            <div class="text-[11px] font-extrabold uppercase tracking-wider text-[#0C234B] mb-2">✓ Poin-Poin Tercatat (${(r.findings || []).length})</div>
            ${(r.findings || []).length > 0
              ? `<ul class="list-disc pl-4 space-y-1.5 text-xs text-slate-700 leading-relaxed">${r.findings.map(f => `<li>${escapeHTML(f)}</li>`).join("")}</ul>`
              : `<p class="text-xs text-slate-400 italic">Tidak ada rincian poin tambahan.</p>`
            }
          </div>

          <div class="rounded-2xl bg-rose-50/40 border border-rose-200/80 p-4">
            <div class="text-[11px] font-extrabold uppercase tracking-wider text-rose-900 mb-2">⚠️ Isu Terbuka &amp; Batasan (${(r.issues || []).length})</div>
            ${(r.issues || []).length > 0
              ? `<ul class="list-disc pl-4 space-y-1.5 text-xs text-slate-700 leading-relaxed">${r.issues.map(iss => `<li>${escapeHTML(iss)}</li>`).join("")}</ul>`
              : `<p class="text-xs text-slate-400 italic">Tidak ada catatan isu terbuka.</p>`
            }
          </div>
        </div>

        <!-- Recorded Follow-Ups -->
        ${(r.followup || []).length > 0 ? `
          <div class="rounded-2xl bg-emerald-50/50 border border-emerald-200 p-4">
            <div class="text-[11px] font-extrabold uppercase tracking-wider text-emerald-900 mb-2">🚀 Rencana Tindak Lanjut Tercatat (${r.followup.length})</div>
            <ul class="list-disc pl-4 space-y-1.5 text-xs text-slate-800 leading-relaxed">
              ${r.followup.map(fw => `<li>${escapeHTML(fw)}</li>`).join("")}
            </ul>
          </div>
        ` : ""}

        ${subIssuesHTML}
      ` : ""}

      <!-- Cross-Meeting Relationships (Kaitan Antarrapat) -->
      <div class="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-[#152852]">
            🔗 Kaitan Antarrapat dalam Knowledge Graph (${rels.length} relasi)
          </div>
          ${rels.length > 6 ? `
            <button type="button" onclick="toggleShowAllReportLinks()"
              class="text-xs font-extrabold text-[#1D4ED8] hover:underline">
              ${repShowAllLinks ? "Ringkas (6 teratas) ▴" : `Tampilkan semua ${rels.length} relasi ▾`}
            </button>
          ` : ""}
        </div>

        ${visibleRels.length > 0 ? `
          <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            ${visibleRels.map((lnk) => {
              const otherId = lnk.a === r.id ? lnk.b : lnk.a;
              const otherRep = MandorDB.getReportById(otherId);
              const kMeta = WPS_EDGE_KIND_META[lnk.kind] || WPS_EDGE_KIND_META.irisan;
              return `
                <div onclick="selectHistoryReport('${escapeHTML(otherId)}')"
                  class="p-3 rounded-xl bg-white border border-slate-200 hover:border-[#0C234B] cursor-pointer transition space-y-1">
                  <div class="flex items-center justify-between gap-1.5">
                    <span class="font-mono text-xs font-extrabold text-[#0C234B]">#${escapeHTML(otherId)} · ${escapeHTML(otherRep ? otherRep.short : "")}</span>
                    <span class="px-2 py-0.2 rounded-full border text-[10px] font-extrabold ${kMeta.badge}">
                      ${escapeHTML(lnk.kind)} • S${lnk.strength}
                    </span>
                  </div>
                  <div class="text-xs font-bold text-slate-800">${escapeHTML(lnk.label)}</div>
                  <p class="text-[11px] text-[#64748B] line-clamp-2">${escapeHTML(lnk.why)}</p>
                </div>
              `;
            }).join("")}
          </div>
        ` : `<p class="text-xs text-slate-400 italic">Belum ada relasi antarrapat yang ditautkan.</p>`}
      </div>

      <!-- Sources & Tags Footer -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
        <div>
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] mb-1">📎 Referensi Dokumen &amp; Sumber</div>
          <div class="space-y-1">
            ${(r.sources || []).length > 0
              ? r.sources.map(src => `<div class="text-xs text-slate-700 font-medium">• ${escapeHTML(src)}</div>`).join("")
              : `<div class="text-xs text-slate-400 italic">Belum ada referensi berkas.</div>`
            }
          </div>
        </div>
        <div>
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] mb-1">🏷️ Kata Kunci / Tags</div>
          <div class="flex flex-wrap gap-1.5">
            ${(r.tags || []).map(tag => `
              <button type="button" onclick="filterHistoryByTag('${escapeHTML(tag)}')"
                class="px-2.5 py-0.5 rounded-full bg-slate-200/80 hover:bg-[#FACC15] text-[#0C234B] text-[11px] font-bold transition">
                #${escapeHTML(tag)}
              </button>
            `).join("")}
          </div>
        </div>
      </div>
    </div>
  `;
}

function toggleShowAllReportLinks() {
  repShowAllLinks = !repShowAllLinks;
  const active = MandorDB.getReportById(selectedReportId);
  if (active) renderReportDetailPane(active);
}

function toggleViewerCompactReport() {
  viewerCompactReport = !viewerCompactReport;
  const active = MandorDB.getReportById(selectedReportId);
  if (active) renderReportDetailPane(active);
}

function updateSubIssueFilter(qVal, catVal) {
  if (qVal !== null) subIssueQuery = qVal;
  if (catVal !== null) subIssueCategory = catVal;
  const active = MandorDB.getReportById(selectedReportId);
  if (active) renderReportDetailPane(active);
}

function filterHistoryByTag(tag) {
  repSearchQuery = tag;
  const inp = document.getElementById("rep-search-input");
  if (inp) inp.value = tag;
  renderMeetingHistory();
}

let armedDeleteToken = "";
let armedDeleteTimer = null;

function confirmDeleteReport(repId, btnEl = null) {
  if (!isAdminMode()) return;
  const rep = MandorDB.getReportById(repId);
  if (!rep) return;
  const token = `rep:${repId}`;
  if (armedDeleteToken !== token) {
    armedDeleteToken = token;
    if (btnEl) btnEl.textContent = "Hapus?";
    clearTimeout(armedDeleteTimer);
    armedDeleteTimer = setTimeout(() => {
      armedDeleteToken = "";
      if (btnEl) btnEl.textContent = "🗑";
    }, 3000);
    return;
  }
  clearTimeout(armedDeleteTimer);
  armedDeleteToken = "";
  MandorDB.deleteReport(repId);
  selectedReportId = "";
  renderAll();
}

// =========================================================
// WEBSITE SUMMARY COMPOSER MODAL (+ CATAT RESUME / LAPORAN)
// =========================================================

function buildWebsiteAgendaSelectOptions(selectedRef = "") {
  const acts = [...(MandorDB.data.activities || [])].sort((a, b) => b.date.localeCompare(a.date));
  const leads = [...(MandorDB.data.leadershipAgenda || [])].sort((a, b) => b.date.localeCompare(a.date));

  let html = `<option value="">— Tanpa Agenda Website (Arsip Historis / Lintas Forum) —</option>`;
  if (acts.length > 0) {
    html += `<optgroup label="Jadwal Kegiatan / Agenda Hari Ini">`;
    acts.forEach((a) => {
      const ref = `act:${a.id}`;
      html += `<option value="${ref}" ${selectedRef === ref ? "selected" : ""}>[${escapeHTML(a.date)} ${escapeHTML(a.startTime.slice(0, 5))}] ${escapeHTML(a.title)}</option>`;
    });
    html += `</optgroup>`;
  }
  if (leads.length > 0) {
    html += `<optgroup label="Agenda Pimpinan">`;
    leads.forEach((l) => {
      const ref = `lead:${l.id}`;
      html += `<option value="${ref}" ${selectedRef === ref ? "selected" : ""}>[${escapeHTML(l.date)} ${escapeHTML(l.startTime.slice(0, 5))}] ${escapeHTML(l.title)}</option>`;
    });
    html += `</optgroup>`;
  }
  return html;
}

function openReportModalForAgenda(kind, agendaId) {
  if (!isAdminMode()) return;
  const ref = `${kind}:${agendaId}`;
  // If this agenda already has a report, offer editing the latest or creating a new one
  let preset = { agendaRef: ref };
  if (kind === "act") {
    const act = MandorDB.data.activities.find(a => a.id === Number(agendaId));
    if (act) {
      preset.title = act.title;
      preset.short = act.title.slice(0, 22);
      preset.meetingDate = act.date;
      const firstPicId = (act.picEmpIds && act.picEmpIds[0]) || "";
      const picEmp = firstPicId ? MandorDB.getEmployeeById(firstPicId) : null;
      const { picLabel } = getActivityPicInfo(act);
      if (picEmp) {
        preset.reporterEmpId = picEmp.id;
        preset.reporter = picLabel || picEmp.nama;
      } else if (picLabel) {
        preset.reporter = picLabel;
      }
      const srcList = [];
      if (act.nomorNd) srcList.push(`Dasar ND: ${act.nomorNd}`);
      const metaBits = [act.lokasi ? `Lokasi: ${act.lokasi}` : "", act.unitInCharge ? `UIC: ${act.unitInCharge}` : ""].filter(Boolean);
      if (metaBits.length > 0) srcList.push(`Agenda Website (${metaBits.join(" • ")})`);
      preset.sources = srcList;
    }
  } else if (kind === "lead") {
    const lead = MandorDB.data.leadershipAgenda.find(l => l.id === Number(agendaId));
    if (lead) {
      preset.title = lead.title;
      preset.short = lead.title.slice(0, 22);
      preset.meetingDate = lead.date;
      const firstParticipantId = (lead.pesertaEmpIds && lead.pesertaEmpIds[0]) || lead.leaderEmpId || "";
      const emp = firstParticipantId ? MandorDB.getEmployeeById(firstParticipantId) : null;
      if (emp) {
        preset.reporterEmpId = emp.id;
        preset.reporter = emp.nama;
      }
      preset.sources = lead.location ? [`Agenda Pimpinan • ${lead.location}`] : [];
    }
  }
  openReportComposerModal(null, preset);
}

function openReportComposerModal(editRepId = null, preset = null) {
  if (!isAdminMode()) return;
  const existing = editRepId ? MandorDB.getReportById(editRepId) : null;
  const { todayISO } = getNowParts();

  document.getElementById("rep-modal-heading").textContent = existing
    ? `✎ Edit Catatan Rapat #${existing.id}`
    : "📝 Catat Resume / Laporan Hasil Rapat";

  document.getElementById("rep-field-id").value = existing ? existing.id : "";
  const agendaRefVal = existing ? (existing.agendaRef || "") : (preset?.agendaRef || "");
  const agendaSel = document.getElementById("rep-field-agenda-ref");
  if (agendaSel) agendaSel.innerHTML = buildWebsiteAgendaSelectOptions(agendaRefVal);

  document.getElementById("rep-field-title").value = existing ? existing.title : (preset?.title || "");
  document.getElementById("rep-field-short").value = existing ? existing.short : (preset?.short || "");
  document.getElementById("rep-field-domain").value = existing ? existing.domain : "operasional";
  document.getElementById("rep-field-status").value = existing ? existing.status : "resume-diterima";
  document.getElementById("rep-field-meeting-date").value = existing ? existing.meetingDate : (preset?.meetingDate || todayISO);
  document.getElementById("rep-field-report-date").value = existing ? (existing.reportDate || todayISO) : todayISO;

  const repEmpId = existing ? (existing.reporterEmpId || "") : (preset?.reporterEmpId || "");
  const repEmpSel = document.getElementById("rep-field-reporter-emp");
  if (repEmpSel) {
    repEmpSel.innerHTML = buildEmployeeSelectOptions("— Pilih Pegawai Pelapor (Opsional) —", [], repEmpId);
  }
  document.getElementById("rep-field-reporter-text").value = existing
    ? existing.reporter
    : (preset?.reporter || "");

  document.getElementById("rep-field-summary").value = existing ? existing.summary : "";
  document.getElementById("rep-field-findings").value = existing ? (existing.findings || []).join("\n") : "";
  document.getElementById("rep-field-issues").value = existing ? (existing.issues || []).join("\n") : "";
  document.getElementById("rep-field-followup").value = existing ? (existing.followup || []).join("\n") : "";
  document.getElementById("rep-field-sources").value = existing
    ? (existing.sources || []).join("\n")
    : (preset?.sources || []).join("\n");
  document.getElementById("rep-field-source-quality").value = existing ? (existing.sourceQuality || "") : "";
  document.getElementById("rep-field-note").value = existing ? (existing.note || "") : "";
  document.getElementById("rep-field-tags").value = existing ? (existing.tags || []).join(", ") : "";

  // Render Theme Checkboxes
  const themeBox = document.getElementById("rep-theme-checkboxes");
  if (themeBox) {
    const themes = MandorDB.data.themes || [];
    themeBox.innerHTML = themes.map((t) => {
      const checked = existing && (t.members || []).includes(existing.id) ? "checked" : "";
      return `
        <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-[#FEF9C3]/60 cursor-pointer text-[11px] font-bold text-[#0C234B]">
          <input type="checkbox" name="rep-theme-cb" value="${escapeHTML(t.id)}" ${checked} class="accent-[#0C234B]" />
          <span>${escapeHTML(t.id)} · ${escapeHTML(t.short)}</span>
        </label>
      `;
    }).join("");
  }

  document.getElementById("rep-inline-links-box").innerHTML = "";
  refreshSmartLinkSuggestions();

  showModal("modal-report");
}

function addInlineLinkRow(prefillTargetId = "", prefillLabel = "") {
  const box = document.getElementById("rep-inline-links-box");
  if (!box) return;
  const curRepId = document.getElementById("rep-field-id").value;
  const reports = [...(MandorDB.data.reports || [])]
    .filter(r => r.id !== curRepId)
    .sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0));

  const row = document.createElement("div");
  row.className = "rep-inline-link-item p-3 rounded-xl bg-white border border-[#93C5FD] space-y-2 text-xs";
  row.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <span class="font-extrabold text-[#1E3A8A]">🔗 Kaitan Antarrapat Baru</span>
      <button type="button" onclick="this.closest('.rep-inline-link-item').remove()" class="text-rose-600 font-extrabold hover:underline">Hapus Baris ✕</button>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <select data-il-target class="border border-slate-300 rounded-lg px-2.5 py-1.5 font-bold text-[#0C234B]">
        <option value="">— Pilih Rapat Terkait —</option>
        ${reports.map(r => `<option value="${escapeHTML(r.id)}" ${r.id === prefillTargetId ? "selected" : ""}>#${escapeHTML(r.id)} · ${escapeHTML(r.short || r.title.slice(0, 24))}</option>`).join("")}
      </select>
      <select data-il-kind class="border border-slate-300 rounded-lg px-2.5 py-1.5 font-bold text-[#0C234B]">
        <option value="lanjutan">Lanjutan Langsung</option>
        <option value="irisan" selected>Irisan Substansi</option>
        <option value="analitis">Sintesis Analitis</option>
        <option value="hipotesis">Hipotesis Awal</option>
      </select>
      <select data-il-strength class="border border-slate-300 rounded-lg px-2.5 py-1.5 font-bold text-[#0C234B]">
        <option value="3">Strength 3 (Kuat)</option>
        <option value="2" selected>Strength 2 (Sedang)</option>
        <option value="1">Strength 1 (Hipotesis)</option>
      </select>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
      <input type="text" data-il-label value="${escapeHTML(prefillLabel)}" placeholder="Judul singkat kaitan..." class="border border-slate-300 rounded-lg px-2.5 py-1.5 font-semibold" />
      <input type="text" data-il-why placeholder="Dasar hubungan (mengapa kedua rapat ini terkait)..." class="border border-slate-300 rounded-lg px-2.5 py-1.5" />
    </div>
  `;
  box.appendChild(row);
}

function refreshSmartLinkSuggestions() {
  const sugBox = document.getElementById("rep-smart-suggestions");
  if (!sugBox) return;
  const curId = document.getElementById("rep-field-id")?.value || "";
  const rawText = [
    document.getElementById("rep-field-title")?.value || "",
    document.getElementById("rep-field-tags")?.value || "",
    document.getElementById("rep-field-summary")?.value || ""
  ].join(" ").toLowerCase();

  const tokens = [...new Set(rawText.split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !["dan", "yang", "untuk", "rapat", "pembahasan", "dengan", "pada", "dari", "atas", "tahun", "2026", "2027"].includes(w)))];
  if (tokens.length === 0) {
    sugBox.classList.add("hidden");
    return;
  }

  const scored = (MandorDB.data.reports || [])
    .filter(r => r.id !== curId)
    .map((r) => {
      const targetStr = `${r.title} ${(r.tags || []).join(" ")} ${r.short}`.toLowerCase();
      const hits = tokens.filter(tk => targetStr.includes(tk));
      return { rep: r, score: hits.length, hits };
    })
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  if (scored.length === 0) {
    sugBox.classList.add("hidden");
    return;
  }

  sugBox.classList.remove("hidden");
  sugBox.innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5 pt-1">
      <span class="text-[11px] font-extrabold text-[#1E3A8A]">💡 Saran Kaitan Otomatis:</span>
      ${scored.map(s => `
        <button type="button" onclick="addInlineLinkRow('${escapeHTML(s.rep.id)}', 'Irisan: ${escapeHTML(s.hits.slice(0, 2).join(", "))}')"
          class="px-2.5 py-0.5 rounded-full bg-white hover:bg-[#FACC15] border border-[#93C5FD] text-[#0C234B] text-[11px] font-bold transition">
          + Tautkan #${escapeHTML(s.rep.id)} (${escapeHTML(s.rep.short)})
        </button>
      `).join("")}
    </div>
  `;
}

// =========================================================
// KNOWLEDGE LINKAGE GRAPH ENGINE (SVG + 4-STATE INSPECTOR)
// =========================================================

function initGraphNodeCoordinates() {
  const centers = {
    regulasi: [255, 255],
    data: [725, 250],
    operasional: [475, 470],
    kapasitas: [695, 520],
    kompetensi: [695, 520],
    lainnya: [510, 315]
  };
  const customPos = MandorDB.data.customGraphPositions || {};
  const seedPos = typeof WPS_INITIAL_POSITIONS !== "undefined" ? WPS_INITIAL_POSITIONS : {};

  const groups = {};
  (MandorDB.data.reports || []).forEach((r) => {
    const dom = r.domain || "lainnya";
    if (!groups[dom]) groups[dom] = [];
    groups[dom].push(r);
  });

  Object.entries(groups).forEach(([dom, arr]) => {
    const [cx, cy] = centers[dom] || centers.lainnya;
    arr.forEach((r, i) => {
      if (graphNodes[r.id]) return;
      if (customPos[r.id]) {
        graphNodes[r.id] = { ...customPos[r.id] };
        return;
      }
      if (seedPos[r.id]) {
        graphNodes[r.id] = { ...seedPos[r.id] };
        return;
      }
      const angle = (Math.PI * 2 * i) / Math.max(1, arr.length);
      const radius = 85 + Math.min(arr.length, 15) * 9;
      graphNodes[r.id] = {
        x: Math.max(65, Math.min(935, cx + radius * Math.cos(angle))),
        y: Math.max(55, Math.min(595, cy + radius * 0.72 * Math.sin(angle)))
      };
    });
  });
}

function getVisibleGraphLinks() {
  const validIds = new Set((MandorDB.data.reports || []).map(r => r.id));
  return (MandorDB.data.links || []).filter(
    l => l.strength >= graphEdgeThreshold && validIds.has(l.a) && validIds.has(l.b)
  );
}

function renderLinkageGraph() {
  const btnRep = document.getElementById("btn-gmode-reports");
  const btnThm = document.getElementById("btn-gmode-themes");
  const repControls = document.getElementById("graph-reports-controls");
  const thmControls = document.getElementById("graph-themes-controls");
  const themeSel = document.getElementById("graph-theme-select");
  const statsChip = document.getElementById("graph-stats-chip");

  if (btnRep && btnThm) {
    const isRep = graphMode === "reports";
    btnRep.className = isRep
      ? "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-[#FACC15] text-[#0C234B] transition"
      : "px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white/85 hover:text-white transition";
    btnThm.className = !isRep
      ? "px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-[#FACC15] text-[#0C234B] transition"
      : "px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white/85 hover:text-white transition";

    if (repControls) repControls.classList.toggle("hidden", !isRep);
    if (thmControls) {
      thmControls.classList.toggle("hidden", isRep);
      thmControls.classList.toggle("flex", !isRep);
    }
  }

  const themes = MandorDB.data.themes || [];
  if (themeSel && themes.length > 0) {
    if (!themes.some(t => t.id === graphThemeId)) graphThemeId = themes[0].id;
    themeSel.innerHTML = themes.map(t => `
      <option value="${escapeHTML(t.id)}" ${t.id === graphThemeId ? "selected" : ""}>
        ${escapeHTML(t.id)} · ${escapeHTML(t.short)} — ${escapeHTML(t.title)} (${(t.members || []).length})
      </option>
    `).join("");
  }

  const threshSel = document.getElementById("graph-edge-threshold");
  if (threshSel) {
    const allL = MandorDB.data.links || [];
    const c3 = allL.filter(x => x.strength === 3).length;
    const c2 = allL.filter(x => x.strength >= 2).length;
    const c1 = allL.length;
    threshSel.innerHTML = `
      <option value="3" ${graphEdgeThreshold === 3 ? "selected" : ""}>Hubungan Kuat (${c3})</option>
      <option value="2" ${graphEdgeThreshold === 2 ? "selected" : ""}>+ Hubungan Sedang (${c2})</option>
      <option value="1" ${graphEdgeThreshold === 1 ? "selected" : ""}>Semua + Hipotesis (${c1})</option>
    `;
  }

  if (statsChip) {
    const rCount = (MandorDB.data.reports || []).length;
    if (graphMode === "reports") {
      statsChip.textContent = `${rCount} Node • ${getVisibleGraphLinks().length} Relasi Tampil`;
    } else {
      const curT = MandorDB.getThemeById(graphThemeId);
      statsChip.textContent = `Tema ${graphThemeId} • ${(curT?.members || []).length} Rapat Terkait`;
    }
  }

  bindGraphSVGInteractions();
  drawLinkageGraphSVG();
  renderGraphInspector();
}

function drawLinkageGraphSVG() {
  const scene = document.getElementById("wps-graph-scene");
  if (!scene) return;
  initGraphNodeCoordinates();

  let svgOut = `<g transform="translate(${graphPan.x.toFixed(2)} ${graphPan.y.toFixed(2)}) scale(${graphZoom.toFixed(3)})">`;

  if (graphMode === "reports") {
    const visibleLinks = getVisibleGraphLinks();
    const selectedRep = MandorDB.getReportById(graphSelectedId);
    const neighborIds = new Set();

    if (selectedRep) {
      visibleLinks.forEach((e) => {
        if (e.a === selectedRep.id) neighborIds.add(e.b);
        if (e.b === selectedRep.id) neighborIds.add(e.a);
      });
    }

    // Draw Edges
    visibleLinks.forEach((e) => {
      const posA = graphNodes[e.a];
      const posB = graphNodes[e.b];
      if (!posA || !posB) return;
      const kMeta = WPS_EDGE_KIND_META[e.kind] || WPS_EDGE_KIND_META.irisan;
      const isHigh = graphSelectedId === e.id || (selectedRep && (e.a === selectedRep.id || e.b === selectedRep.id));
      const isFaded = Boolean((selectedRep && !isHigh) || (graphSelectedId.startsWith("L") && !isHigh));
      const width = isHigh ? 3.2 : e.strength === 3 ? 1.9 : 1.25;
      const opacity = isFaded ? 0.09 : isHigh ? 0.95 : 0.36;

      svgOut += `
        <line x1="${posA.x}" y1="${posA.y}" x2="${posB.x}" y2="${posB.y}"
          stroke="${kMeta.stroke}" stroke-width="${width}" stroke-opacity="${opacity}"
          ${kMeta.dash ? `stroke-dasharray="${kMeta.dash}"` : ""} />
        <line data-graph-edge="${escapeHTML(e.id)}" x1="${posA.x}" y1="${posA.y}" x2="${posB.x}" y2="${posB.y}"
          stroke="transparent" stroke-width="14" style="cursor:pointer" />
      `;
    });

    // Draw Report Nodes
    const q = graphQuery.trim().toLowerCase();
    const selectedEdge = MandorDB.getLinkById(graphSelectedId);

    (MandorDB.data.reports || []).forEach((n) => {
      const pos = graphNodes[n.id];
      if (!pos) return;
      const dMeta = WPS_DOMAIN_META[n.domain] || WPS_DOMAIN_META.lainnya;
      const matchQuery = !q || `${n.id} ${n.title} ${n.short} ${n.reporter} ${(n.tags || []).join(" ")}`.toLowerCase().includes(q);
      const isSelected = graphSelectedId === n.id;
      const isEdgeEndpoint = selectedEdge && (selectedEdge.a === n.id || selectedEdge.b === n.id);
      const isEmph = isSelected || isEdgeEndpoint || (selectedRep && neighborIds.has(n.id));
      const opacity = !matchQuery ? 0.18 : (selectedRep || selectedEdge) && !isEmph ? 0.26 : 0.98;
      const r = isSelected ? 26 : 20;

      svgOut += `
        <g data-graph-node="${escapeHTML(n.id)}" class="wps-node-hit" opacity="${opacity}">
          <circle cx="${pos.x}" cy="${pos.y}" r="${r}" fill="${dMeta.color}28" stroke="${dMeta.color}" stroke-width="${isSelected ? 3.4 : 2.1}" />
          <text x="${pos.x}" y="${pos.y + 4}" text-anchor="middle" class="wps-node-num">${escapeHTML(n.id)}</text>
          <text x="${pos.x}" y="${pos.y + r + 15}" text-anchor="middle" class="wps-node-label">${escapeHTML((n.short || n.title).slice(0, 20))}</text>
        </g>
      `;
    });
  } else {
    // Mode B: Radial Star Topology (Rapat <-> Tema)
    const themes = MandorDB.data.themes || [];
    const theme = MandorDB.getThemeById(graphThemeId) || themes[0];
    if (theme) {
      const cx = 500;
      const cy = 315;
      const members = (theme.members || []).map(id => MandorDB.getReportById(id)).filter(Boolean);

      members.forEach((r, idx) => {
        const angle = (2 * Math.PI * idx) / Math.max(1, members.length) - Math.PI / 2;
        const x = cx + 245 * Math.cos(angle);
        const y = cy + 225 * Math.sin(angle);
        const dMeta = WPS_DOMAIN_META[r.domain] || WPS_DOMAIN_META.lainnya;
        const isSel = graphSelectedId === r.id;

        svgOut += `
          <line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#55bec2" stroke-width="${isSel ? 3 : 1.9}" stroke-opacity="${isSel ? 0.9 : 0.48}" />
          <g data-graph-node="${escapeHTML(r.id)}" class="wps-node-hit">
            <circle cx="${x}" cy="${y}" r="${isSel ? 27 : 22}" fill="#142942" stroke="${dMeta.color}" stroke-width="${isSel ? 3.4 : 2.2}" />
            <text x="${x}" y="${y + 4}" text-anchor="middle" class="wps-node-num">${escapeHTML(r.id)}</text>
            <text x="${x}" y="${y + 39}" text-anchor="middle" class="wps-node-label">${escapeHTML((r.short || r.title).slice(0, 22))}</text>
          </g>
        `;
      });

      svgOut += `
        <g data-graph-node="${escapeHTML(theme.id)}" class="wps-node-hit">
          <circle cx="${cx}" cy="${cy}" r="72" fill="#423315" stroke="#FACC15" stroke-width="3.2" />
          <text x="${cx}" y="${cy - 6}" text-anchor="middle" class="wps-node-num" style="font-size:13px; fill:#FDE047">${escapeHTML(theme.id)}</text>
          <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="wps-node-num" style="font-size:16px">${escapeHTML(theme.short.slice(0, 14))}</text>
        </g>
      `;
    }
  }

  svgOut += `</g>`;
  scene.innerHTML = svgOut;
}

function selectGraphEntity(entityId) {
  graphSelectedId = String(entityId || "");
  drawLinkageGraphSVG();
  renderGraphInspector();
}

function renderGraphInspector() {
  const box = document.getElementById("wps-graph-inspector");
  if (!box) return;
  const admin = isAdminMode();

  const rep = MandorDB.getReportById(graphSelectedId);
  const edge = MandorDB.getLinkById(graphSelectedId);
  const theme = graphSelectedId.startsWith("T") ? MandorDB.getThemeById(graphSelectedId) : null;

  // STATE 1: Selected Report Node
  if (rep) {
    const dMeta = WPS_DOMAIN_META[rep.domain] || WPS_DOMAIN_META.lainnya;
    const sMeta = WPS_STATUS_META[rep.status] || WPS_STATUS_META["notula-diterima"];
    const incLinks = (MandorDB.data.links || []).filter(l => l.a === rep.id || l.b === rep.id);
    const emp = rep.reporterEmpId ? MandorDB.getEmployeeById(rep.reporterEmpId) : null;

    box.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="px-2.5 py-0.5 rounded-lg bg-[#0C234B] text-[#FACC15] font-mono text-xs font-extrabold">NODE #${escapeHTML(rep.id)}</span>
          <span class="px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${dMeta.badgeCls}">${escapeHTML(dMeta.short)}</span>
        </div>
        <h3 class="text-base font-extrabold text-[#0C234B] leading-snug">${escapeHTML(rep.title)}</h3>
        <div class="text-xs text-[#64748B] font-medium">
          ${escapeHTML(formatMeetingDateDisplay(rep.meetingDate))} • <strong class="text-[#152852]">${escapeHTML(emp ? emp.nama : rep.reporter)}</strong>
        </div>
        <div><span class="px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${sMeta.cls}">${escapeHTML(sMeta.label)}</span></div>

        ${rep.note ? `<div class="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">⚠️ ${escapeHTML(rep.note)}</div>` : ""}

        <p class="text-xs text-slate-700 leading-relaxed">${escapeHTML(rep.summary)}</p>

        <div class="pt-2 border-t border-slate-200">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] mb-1.5">Relasi Terhubung (${incLinks.length})</div>
          <div class="space-y-1.5 max-h-44 overflow-y-auto custom-scroll pr-1">
            ${incLinks.slice(0, 8).map(l => {
              const otherId = l.a === rep.id ? l.b : l.a;
              return `
                <button type="button" onclick="selectGraphEntity('${escapeHTML(l.id)}')"
                  class="w-full text-left p-2 rounded-xl bg-slate-50 hover:bg-[#EEF2FF] border border-slate-200 text-xs transition">
                  <div class="font-mono font-extrabold text-[#0C234B]">#${escapeHTML(rep.id)} ↔ #${escapeHTML(otherId)} <span class="text-[10px] text-[#1D4ED8]">(${escapeHTML(l.kind)} · S${l.strength})</span></div>
                  <div class="text-[11px] text-slate-600 truncate">${escapeHTML(l.label)}</div>
                </button>
              `;
            }).join("") || `<div class="text-xs text-slate-400 italic">Belum ada relasi.</div>`}
          </div>
        </div>

        <div class="pt-2 flex flex-col gap-2">
          <button type="button" onclick="openReportInHistory('${escapeHTML(rep.id)}')"
            class="w-full py-2 rounded-xl bg-[#0C234B] hover:bg-[#1E3A7A] text-[#FACC15] text-xs font-extrabold transition">
            📖 Buka Catatan Lengkap →
          </button>
          ${admin ? `
            <button type="button" onclick="openLinkModal(null, '${escapeHTML(rep.id)}')"
              class="w-full py-2 rounded-xl bg-[#EEF2FF] hover:bg-[#DBEAFE] text-[#1E3A8A] text-xs font-extrabold transition">
              🔗 + Tambah Relasi dari #${escapeHTML(rep.id)}
            </button>
          ` : ""}
        </div>
      </div>
    `;
    return;
  }

  // STATE 2: Selected Edge / Relationship (Surfaces why + value + caution!)
  if (edge) {
    const kMeta = WPS_EDGE_KIND_META[edge.kind] || WPS_EDGE_KIND_META.irisan;
    const repA = MandorDB.getReportById(edge.a);
    const repB = MandorDB.getReportById(edge.b);

    box.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="px-2.5 py-0.5 rounded-lg bg-[#0C234B] text-[#FACC15] font-mono text-xs font-extrabold">RELASI ${escapeHTML(edge.id)}</span>
          <span class="px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${kMeta.badge}">
            ${escapeHTML(kMeta.label)} • S${edge.strength}
          </span>
        </div>

        <h3 class="text-base font-extrabold text-[#0C234B] leading-snug">${escapeHTML(edge.label)}</h3>

        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="selectGraphEntity('${escapeHTML(edge.a)}')"
            class="p-2 rounded-xl bg-slate-50 hover:bg-[#EEF2FF] border border-slate-200 text-left transition">
            <div class="font-mono text-xs font-extrabold text-[#0C234B]">#${escapeHTML(edge.a)}</div>
            <div class="text-[11px] text-slate-600 truncate">${escapeHTML(repA ? repA.short : "")}</div>
          </button>
          <button type="button" onclick="selectGraphEntity('${escapeHTML(edge.b)}')"
            class="p-2 rounded-xl bg-slate-50 hover:bg-[#EEF2FF] border border-slate-200 text-left transition">
            <div class="font-mono text-xs font-extrabold text-[#0C234B]">#${escapeHTML(edge.b)}</div>
            <div class="text-[11px] text-slate-600 truncate">${escapeHTML(repB ? repB.short : "")}</div>
          </button>
        </div>

        <div class="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-1">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#0C234B]">📌 Dasar Hubungan (Evidentiary Basis)</div>
          <p class="text-xs text-slate-700 leading-relaxed">${escapeHTML(edge.why)}</p>
        </div>

        ${edge.value ? `
          <div class="rounded-xl bg-emerald-50/70 border border-emerald-200 p-3 space-y-1">
            <div class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-900">💡 Nilai Guna Operasional</div>
            <p class="text-xs text-emerald-950 leading-relaxed">${escapeHTML(edge.value)}</p>
          </div>
        ` : ""}

        <div class="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-amber-900">⚠️ Batasan Interpretasi (Guardrail)</div>
          <p class="text-xs text-amber-950 leading-relaxed">${escapeHTML(edge.caution)}</p>
        </div>

        ${admin ? `
          <div class="flex items-center gap-2 pt-2">
            <button type="button" onclick="openLinkModal('${escapeHTML(edge.id)}')"
              class="flex-1 py-2 rounded-xl bg-amber-100 hover:bg-[#FACC15] text-[#0C234B] text-xs font-extrabold transition">
              ✎ Edit Relasi
            </button>
            <button type="button" onclick="confirmDeleteLink('${escapeHTML(edge.id)}', this)"
              class="px-3.5 py-2 rounded-xl bg-rose-100 hover:bg-rose-500 hover:text-white text-rose-700 text-xs font-extrabold transition">
              🗑 Hapus
            </button>
          </div>
        ` : ""}
      </div>
    `;
    return;
  }

  // STATE 3: Selected Theme Hub
  if (theme) {
    const members = (theme.members || []).map(id => MandorDB.getReportById(id)).filter(Boolean);
    box.innerHTML = `
      <div class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <span class="px-2.5 py-0.5 rounded-lg bg-[#0C234B] text-[#FACC15] font-mono text-xs font-extrabold">TEMA ${escapeHTML(theme.id)}</span>
          ${admin ? `<button type="button" onclick="openThemeModal('${escapeHTML(theme.id)}')" class="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-[#FACC15] text-[#0C234B] text-xs font-extrabold">✎ Edit Tema</button>` : ""}
        </div>
        <h3 class="text-base font-extrabold text-[#0C234B] leading-snug">${escapeHTML(theme.title)}</h3>
        <p class="text-xs text-slate-700 leading-relaxed">${escapeHTML(theme.description)}</p>

        <div class="pt-2 border-t border-slate-200">
          <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] mb-2">Anggota Catatan Rapat (${members.length})</div>
          <div class="space-y-1.5">
            ${members.map(m => `
              <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 hover:bg-[#EEF2FF] border border-slate-200">
                <button type="button" onclick="selectGraphEntity('${escapeHTML(m.id)}')" class="text-left min-w-0 flex-1">
                  <div class="font-mono text-xs font-extrabold text-[#0C234B]">#${escapeHTML(m.id)} · ${escapeHTML(m.short)}</div>
                  <div class="text-[11px] text-slate-500 truncate">${escapeHTML(m.title)}</div>
                </button>
                <button type="button" onclick="openReportInHistory('${escapeHTML(m.id)}')" title="Buka di Riwayat Rapat"
                  class="px-2 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-extrabold text-[#0C234B] hover:bg-[#FACC15]">
                  ↗
                </button>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
    return;
  }

  // STATE 4: Default Reading Guide & Hub Shortcuts
  box.innerHTML = `
    <div class="space-y-3.5">
      <div>
        <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#1D4ED8]">Panduan Baca Graph</div>
        <h3 class="text-base font-extrabold text-[#0C234B] mt-0.5">Institutional Knowledge Graph</h3>
        <p class="text-xs text-slate-600 mt-1 leading-relaxed">
          Klik <strong>lingkaran node (#ID)</strong> untuk melihat ringkasan hasil rapat, atau klik <strong>garis penghubung</strong> untuk memeriksa dasar bukti, nilai guna, dan batasan interpretasinya.
        </p>
      </div>

      <div class="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-1.5 text-xs">
        <div class="font-extrabold text-[#0C234B]">Semantik Garis Relasi:</div>
        <div class="flex items-center gap-2"><span class="w-6 h-0.5 bg-[#ebc465] inline-block"></span><span><strong>Lanjutan:</strong> kelanjutan forum langsung</span></div>
        <div class="flex items-center gap-2"><span class="w-6 h-0.5 bg-[#5ebfc4] inline-block"></span><span><strong>Irisan:</strong> objek data/regulasi beririsan</span></div>
        <div class="flex items-center gap-2"><span class="w-6 border-t-2 border-dashed border-[#7a95b8] inline-block"></span><span><strong>Analitis:</strong> sintesis pengawasan lintas isu</span></div>
        <div class="flex items-center gap-2"><span class="w-6 border-t-2 border-dotted border-[#d4b475] inline-block"></span><span><strong>Hipotesis:</strong> indikasi awal (perlu uji)</span></div>
      </div>

      <div>
        <div class="text-[10px] font-extrabold uppercase tracking-wider text-[#64748B] mb-1.5">Sorotan Node Hub Utama</div>
        <div class="space-y-1.5">
          ${["010", "016", "020", "033"].map(id => {
            const r = MandorDB.getReportById(id);
            if (!r) return "";
            return `
              <button type="button" onclick="selectGraphEntity('${id}')"
                class="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-[#EEF2FF] border border-slate-200 transition">
                <div class="font-mono text-xs font-extrabold text-[#0C234B]">#${id} · ${escapeHTML(r.short)}</div>
                <div class="text-[11px] text-slate-600 line-clamp-1">${escapeHTML(r.title)}</div>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    </div>
  `;
}

function bindGraphSVGInteractions() {
  if (graphPointerBound) return;
  const svg = document.getElementById("wps-graph-svg");
  if (!svg) return;
  graphPointerBound = true;

  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    graphZoom = Math.min(2.3, Math.max(0.55, graphZoom * (e.deltaY > 0 ? 0.91 : 1.09)));
    drawLinkageGraphSVG();
  }, { passive: false });

  svg.addEventListener("pointerdown", (e) => {
    const edgeEl = e.target.closest("[data-graph-edge]");
    if (edgeEl) {
      selectGraphEntity(edgeEl.getAttribute("data-graph-edge"));
      return;
    }
    const nodeEl = e.target.closest("[data-graph-node]");
    const nodeId = nodeEl ? nodeEl.getAttribute("data-graph-node") : "";
    const start = { x: e.clientX, y: e.clientY };
    const orig = (nodeId && graphMode === "reports" && graphNodes[nodeId])
      ? { ...graphNodes[nodeId] }
      : { ...graphPan };
    graphDrag = { id: nodeId, start, orig, moved: false };
    try { svg.setPointerCapture(e.pointerId); } catch (err) {}
  });

  svg.addEventListener("pointermove", (e) => {
    if (!graphDrag) return;
    const rect = svg.getBoundingClientRect();
    const dx = (e.clientX - graphDrag.start.x) * (1000 / Math.max(1, rect.width));
    const dy = (e.clientY - graphDrag.start.y) * (650 / Math.max(1, rect.height));
    if (Math.hypot(dx, dy) > 4) graphDrag.moved = true;

    if (graphDrag.id && graphMode === "reports" && graphNodes[graphDrag.id]) {
      graphNodes[graphDrag.id] = {
        x: graphDrag.orig.x + dx / graphZoom,
        y: graphDrag.orig.y + dy / graphZoom
      };
    } else if (!graphDrag.id || graphMode === "themes") {
      graphPan = { x: graphDrag.orig.x + dx, y: graphDrag.orig.y + dy };
    }
    if (graphDrag.moved) drawLinkageGraphSVG();
  });

  svg.addEventListener("pointerup", (e) => {
    if (graphDrag) {
      if (!graphDrag.moved && graphDrag.id) {
        selectGraphEntity(graphDrag.id);
      } else if (graphDrag.moved && graphDrag.id && graphMode === "reports" && isAdminMode() && graphNodes[graphDrag.id]) {
        const p = graphNodes[graphDrag.id];
        MandorDB.saveGraphNodePosition(graphDrag.id, p.x, p.y);
      }
    }
    graphDrag = null;
    try {
      if (svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
    } catch (err) {}
  });

  svg.addEventListener("pointercancel", () => {
    graphDrag = null;
  });
}

// =========================================================
// ADMIN MODALS FOR GRAPH LINKS & STRATEGIC THEMES
// =========================================================

function openLinkModal(editLinkId = null, prefillA = "") {
  if (!isAdminMode()) return;
  const lnk = editLinkId ? MandorDB.getLinkById(editLinkId) : null;
  const reports = [...(MandorDB.data.reports || [])].sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0));

  document.getElementById("lnk-modal-heading").textContent = lnk
    ? `✎ Edit Relasi ${lnk.id}`
    : "🔗 Tambah Relasi Antarrapat";

  document.getElementById("lnk-field-id").value = lnk ? lnk.id : "";
  const buildRepOpts = (selId) =>
    reports.map(r => `<option value="${escapeHTML(r.id)}" ${r.id === selId ? "selected" : ""}>#${escapeHTML(r.id)} · ${escapeHTML(r.short || r.title.slice(0, 25))}</option>`).join("");

  const defA = lnk ? lnk.a : (prefillA || (reports[0]?.id || ""));
  const defB = lnk ? lnk.b : ((reports.find(r => r.id !== defA)?.id) || "");

  document.getElementById("lnk-field-a").innerHTML = buildRepOpts(defA);
  document.getElementById("lnk-field-b").innerHTML = buildRepOpts(defB);
  document.getElementById("lnk-field-kind").value = lnk ? lnk.kind : "irisan";
  document.getElementById("lnk-field-strength").value = lnk ? String(lnk.strength) : "2";
  document.getElementById("lnk-field-label").value = lnk ? lnk.label : "";
  document.getElementById("lnk-field-why").value = lnk ? lnk.why : "";
  document.getElementById("lnk-field-value").value = lnk ? (lnk.value || "") : "";
  document.getElementById("lnk-field-caution").value = lnk
    ? lnk.caution
    : "Jenis hubungan didasarkan pada pembacaan sumber dan sintesis; tidak otomatis membuktikan kelanjutan mandat resmi.";

  showModal("modal-graph-link");
}

function confirmDeleteLink(linkId, btnEl = null) {
  if (!isAdminMode()) return;
  const lnk = MandorDB.getLinkById(linkId);
  if (!lnk) return;
  const token = `lnk:${linkId}`;
  if (armedDeleteToken !== token) {
    armedDeleteToken = token;
    if (btnEl) btnEl.textContent = "Klik lagi u/ Hapus";
    clearTimeout(armedDeleteTimer);
    armedDeleteTimer = setTimeout(() => {
      armedDeleteToken = "";
      if (btnEl) btnEl.textContent = "🗑 Hapus";
    }, 3000);
    return;
  }
  clearTimeout(armedDeleteTimer);
  armedDeleteToken = "";
  MandorDB.deleteLink(linkId);
  if (graphSelectedId === linkId) graphSelectedId = "";
  renderAll();
}

function openThemeModal(editThemeId = null) {
  if (!isAdminMode()) return;
  const thm = editThemeId ? MandorDB.getThemeById(editThemeId) : null;
  const reports = [...(MandorDB.data.reports || [])].sort((a, b) => (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0));

  document.getElementById("thm-modal-heading").textContent = thm
    ? `✎ Edit Tema ${thm.id}`
    : "🏷️ Tambah Tema Strategis Baru";

  document.getElementById("thm-field-id").value = thm ? thm.id : "";
  document.getElementById("thm-field-title").value = thm ? thm.title : "";
  document.getElementById("thm-field-short").value = thm ? thm.short : "";
  document.getElementById("thm-field-desc").value = thm ? thm.description : "";

  const memSet = new Set(thm ? (thm.members || []) : []);
  document.getElementById("thm-members-checkboxes").innerHTML = reports.map(r => `
    <label class="flex items-center gap-2 p-1.5 rounded-lg hover:bg-white cursor-pointer">
      <input type="checkbox" name="thm-member-cb" value="${escapeHTML(r.id)}" ${memSet.has(r.id) ? "checked" : ""} class="accent-[#0C234B]" />
      <span class="font-mono font-extrabold text-[#0C234B]">#${escapeHTML(r.id)}</span>
      <span class="text-slate-700 truncate">${escapeHTML(r.title)}</span>
    </label>
  `).join("");

  const delBtn = document.getElementById("btn-delete-theme");
  if (delBtn) {
    if (thm) {
      delBtn.classList.remove("hidden");
      delBtn.onclick = () => {
        if (confirm(`Hapus Tema ${thm.id} (${thm.title})? Catatan rapat di dalamnya tidak ikut terhapus.`)) {
          MandorDB.deleteTheme(thm.id);
          closeModal("modal-graph-theme");
          renderAll();
        }
      };
    } else {
      delBtn.classList.add("hidden");
    }
  }

  showModal("modal-graph-theme");
}

function initMeetingIntelligenceBindings() {
  // Riwayat Rapat Filter Bindings
  document.getElementById("rep-search-input")?.addEventListener("input", (e) => {
    repSearchQuery = e.target.value;
    renderMeetingHistory();
  });
  document.getElementById("rep-domain-filter")?.addEventListener("change", (e) => {
    repDomainFilter = e.target.value;
    renderMeetingHistory();
  });
  document.getElementById("rep-status-filter")?.addEventListener("change", (e) => {
    repStatusFilter = e.target.value;
    renderMeetingHistory();
  });

  // Graph Toolbar Bindings
  document.getElementById("btn-gmode-reports")?.addEventListener("click", () => {
    graphMode = "reports";
    graphSelectedId = "";
    renderLinkageGraph();
  });
  document.getElementById("btn-gmode-themes")?.addEventListener("click", () => {
    graphMode = "themes";
    graphSelectedId = graphThemeId;
    renderLinkageGraph();
  });
  document.getElementById("graph-edge-threshold")?.addEventListener("change", (e) => {
    graphEdgeThreshold = Number(e.target.value) || 3;
    renderLinkageGraph();
  });
  document.getElementById("graph-search-input")?.addEventListener("input", (e) => {
    graphQuery = e.target.value;
    drawLinkageGraphSVG();
  });
  document.getElementById("graph-theme-select")?.addEventListener("change", (e) => {
    graphThemeId = e.target.value;
    graphSelectedId = graphThemeId;
    renderLinkageGraph();
  });
  document.getElementById("btn-graph-reset")?.addEventListener("click", () => {
    graphNodes = {};
    graphZoom = 1;
    graphPan = { x: 0, y: 0 };
    if (isAdminMode()) MandorDB.resetGraphNodePositions();
    drawLinkageGraphSVG();
  });

  if (!isAdminMode()) return;

  // Summary Composer Form Bindings
  document.getElementById("rep-field-agenda-ref")?.addEventListener("change", (e) => {
    const ref = e.target.value;
    const titleInp = document.getElementById("rep-field-title");
    const shortInp = document.getElementById("rep-field-short");
    const dateInp = document.getElementById("rep-field-meeting-date");
    if (ref.startsWith("act:")) {
      const act = MandorDB.data.activities.find(a => a.id === Number(ref.slice(4)));
      if (act) {
        if (!titleInp.value.trim()) titleInp.value = act.title;
        if (!shortInp.value.trim()) shortInp.value = act.title.slice(0, 22);
        dateInp.value = act.date;
      }
    } else if (ref.startsWith("lead:")) {
      const lead = MandorDB.data.leadershipAgenda.find(l => l.id === Number(ref.slice(5)));
      if (lead) {
        if (!titleInp.value.trim()) titleInp.value = lead.title;
        if (!shortInp.value.trim()) shortInp.value = lead.title.slice(0, 22);
        dateInp.value = lead.date;
      }
    }
    refreshSmartLinkSuggestions();
  });

  document.getElementById("rep-field-title")?.addEventListener("input", (e) => {
    const shortInp = document.getElementById("rep-field-short");
    if (shortInp && (!shortInp.value || shortInp.dataset.autoShort === "1")) {
      shortInp.value = e.target.value.trim().slice(0, 22);
      shortInp.dataset.autoShort = "1";
    }
    refreshSmartLinkSuggestions();
  });
  document.getElementById("rep-field-short")?.addEventListener("input", (e) => {
    e.target.dataset.autoShort = "0";
  });
  document.getElementById("rep-field-tags")?.addEventListener("input", refreshSmartLinkSuggestions);
  document.getElementById("rep-field-summary")?.addEventListener("blur", refreshSmartLinkSuggestions);

  document.getElementById("rep-field-date-picker")?.addEventListener("change", (e) => {
    if (e.target.value) {
      document.getElementById("rep-field-meeting-date").value = e.target.value;
    }
  });

  document.getElementById("rep-field-reporter-emp")?.addEventListener("change", (e) => {
    const emp = MandorDB.getEmployeeById(e.target.value);
    if (emp) {
      document.getElementById("rep-field-reporter-text").value = emp.nama;
    }
  });

  document.getElementById("btn-add-inline-link-row")?.addEventListener("click", () => addInlineLinkRow());

  document.getElementById("form-report")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const editId = document.getElementById("rep-field-id").value.trim();
    const empId = document.getElementById("rep-field-reporter-emp").value;
    const emp = empId ? MandorDB.getEmployeeById(empId) : null;
    const reporterText = document.getElementById("rep-field-reporter-text").value.trim() || (emp ? emp.nama : "Belum tercatat");

    const selectedThemes = Array.from(document.querySelectorAll('input[name="rep-theme-cb"]:checked')).map(cb => cb.value);
    const inlineLinks = Array.from(document.querySelectorAll(".rep-inline-link-item"))
      .map((row) => ({
        targetId: row.querySelector("[data-il-target]")?.value || "",
        kind: row.querySelector("[data-il-kind]")?.value || "irisan",
        strength: Number(row.querySelector("[data-il-strength]")?.value) || 2,
        label: row.querySelector("[data-il-label]")?.value.trim() || "",
        why: row.querySelector("[data-il-why]")?.value.trim() || ""
      }))
      .filter(x => x.targetId);

    const payload = {
      agendaRef: document.getElementById("rep-field-agenda-ref").value,
      title: document.getElementById("rep-field-title").value.trim(),
      short: document.getElementById("rep-field-short").value.trim(),
      domain: document.getElementById("rep-field-domain").value,
      status: document.getElementById("rep-field-status").value,
      meetingDate: document.getElementById("rep-field-meeting-date").value.trim(),
      reportDate: document.getElementById("rep-field-report-date").value,
      reporterEmpId: empId,
      reporter: reporterText,
      summary: document.getElementById("rep-field-summary").value.trim(),
      findings: document.getElementById("rep-field-findings").value,
      issues: document.getElementById("rep-field-issues").value,
      followup: document.getElementById("rep-field-followup").value,
      sources: document.getElementById("rep-field-sources").value,
      sourceQuality: document.getElementById("rep-field-source-quality").value.trim(),
      note: document.getElementById("rep-field-note").value.trim(),
      tags: document.getElementById("rep-field-tags").value
    };

    let saved;
    if (editId) {
      saved = MandorDB.updateReport(editId, payload, selectedThemes, inlineLinks);
    } else {
      saved = MandorDB.addReport(payload, selectedThemes, inlineLinks);
    }

    graphNodes = {};
    closeModal("modal-report");
    if (saved) {
      switchMainView("riwayat", { reportId: saved.id });
    } else {
      renderAll();
    }
  });

  // Graph Link Modal Submit
  document.getElementById("form-graph-link")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("lnk-field-id").value.trim();
    const a = document.getElementById("lnk-field-a").value;
    const b = document.getElementById("lnk-field-b").value;
    if (a === b) {
      alert("Catatan Rapat A dan B tidak boleh sama.");
      return;
    }
    const payload = {
      a,
      b,
      kind: document.getElementById("lnk-field-kind").value,
      strength: Number(document.getElementById("lnk-field-strength").value) || 2,
      label: document.getElementById("lnk-field-label").value.trim(),
      why: document.getElementById("lnk-field-why").value.trim(),
      value: document.getElementById("lnk-field-value").value.trim(),
      caution: document.getElementById("lnk-field-caution").value.trim()
    };

    let saved;
    if (id) saved = MandorDB.updateLink(id, payload);
    else saved = MandorDB.addLink(payload);

    closeModal("modal-graph-link");
    if (saved && currentView === "graph") {
      graphSelectedId = saved.id;
    }
    renderAll();
  });

  // Graph Theme Modal Submit
  document.getElementById("form-graph-theme")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = document.getElementById("thm-field-id").value.trim();
    const members = Array.from(document.querySelectorAll('input[name="thm-member-cb"]:checked')).map(cb => cb.value);
    const saved = MandorDB.saveTheme({
      id: id || undefined,
      title: document.getElementById("thm-field-title").value.trim(),
      short: document.getElementById("thm-field-short").value.trim(),
      description: document.getElementById("thm-field-desc").value.trim(),
      members
    });
    closeModal("modal-graph-theme");
    if (saved) {
      graphThemeId = saved.id;
      if (currentView === "graph") {
        graphMode = "themes";
        graphSelectedId = saved.id;
      }
    }
    renderAll();
  });
}
