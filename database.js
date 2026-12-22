/**
 * database.js
 * Lapisan Database Lokal (LocalStorage + SafeStorage Fallback + Live BroadcastChannel Sync)
 * untuk Dashboard SUPAWPS DJP & WPS Meeting Intelligence (Riwayat Rapat, Catat Resume, Linkage Graph).
 */

const LEGACY_PLAINTEXT_DB_KEY = "DASHBOARD_MANDOR_DJP_DB_V1";
const DB_STORAGE_KEY = "DASHBOARD_MANDOR_DJP_ENC_DB_V2";
const VAULT_SESSION_KEY = "SUPAWPS_VAULT_SESSION_V1";
const VAULT_TRUSTED_KEY = "SUPAWPS_VAULT_TRUSTED_V1";
const DB_SYNC_CHANNEL_NAME = "DASHBOARD_MANDOR_DJP_SYNC";
const CURRENT_ROSTER_VERSION = 2;
const CURRENT_INTEL_VERSION = 1;
const CURRENT_GSHEET_VERSION = 1;

// Purge any legacy plaintext localStorage snapshot immediately
try {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(LEGACY_PLAINTEXT_DB_KEY);
  }
} catch (e) {
  // ignore storage access errors
}

let DEFAULT_GSHEET_ID = "";
let DEFAULT_GSHEET_URL = "";

let DEFAULT_GSHEET_CONFIG = {
  spreadsheetId: "",
  spreadsheetUrl: "",
  appsScriptUrl: "",
  autoSync: true,
  intervalSeconds: 60,
  syncActivities: true,
  syncLeadership: true,
  syncAttendance: true,
  sheetTabActivities: "Agenda Hari Ini",
  sheetTabLeadership: "Agenda Pimpinan",
  sheetTabAttendance: "Daftar Hadir Pegawai",
  lastSyncAt: "",
  lastSyncStatus: "idle",
  lastSyncMessage: "Menunggu pembukaan Vault Terenkripsi"
};

let INITIAL_GSHEET_SNAPSHOT = {
  activities: [],
  leadership: [],
  attendance: []
};

const SafeStorage = {
  mem: {},
  getItem(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return Object.prototype.hasOwnProperty.call(this.mem, k) ? this.mem[k] : null;
    }
  },
  setItem(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {
      this.mem[k] = String(v);
    }
  }
};

const MandorSyncChannel = (() => {
  try {
    return typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(DB_SYNC_CHANNEL_NAME) : null;
  } catch (e) {
    return null;
  }
})();

function getLocalISODate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseHMS(hmsStr, fallbackSeconds = 9 * 3600) {
  if (!hmsStr || typeof hmsStr !== "string") return fallbackSeconds;
  const parts = hmsStr.trim().replace(/\./g, ":").split(":");
  const h = Math.min(23, Math.max(0, parseInt(parts[0], 10) || 0));
  const m = Math.min(59, Math.max(0, parseInt(parts[1], 10) || 0));
  const s = Math.min(59, Math.max(0, parseInt(parts[2], 10) || 0));
  return h * 3600 + m * 60 + s;
}

function secondsToHMS(totalSec) {
  const clamped = Math.min(86399, Math.max(0, Math.round(totalSec)));
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function getInitialsFromName(name) {
  const parts = String(name || "PG").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function makeAvatarSVGDataURI(initials, bgHex = "#152852", fgHex = "#F7C600") {
  const safeInit = String(initials || "PG").slice(0, 2).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" rx="60" fill="${bgHex}"/><circle cx="60" cy="44" r="20" fill="${fgHex}" fill-opacity="0.22"/><path d="M26 106c6-20 22-30 34-30s28 10 34 30" fill="${fgHex}" fill-opacity="0.22"/><text x="60" y="68" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="34" font-weight="800" fill="${fgHex}">${safeInit}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

function makeDefaultEmployeeAvatar(nama, kategori, index = 0) {
  const initials = getInitialsFromName(nama);
  if (kategori === "pimpinan") {
    return makeAvatarSVGDataURI(initials, "#0C234B", "#FACC15");
  }
  if (kategori === "kasi") {
    return makeAvatarSVGDataURI(initials, "#1E3A8A", "#FEF08A");
  }
  const staffPalettes = [
    ["#EEF2FF", "#152852"],
    ["#E0F2FE", "#0C4A6E"],
    ["#FEF3C7", "#92400E"],
    ["#ECFDF5", "#065F46"],
    ["#F3E8FF", "#581C87"],
    ["#FCE7F3", "#831843"]
  ];
  const [bg, fg] = staffPalettes[index % staffPalettes.length];
  return makeAvatarSVGDataURI(initials, bg, fg);
}

/**
 * Dataset Pegawai dihidrasi di memori setelah dekripsi AES-256-GCM Vault berhasil.
 * Tidak ada nama atau NIP pegawai yang disimpan secara plaintext dalam kode sumber.
 */
let RAW_SUPAWPS_ROSTER = [];
let DEFAULT_SAMPLE_EMPLOYEES = [];
let EMPLOYEE_ALIAS_LOOKUP = {};

function rebuildRosterRuntimeIndexes(rosterArray = []) {
  RAW_SUPAWPS_ROSTER = Array.isArray(rosterArray) ? rosterArray : [];
  DEFAULT_SAMPLE_EMPLOYEES = RAW_SUPAWPS_ROSTER.map((emp) => ({
    ...emp,
    foto: emp.foto || ""
  }));
  const map = {};
  RAW_SUPAWPS_ROSTER.forEach((emp) => {
    if (emp.nama) map[String(emp.nama).toLowerCase()] = emp.id;
    (emp.aliases || []).forEach((al) => {
      map[String(al).toLowerCase()] = emp.id;
    });
  });
  EMPLOYEE_ALIAS_LOOKUP = map;
}

function resolveEmployeeIdByText(rawText, employees = []) {
  if (!rawText) return "";
  const cleaned = String(rawText).toLowerCase().replace(/\([^)]*\)/g, " ").trim();
  if (!cleaned || cleaned === "belum tercatat") return "";
  if (EMPLOYEE_ALIAS_LOOKUP[cleaned]) return EMPLOYEE_ALIAS_LOOKUP[cleaned];

  for (const [alias, empId] of Object.entries(EMPLOYEE_ALIAS_LOOKUP)) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(cleaned)) {
      return empId;
    }
  }
  const direct = employees.find((e) => cleaned.includes(String(e.nama || "").toLowerCase()));
  return direct ? String(direct.id) : "";
}

function inferEmployeeTier(jabatan = "", explicitTier = "") {
  if (["pimpinan", "kasi", "pegawai"].includes(explicitTier)) return explicitTier;
  if (explicitTier === "chief") return "pimpinan";
  if (explicitTier === "vice_chief") return "kasi";
  const lower = String(jabatan).toLowerCase();
  if (
    lower.includes("kasubdit") ||
    lower.includes("kepala subdit") ||
    lower.includes("kepala subdirektorat") ||
    lower.includes("direktur")
  ) {
    return "pimpinan";
  }
  if (lower.includes("kepala seksi") || lower.includes("kasi") || lower.includes("ketua tim")) {
    return "kasi";
  }
  return "pegawai";
}

function normalizeEmployeeRecord(raw, idx = 0) {
  const nama = String(raw?.nama || raw?.NAMA || raw?.name || "Pegawai Tanpa Nama").trim();
  const nip = String(raw?.nip || raw?.NIP || raw?.employeeId || raw?.id || `NIP-${idx + 1}`).trim();
  const jabatan = String(raw?.jabatan || raw?.JABATAN || raw?.position || "Pelaksana").trim();
  const unit = String(
    raw?.unit ||
    raw?.unitOrganisasi ||
    raw?.["UNIT ORGANISASI"] ||
    "Subdirektorat Pengawasan Wajib Pajak Strategis"
  ).trim();
  const kategori = inferEmployeeTier(jabatan, raw?.kategori || raw?.tier || "");
  const foto = typeof raw?.foto === "string" ? raw.foto : (typeof raw?.photo === "string" ? raw.photo : "");
  const no = Number(raw?.no || raw?.["No."]) || (idx + 1);

  return {
    id: String(raw?.id || `emp-${Date.now()}-${idx}`),
    no,
    nama,
    nip,
    jabatan,
    unit,
    kategori,
    foto
  };
}

const DEFAULT_ATTENDANCE_SUMMARY = {
  hadirCount: 23,
  agendaCount: 0,
  agendaEmpIds: [],
  agendaNames: "",
  agendaUnit: "",
  dinasCount: 0,
  dinasEmpIds: [],
  dinasNames: "",
  cutiCount: 0,
  cutiEmpIds: [],
  cutiNames: ""
};

function normalizeAttendanceSummary(rawSummary, legacyAttendanceArr = []) {
  const base = {
    ...DEFAULT_ATTENDANCE_SUMMARY,
    agendaEmpIds: [],
    dinasEmpIds: [],
    cutiEmpIds: []
  };

  if (rawSummary && typeof rawSummary === "object") {
    base.hadirCount = Math.max(0, parseInt(rawSummary.hadirCount, 10) || 0);
    base.agendaCount = Math.max(0, parseInt(rawSummary.agendaCount, 10) || 0);
    base.agendaEmpIds = Array.isArray(rawSummary.agendaEmpIds) ? rawSummary.agendaEmpIds.map(String) : [];
    base.agendaNames = String(rawSummary.agendaNames || "").trim();
    base.agendaUnit = String(rawSummary.agendaUnit || "").trim();
    base.dinasCount = Math.max(0, parseInt(rawSummary.dinasCount, 10) || 0);
    base.dinasEmpIds = Array.isArray(rawSummary.dinasEmpIds) ? rawSummary.dinasEmpIds.map(String) : [];
    base.dinasNames = String(rawSummary.dinasNames || "").trim();
    base.cutiCount = Math.max(0, parseInt(rawSummary.cutiCount, 10) || 0);
    base.cutiEmpIds = Array.isArray(rawSummary.cutiEmpIds) ? rawSummary.cutiEmpIds.map(String) : [];
    base.cutiNames = String(rawSummary.cutiNames || "").trim();
  } else if (Array.isArray(legacyAttendanceArr) && legacyAttendanceArr.length > 0) {
    base.hadirCount = 0;
    legacyAttendanceArr.forEach((item) => {
      const key = String(item.status || "").trim().toLowerCase();
      const cnt = Math.max(0, parseInt(item.count, 10) || 0);
      const sub = String(item.sub || "").trim();
      if (key === "hadir") base.hadirCount = cnt;
      else if (key === "agenda") { base.agendaCount = cnt; base.agendaNames = sub; }
      else if (key === "dinas" || key === "dinas luar") { base.dinasCount = cnt; base.dinasNames = sub; }
      else if (key === "cuti") { base.cutiCount = cnt; base.cutiNames = sub; }
    });
  }

  if (base.hadirCount < base.agendaCount) {
    base.hadirCount = base.agendaCount;
  }
  return base;
}

function normalizeExtraAttendance(rawExtra, legacyAttendanceArr = [], hadStructuredSummary = false) {
  if (Array.isArray(rawExtra)) {
    return rawExtra.map((item, idx) => ({
      id: Number(item.id) || Date.now() + idx,
      status: String(item.status || "Lainnya").trim(),
      empIds: Array.isArray(item.empIds) ? item.empIds.map(String) : [],
      sub: String(item.sub || "").trim(),
      count: Math.max(0, parseInt(item.count, 10) || 0),
      color: item.color || "#64748B"
    }));
  }
  if (!hadStructuredSummary && Array.isArray(legacyAttendanceArr)) {
    return legacyAttendanceArr
      .filter((item) => {
        const key = String(item.status || "").trim().toLowerCase();
        return !["hadir", "agenda", "dinas", "dinas luar", "cuti"].includes(key);
      })
      .map((item, idx) => ({
        id: Number(item.id) || Date.now() + idx,
        status: String(item.status || "Lainnya").trim(),
        empIds: [],
        sub: String(item.sub || "").trim(),
        count: Math.max(0, parseInt(item.count, 10) || 0),
        color: item.color || "#64748B"
      }));
  }
  return [];
}

function normalizeActivityRecord(item, index = 0) {
  const now = new Date();
  let dateISO = item.date;
  if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    const legacyDay = Math.min(31, Math.max(1, parseInt(item.day, 10) || now.getDate()));
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    dateISO = `${y}-${m}-${String(legacyDay).padStart(2, "0")}`;
  }

  let startSeconds;
  if (item.startTime && /^\d{1,2}:\d{2}(:\d{2})?$/.test(item.startTime.trim())) {
    startSeconds = parseHMS(item.startTime);
  } else if (typeof item.startHour === "number" && !Number.isNaN(item.startHour)) {
    startSeconds = Math.round(item.startHour * 3600);
  } else {
    startSeconds = 9 * 3600;
  }

  const durationHours = Math.max(0.1, parseFloat(item.durationHours) || 1);
  let endSeconds;
  if (item.endTime && /^\d{1,2}:\d{2}(:\d{2})?$/.test(item.endTime.trim()) && !item.durationHours) {
    endSeconds = Math.max(startSeconds + 60, parseHMS(item.endTime));
  } else {
    endSeconds = Math.min(86399, startSeconds + Math.round(durationHours * 3600));
  }

  const startTime = secondsToHMS(startSeconds);
  const endTime = secondsToHMS(endSeconds);
  const dayNum = parseInt(dateISO.split("-")[2], 10);

  const nomorNd = String(item.nomorNd || item.nd || "").trim();
  let lokasi = String(item.lokasi || item.location || "").trim();
  const picEmpIds = Array.isArray(item.picEmpIds) ? [...new Set(item.picEmpIds.map(String).filter(Boolean))] : [];
  let pic = String(item.pic || "").trim();
  const unitInCharge = String(item.unitInCharge || item.uic || "").trim();

  // Migrasi otomatis data lama yang masih memakai format gabungan "RR Madya • Tim PK"
  if (
    !lokasi &&
    !nomorNd &&
    !unitInCharge &&
    !Object.prototype.hasOwnProperty.call(item, "lokasi") &&
    pic.includes("•")
  ) {
    const parts = pic.split("•").map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      lokasi = parts[0];
      pic = parts.slice(1).join(" • ");
    }
  }

  return {
    ...item,
    id: Number(item.id) || Date.now() + index,
    externalId: String(item.externalId || "").trim(),
    date: dateISO,
    day: dayNum,
    startTime,
    endTime,
    startSeconds,
    endSeconds,
    startHour: startSeconds / 3600,
    durationHours: Math.max(0.1, (endSeconds - startSeconds) / 3600),
    timeLabel: `${startTime} - ${endTime}`,
    nomorNd,
    lokasi,
    picEmpIds,
    pic,
    unitInCharge,
    reportIds: Array.isArray(item.reportIds) ? [...new Set(item.reportIds.map(String))] : [],
    column: item.column || ((index % 3) + 1)
  };
}

function normalizeLeadershipRecord(item, index = 0) {
  const todayISO = getLocalISODate();
  const dateISO = (item.date && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) ? item.date : todayISO;

  let startTime = item.startTime;
  let endTime = item.endTime;

  if (!startTime || !endTime) {
    const match = String(item.time || "").match(
      /(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*-\s*(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?/
    );
    if (match) {
      startTime = `${String(match[1]).padStart(2, "0")}:${match[2]}:${match[3] || "00"}`;
      endTime = `${String(match[4]).padStart(2, "0")}:${match[5]}:${match[6] || "00"}`;
    } else {
      startTime = startTime || "09:00:00";
      endTime = endTime || "11:00:00";
    }
  }

  const startSeconds = parseHMS(startTime, 9 * 3600);
  const endSeconds = Math.max(startSeconds + 60, parseHMS(endTime, 11 * 3600));
  const normStart = secondsToHMS(startSeconds);
  const normEnd = secondsToHMS(endSeconds);

  return {
    ...item,
    id: Number(item.id) || Date.now() + index,
    externalId: String(item.externalId || "").trim(),
    date: dateISO,
    startTime: normStart,
    endTime: normEnd,
    startSeconds,
    endSeconds,
    time: `${normStart} - ${normEnd}`,
    leaderEmpId: String(item.leaderEmpId || ""),
    leaderName: String(item.leaderName || "").trim(),
    pesertaEmpIds: Array.isArray(item.pesertaEmpIds) ? item.pesertaEmpIds.map(String) : [],
    pesertaNames: Array.isArray(item.pesertaNames) ? item.pesertaNames.map(String) : [],
    reportIds: Array.isArray(item.reportIds) ? [...new Set(item.reportIds.map(String))] : [],
    dotColor: item.dotColor || "#152852"
  };
}

// =========================================================
// GOOGLE SHEETS LIVE SYNC PARSERS & FETCH HELPERS
// =========================================================

function extractGoogleSpreadsheetId(input) {
  const s = String(input || "").trim();
  if (!s) return "";
  const m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) return s;
  return "";
}

function normalizeGSheetConfig(rawCfg) {
  const base = { ...DEFAULT_GSHEET_CONFIG };
  if (!rawCfg || typeof rawCfg !== "object") return base;
  const extractedId = extractGoogleSpreadsheetId(rawCfg.spreadsheetUrl || rawCfg.spreadsheetId || DEFAULT_GSHEET_ID) || DEFAULT_GSHEET_ID;
  return {
    ...base,
    ...rawCfg,
    spreadsheetId: extractedId,
    spreadsheetUrl: rawCfg.spreadsheetUrl && String(rawCfg.spreadsheetUrl).includes("docs.google.com")
      ? String(rawCfg.spreadsheetUrl).trim()
      : `https://docs.google.com/spreadsheets/d/${extractedId}/edit`,
    appsScriptUrl: String(rawCfg.appsScriptUrl || "").trim(),
    autoSync: rawCfg.autoSync !== undefined ? Boolean(rawCfg.autoSync) : true,
    intervalSeconds: Math.max(15, parseInt(rawCfg.intervalSeconds, 10) || 60),
    syncActivities: rawCfg.syncActivities !== undefined ? Boolean(rawCfg.syncActivities) : true,
    syncLeadership: rawCfg.syncLeadership !== undefined ? Boolean(rawCfg.syncLeadership) : true,
    syncAttendance: rawCfg.syncAttendance !== undefined ? Boolean(rawCfg.syncAttendance) : true,
    sheetTabActivities: String(rawCfg.sheetTabActivities || "Agenda Hari Ini").trim(),
    sheetTabLeadership: String(rawCfg.sheetTabLeadership || "Agenda Pimpinan").trim(),
    sheetTabAttendance: String(rawCfg.sheetTabAttendance || "Daftar Hadir Pegawai").trim()
  };
}

function parseCSVTo2D(csvText) {
  const rows = [];
  let row = [];
  let cur = "";
  let inQuotes = false;
  const s = String(csvText || "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur.trim());
      cur = "";
    } else if (ch === "\r") {
      // skip CR
    } else if (ch === "\n") {
      row.push(cur.trim());
      rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur.trim());
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => String(cell || "").trim() !== ""));
}

function parseFlexibleSheetDate(rawDate) {
  const s = String(rawDate || "").trim();
  if (!s) return getLocalISODate();
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
    const [y, m, d] = s.split("-");
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  const slash = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slash) {
    const p1 = parseInt(slash[1], 10);
    const p2 = parseInt(slash[2], 10);
    const y = slash[3];
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    return `${y}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return getLocalISODate();
}

function parseEmployeeListCell(cellText, employees = []) {
  const tokens = String(cellText || "")
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const empIds = [];
  const unmatchedTexts = [];
  tokens.forEach((tok) => {
    const cleanDigits = tok.replace(/\s+/g, "");
    const byNip = employees.find((e) => String(e.nip || "").replace(/\s+/g, "") === cleanDigits && cleanDigits.length >= 8);
    const empId = byNip ? String(byNip.id) : resolveEmployeeIdByText(tok, employees);
    if (empId && employees.some((e) => String(e.id) === String(empId))) {
      if (!empIds.includes(String(empId))) empIds.push(String(empId));
    } else {
      unmatchedTexts.push(tok);
    }
  });
  const resolvedNames = empIds
    .map((id) => employees.find((e) => String(e.id) === String(id))?.nama)
    .filter(Boolean);
  return { empIds, unmatchedTexts, resolvedNames };
}

function buildHeaderIndexMap(headerRow = []) {
  const map = {};
  headerRow.forEach((h, idx) => {
    const key = String(h || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (key) map[key] = idx;
  });
  return map;
}

function findColIdx(hMap, candidates = [], fallbackIdx = -1) {
  for (const cand of candidates) {
    for (const [k, idx] of Object.entries(hMap)) {
      if (k === cand || k.includes(cand)) return idx;
    }
  }
  return fallbackIdx;
}

function parseSheetActivitiesRows(rows2D, employees = [], prevActivities = []) {
  if (!Array.isArray(rows2D) || rows2D.length < 2) return [];
  const hMap = buildHeaderIndexMap(rows2D[0]);
  const cId = findColIdx(hMap, ["id"], 0);
  const cTitle = findColIdx(hMap, ["judul kegiatan", "judul", "kegiatan", "agenda"], 1);
  const cNd = findColIdx(hMap, ["nomor nd", "no nd", "nota dinas", "nd"], 2);
  const cLoc = findColIdx(hMap, ["lokasi", "tempat", "ruang"], 3);
  const cPic = findColIdx(hMap, ["pic", "penanggung jawab"], 4);
  const cUic = findColIdx(hMap, ["unit in charge", "uic", "unit organisasi", "unit"], 5);
  const cDate = findColIdx(hMap, ["tanggal", "date", "tgl"], 6);
  const cStart = findColIdx(hMap, ["jam mulai", "mulai", "start"], 7);
  const cDur = findColIdx(hMap, ["durasi", "duration"], 8);
  const cEnd = findColIdx(hMap, ["jam selesai", "selesai", "end"], -1);
  const cTheme = findColIdx(hMap, ["kategori warna", "warna", "kategori", "theme"], 9);
  const cDetails = findColIdx(hMap, ["catatan", "detail", "keterangan"], 10);

  const out = [];
  for (let r = 1; r < rows2D.length; r++) {
    const row = rows2D[r] || [];
    const title = String(row[cTitle] || "").trim();
    if (!title) continue;

    const externalId = cId >= 0 ? String(row[cId] || "").trim() : "";
    const nomorNd = cNd >= 0 ? String(row[cNd] || "").trim() : "";
    const lokasi = cLoc >= 0 ? String(row[cLoc] || "").trim() : "";
    const rawPic = cPic >= 0 ? String(row[cPic] || "").trim() : "";
    const unitInCharge = cUic >= 0 ? String(row[cUic] || "").trim() : "";
    const date = parseFlexibleSheetDate(cDate >= 0 ? row[cDate] : "");
    const startTime = secondsToHMS(parseHMS(cStart >= 0 ? String(row[cStart] || "09:00:00") : "09:00:00", 9 * 3600));

    let durationHours = 1;
    if (cDur >= 0 && String(row[cDur] || "").trim() !== "") {
      const parsedDur = parseFloat(String(row[cDur]).replace(",", "."));
      if (!Number.isNaN(parsedDur) && parsedDur > 0) durationHours = parsedDur;
    } else if (cEnd >= 0 && String(row[cEnd] || "").trim() !== "") {
      const diff = parseHMS(String(row[cEnd])) - parseHMS(startTime);
      if (diff > 0) durationHours = Math.max(0.25, diff / 3600);
    }

    const rawTheme = String(cTheme >= 0 ? row[cTheme] || "" : "").toLowerCase();
    let theme = "navy";
    if (rawTheme.includes("eksternal") || rawTheme.includes("gold") || rawTheme.includes("kuning")) theme = "gold";
    else if (rawTheme.includes("internal") || rawTheme.includes("royal") || rawTheme.includes("biru")) theme = "royal";

    const details = cDetails >= 0 ? String(row[cDetails] || "").trim() : "";
    const { empIds: picEmpIds, unmatchedTexts } = parseEmployeeListCell(rawPic, employees);
    const pic = unmatchedTexts.join(", ");

    const prev = prevActivities.find((p) =>
      (externalId && p.externalId && p.externalId.toLowerCase() === externalId.toLowerCase()) ||
      (p.date === date && String(p.title || "").toLowerCase() === title.toLowerCase())
    );

    out.push(normalizeActivityRecord({
      id: prev ? prev.id : (1700000000000 + r),
      externalId: externalId || `ROW-${r}`,
      title,
      nomorNd,
      lokasi,
      picEmpIds,
      pic,
      unitInCharge,
      date,
      startTime,
      durationHours,
      theme,
      details,
      reportIds: prev ? prev.reportIds : []
    }, out.length));
  }
  return out;
}

function parseSheetLeadershipRows(rows2D, employees = [], prevLeadership = []) {
  if (!Array.isArray(rows2D) || rows2D.length < 2) return [];
  const hMap = buildHeaderIndexMap(rows2D[0]);
  const cId = findColIdx(hMap, ["id"], 0);
  const cTitle = findColIdx(hMap, ["judul agenda", "judul", "agenda"], 1);
  const cLeader = findColIdx(hMap, ["pimpinan", "leader"], 2);
  const cDate = findColIdx(hMap, ["tanggal", "date"], 3);
  const cStart = findColIdx(hMap, ["jam mulai", "mulai"], 4);
  const cEnd = findColIdx(hMap, ["jam selesai", "selesai"], 5);
  const cPeserta = findColIdx(hMap, ["peserta", "participant"], 6);
  const cLoc = findColIdx(hMap, ["lokasi", "tautan", "tempat"], 7);
  const cColor = findColIdx(hMap, ["warna", "color"], 8);

  const out = [];
  for (let r = 1; r < rows2D.length; r++) {
    const row = rows2D[r] || [];
    const title = String(row[cTitle] || "").trim();
    if (!title) continue;

    const externalId = cId >= 0 ? String(row[cId] || "").trim() : "";
    const rawLeader = cLeader >= 0 ? String(row[cLeader] || "").trim() : "";
    const leaderParsed = parseEmployeeListCell(rawLeader, employees);
    const leaderEmpId = leaderParsed.empIds[0] || "";
    const leaderObj = leaderEmpId ? employees.find((e) => String(e.id) === leaderEmpId) : null;
    const leaderName = leaderObj ? leaderObj.nama : rawLeader;

    const date = parseFlexibleSheetDate(cDate >= 0 ? row[cDate] : "");
    const startTime = secondsToHMS(parseHMS(cStart >= 0 ? String(row[cStart] || "09:00:00") : "09:00:00", 9 * 3600));
    const endTime = secondsToHMS(Math.max(parseHMS(startTime) + 60, parseHMS(cEnd >= 0 ? String(row[cEnd] || "11:00:00") : "11:00:00", 11 * 3600)));

    const rawPeserta = cPeserta >= 0 ? String(row[cPeserta] || "").trim() : "";
    const pesertaParsed = parseEmployeeListCell(rawPeserta, employees);
    const pesertaNames = [...pesertaParsed.resolvedNames, ...pesertaParsed.unmatchedTexts];

    const location = cLoc >= 0 ? String(row[cLoc] || "").trim() : "";
    const rawColor = String(cColor >= 0 ? row[cColor] || "" : "").toLowerCase();
    let dotColor = "#152852";
    if (rawColor.includes("gold") || rawColor.includes("kuning") || rawColor.includes("#f7c600")) dotColor = "#F7C600";
    else if (rawColor.includes("royal") || rawColor.includes("biru") || rawColor.includes("#1e3a7a")) dotColor = "#1E3A7A";

    const prev = prevLeadership.find((p) =>
      (externalId && p.externalId && p.externalId.toLowerCase() === externalId.toLowerCase()) ||
      (p.date === date && String(p.title || "").toLowerCase() === title.toLowerCase())
    );

    out.push(normalizeLeadershipRecord({
      id: prev ? prev.id : (1710000000000 + r),
      externalId: externalId || `LEAD-${r}`,
      title,
      leaderEmpId,
      leaderName,
      date,
      startTime,
      endTime,
      pesertaEmpIds: pesertaParsed.empIds,
      pesertaNames,
      location,
      dotColor,
      reportIds: prev ? prev.reportIds : []
    }, out.length));
  }
  return out;
}

function parseSheetAttendanceRows(rows2D, employees = []) {
  if (!Array.isArray(rows2D) || rows2D.length < 2) return null;
  const hMap = buildHeaderIndexMap(rows2D[0]);
  const cName = findColIdx(hMap, ["nama pegawai", "nama"], 1);
  const cNip = findColIdx(hMap, ["nip"], 2);
  const cStatus = findColIdx(hMap, ["status kehadiran", "status", "kehadiran"], 5);
  const cNote = findColIdx(hMap, ["kode", "keterangan", "seksi"], 6);

  let diRuanganCount = 0;
  const agendaEmpIds = [];
  const agendaFallbackNames = [];
  const agendaUnits = [];
  const dinasEmpIds = [];
  const dinasFallbackNames = [];
  const cutiEmpIds = [];
  const cutiFallbackNames = [];
  const extraBuckets = {};
  let chiefStatus = "";

  for (let r = 1; r < rows2D.length; r++) {
    const row = rows2D[r] || [];
    const nameStr = String(row[cName] || "").trim();
    const nipStr = cNip >= 0 ? String(row[cNip] || "").trim() : "";
    const statusRaw = cStatus >= 0 ? String(row[cStatus] || "").trim() : "";
    const noteRaw = cNote >= 0 ? String(row[cNote] || "").trim() : "";
    if (!nameStr && !nipStr) continue;
    if (!statusRaw) continue;

    const cleanNip = nipStr.replace(/\s+/g, "");
    const matchedEmp =
      (cleanNip.length >= 8 && employees.find((e) => String(e.nip || "").replace(/\s+/g, "") === cleanNip)) ||
      (() => {
        const eid = resolveEmployeeIdByText(nameStr, employees);
        return eid ? employees.find((e) => String(e.id) === String(eid)) : null;
      })();

    const empId = matchedEmp ? String(matchedEmp.id) : "";
    const displayName = matchedEmp ? matchedEmp.nama : nameStr;
    const st = statusRaw.toLowerCase();

    if (matchedEmp && matchedEmp.kategori === "pimpinan") {
      if (st.includes("dinas")) chiefStatus = "Dinas Luar";
      else if (st.includes("cuti")) chiefStatus = "Cuti";
      else if (st.includes("agenda") || st.includes("rapat")) chiefStatus = "Rapat";
      else chiefStatus = "Hadir";
    }

    if (st === "hadir" || st.includes("hadir di ruangan") || st.includes("ruangan") || st === "wfo") {
      diRuanganCount++;
    } else if (st.includes("agenda") || st.includes("rapat")) {
      if (empId) agendaEmpIds.push(empId);
      else if (displayName) agendaFallbackNames.push(displayName);
      if (noteRaw && !agendaUnits.includes(noteRaw)) agendaUnits.push(noteRaw);
    } else if (st.includes("dinas")) {
      if (empId) dinasEmpIds.push(empId);
      else if (displayName) dinasFallbackNames.push(displayName);
    } else if (st.includes("cuti")) {
      if (empId) cutiEmpIds.push(empId);
      else if (displayName) cutiFallbackNames.push(displayName);
    } else {
      const key = statusRaw;
      if (!extraBuckets[key]) extraBuckets[key] = { empIds: [], names: [] };
      if (empId) extraBuckets[key].empIds.push(empId);
      if (displayName) extraBuckets[key].names.push(displayName);
    }
  }

  const agendaCount = agendaEmpIds.length + agendaFallbackNames.length;
  const dinasCount = dinasEmpIds.length + dinasFallbackNames.length;
  const cutiCount = cutiEmpIds.length + cutiFallbackNames.length;
  const hadirCount = diRuanganCount + agendaCount;

  const extraColors = ["#059669", "#0284C7", "#7C3AED", "#E11D48"];
  const extraAttendance = Object.entries(extraBuckets).map(([statusLabel, bucket], idx) => ({
    id: 1720000000000 + idx,
    status: statusLabel,
    empIds: bucket.empIds,
    sub: bucket.names.join(", "),
    count: Math.max(bucket.empIds.length, bucket.names.length),
    color: extraColors[idx % extraColors.length]
  }));

  return {
    chiefStatus,
    attendanceSummary: normalizeAttendanceSummary({
      hadirCount,
      agendaCount,
      agendaEmpIds,
      agendaNames: [...agendaEmpIds.map(id => employees.find(e => String(e.id) === id)?.nama).filter(Boolean), ...agendaFallbackNames].join(", "),
      agendaUnit: agendaUnits.join(", "),
      dinasCount,
      dinasEmpIds,
      dinasNames: [...dinasEmpIds.map(id => employees.find(e => String(e.id) === id)?.nama).filter(Boolean), ...dinasFallbackNames].join(", "),
      cutiCount,
      cutiEmpIds,
      cutiNames: [...cutiEmpIds.map(id => employees.find(e => String(e.id) === id)?.nama).filter(Boolean), ...cutiFallbackNames].join(", ")
    }),
    extraAttendance
  };
}

function fetchTabViaGVizJSONP(spreadsheetId, tabName, timeoutMs = 9000) {
  return new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("DOM tidak tersedia"));
      return;
    }
    const cbName = `__supawpsGSheetCb_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const script = document.createElement("script");
    let settled = false;

    const cleanup = () => {
      try {
        delete window[cbName];
      } catch (e) {
        window[cbName] = undefined;
      }
      if (script.parentNode) script.parentNode.removeChild(script);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`Timeout membaca tab "${tabName}"`));
    }, timeoutMs);

    window[cbName] = (resp) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      if (!resp || resp.status === "error" || !resp.table) {
        reject(new Error(resp?.errors?.[0]?.detailed_message || `Tab "${tabName}" tidak ditemukan atau belum dibagikan`));
        return;
      }
      const cols = (resp.table.cols || []).map((c) => String(c?.label || "").trim());
      const body = (resp.table.rows || []).map((r) =>
        (r?.c || []).map((cell) => (cell ? String(cell.f ?? cell.v ?? "").trim() : ""))
      );
      const rows2D = cols.some(Boolean) ? [cols, ...body] : body;
      resolve(rows2D.filter((r) => r.some((c) => c !== "")));
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      reject(new Error("Aktifkan 'Bagikan → Siapa saja yang memiliki link → Editor' pada Google Sheet agar browser dapat menarik pembaruan langsung."));
    };

    script.src = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?sheet=${encodeURIComponent(tabName)}&headers=1&tqx=out:json;responseHandler=${cbName}&_ts=${Date.now()}`;
    document.head.appendChild(script);
  });
}

async function fetchGoogleSheetTabRows(spreadsheetId, tabName) {
  const isFileOrigin = typeof location !== "undefined" && location.protocol === "file:";
  if (!isFileOrigin && typeof fetch === "function") {
    try {
      const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}&_ts=${Date.now()}`;
      const res = await fetch(csvUrl, { cache: "no-store" });
      if (res.ok) {
        const text = await res.text();
        if (text && !text.trim().toLowerCase().startsWith("<!doctype html") && !text.trim().toLowerCase().startsWith("<html")) {
          const parsed = parseCSVTo2D(text);
          if (parsed.length > 0) return parsed;
        }
      }
    } catch (e) {
      // Fall back to JSONP loader
    }
  }
  return fetchTabViaGVizJSONP(spreadsheetId, tabName);
}

// =========================================================
// NORMALIZERS: MEETING REPORTS, SUB-ISSUES, LINKS & THEMES
// =========================================================

function normalizeReportDomain(rawDomain = "") {
  const d = String(rawDomain || "operasional").toLowerCase().trim();
  if (d === "kompetensi" || d === "kapasitas") return "kapasitas";
  if (["regulasi", "operasional", "data"].includes(d)) return d;
  return "operasional";
}

function normalizeReportRecord(raw, idx = 0, employees = []) {
  const rawId = raw?.id ? String(raw.id).trim() : String(idx + 1).padStart(3, "0");
  const id = /^\d+$/.test(rawId) ? rawId.padStart(3, "0") : rawId;
  const title = String(raw?.title || "Catatan Rapat Tanpa Judul").trim();
  const short = String(raw?.short || title.slice(0, 22)).trim().slice(0, 26);
  const domain = normalizeReportDomain(raw?.domain);
  const meetingDate = raw?.meetingDate ? String(raw.meetingDate).trim() : "";
  const reportDate = raw?.reportDate ? String(raw.reportDate).trim() : "";
  const reporter = String(raw?.reporter || "Belum tercatat").trim();
  const reporterEmpId = String(raw?.reporterEmpId || resolveEmployeeIdByText(reporter, employees) || "");
  const eventId = raw?.eventId ? String(raw.eventId).trim() : "";
  const agendaRef = raw?.agendaRef ? String(raw.agendaRef).trim() : "";
  const validStatuses = ["draft", "bahan-diterima", "resume-diterima", "notula-diterima"];
  const status = validStatuses.includes(raw?.status) ? raw.status : "notula-diterima";

  const toLines = (v) =>
    Array.isArray(v)
      ? v.map((x) => String(x || "").trim()).filter(Boolean)
      : typeof v === "string"
      ? v.split("\n").map((x) => x.trim()).filter(Boolean)
      : [];

  const subissues = Array.isArray(raw?.subissues)
    ? raw.subissues.map((s, sIdx) => ({
        id: String(s?.id || `SUB-${String(sIdx + 1).padStart(3, "0")}`).trim(),
        category: String(s?.category || "Lainnya").trim(),
        issue: String(s?.issue || "").trim(),
        response: String(s?.response || "").trim(),
        status: String(s?.status || "Terbuka").trim(),
        sourcePage: s?.sourcePage ? Number(s.sourcePage) || null : null
      }))
    : [];

  return {
    id,
    title,
    short,
    domain,
    meetingDate,
    reportDate,
    reporter,
    reporterEmpId,
    eventId,
    agendaRef,
    status,
    summary: String(raw?.summary || "").trim(),
    findings: toLines(raw?.findings),
    issues: toLines(raw?.issues),
    followup: toLines(raw?.followup),
    sources: toLines(raw?.sources),
    tags: Array.isArray(raw?.tags)
      ? raw.tags.map((t) => String(t || "").trim()).filter(Boolean)
      : typeof raw?.tags === "string"
      ? raw.tags.split(",").map((t) => t.trim()).filter(Boolean)
      : [],
    note: String(raw?.note || "").trim(),
    sourceQuality: String(raw?.sourceQuality || "").trim(),
    subissues
  };
}

function normalizeLinkRecord(raw, idx = 0) {
  const validKinds = ["lanjutan", "irisan", "analitis", "hipotesis"];
  const kind = validKinds.includes(raw?.kind) ? raw.kind : "irisan";
  const strength = [1, 2, 3].includes(Number(raw?.strength)) ? Number(raw.strength) : 2;
  const padRepId = (v) => {
    const s = String(v || "").trim();
    return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
  };
  return {
    id: String(raw?.id || `L${String(idx + 1).padStart(2, "0")}`).trim(),
    a: padRepId(raw?.a),
    b: padRepId(raw?.b),
    strength,
    kind,
    label: String(raw?.label || "Keterkaitan substansi rapat").trim(),
    why: String(raw?.why || "").trim(),
    value: String(raw?.value || "").trim(),
    caution: String(raw?.caution || "Keterkaitan analitis tidak otomatis membuktikan kelanjutan mandat resmi.").trim()
  };
}

function normalizeThemeRecord(raw, idx = 0) {
  const padRepId = (v) => {
    const s = String(v || "").trim();
    return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
  };
  const title = String(raw?.title || `Tema Strategis ${idx + 1}`).trim();
  return {
    id: String(raw?.id || `T${String(idx + 1).padStart(2, "0")}`).trim(),
    title,
    short: String(raw?.short || title.slice(0, 16)).trim(),
    description: String(raw?.description || "").trim(),
    members: Array.isArray(raw?.members) ? [...new Set(raw.members.map(padRepId).filter(Boolean))] : []
  };
}

function getDefaultSeedIntel() {
  if (typeof WPS_MEETING_SEED !== "undefined" && WPS_MEETING_SEED) {
    return {
      reports: Array.isArray(WPS_MEETING_SEED.reports) ? WPS_MEETING_SEED.reports : [],
      links: Array.isArray(WPS_MEETING_SEED.links) ? WPS_MEETING_SEED.links : [],
      themes: Array.isArray(WPS_MEETING_SEED.themes) ? WPS_MEETING_SEED.themes : []
    };
  }
  return { reports: [], links: [], themes: [] };
}

let DEFAULT_PIMPINAN_PROFILE = {
  employeeId: "",
  name: "Belum Diatur",
  nip: "",
  role: "Pimpinan Unit",
  photo: "",
  status: "Belum Diatur"
};

// =========================================================
// WEB CRYPTO AES-256-GCM + PBKDF2 VAULT SECURITY ENGINE
// =========================================================

const VaultSecurity = {
  unlocked: false,
  role: null,
  activeDekBytes: null,
  activeDekKey: null,
  writeSeq: 0,

  b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },

  bytesToB64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  },

  async deriveKek(passphrase, saltBytes, iterations, usages) {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      usages
    );
  },

  async tryUnwrapSlot(slotObj, passphrase, iterations) {
    const kek = await this.deriveKek(passphrase, this.b64ToBytes(slotObj.salt), iterations, ["decrypt"]);
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: this.b64ToBytes(slotObj.iv) },
      kek,
      this.b64ToBytes(slotObj.ct)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  },

  hydrateRuntimeSecrets(secretPayload) {
    if (!secretPayload || typeof secretPayload !== "object") return;
    rebuildRosterRuntimeIndexes(secretPayload.roster || []);
    if (secretPayload.pimpinanProfile) {
      DEFAULT_PIMPINAN_PROFILE = { ...secretPayload.pimpinanProfile };
    }
    if (secretPayload.gsheetConfig) {
      DEFAULT_GSHEET_ID = String(secretPayload.gsheetConfig.spreadsheetId || "");
      DEFAULT_GSHEET_URL = String(secretPayload.gsheetConfig.spreadsheetUrl || "");
      DEFAULT_GSHEET_CONFIG = { ...DEFAULT_GSHEET_CONFIG, ...secretPayload.gsheetConfig };
    }
    if (secretPayload.gsheetSnapshot) {
      INITIAL_GSHEET_SNAPSHOT = secretPayload.gsheetSnapshot;
    }
    if (secretPayload.meetingSeed) {
      WPS_MEETING_SEED = secretPayload.meetingSeed;
    }
    if (secretPayload.initialGraphPositions) {
      WPS_INITIAL_POSITIONS = secretPayload.initialGraphPositions;
    }
  },

  async finishUnlockWithDek(dekB64, role, rememberDevice = null) {
    const vault = typeof SUPAWPS_ENCRYPTED_VAULT !== "undefined" ? SUPAWPS_ENCRYPTED_VAULT : null;
    if (!vault || !vault.payload) {
      throw new Error("Berkas vault-data.js tidak ditemukan.");
    }
    const dekBytes = this.b64ToBytes(dekB64);
    const dekKey = await crypto.subtle.importKey(
      "raw",
      dekBytes,
      { name: "AES-GCM" },
      false,
      ["encrypt", "decrypt"]
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: this.b64ToBytes(vault.payload.iv) },
      dekKey,
      this.b64ToBytes(vault.payload.ct)
    );
    const secretPayload = JSON.parse(new TextDecoder().decode(plainBuf));

    this.activeDekBytes = dekBytes;
    this.activeDekKey = dekKey;
    this.role = role;
    this.unlocked = true;

    this.hydrateRuntimeSecrets(secretPayload);

    const tokenStr = JSON.stringify({ dek: dekB64, role });
    try {
      sessionStorage.setItem(VAULT_SESSION_KEY, tokenStr);
      if (rememberDevice === true) {
        localStorage.setItem(VAULT_TRUSTED_KEY, tokenStr);
      } else if (rememberDevice === false) {
        localStorage.removeItem(VAULT_TRUSTED_KEY);
      }
    } catch (e) {
      // ignore storage quota errors
    }

    const savedRecord = await this.readEncryptedDBRecord();
    MandorDB.initFromDecryptedRecord(savedRecord);
    return { role };
  },

  async unlockWithPassphrase(passphrase, requireAdmin = false, rememberDevice = false) {
    const cleanPass = String(passphrase || "").trim();
    if (!cleanPass) throw new Error("Masukkan passphrase terlebih dahulu.");
    const vault = typeof SUPAWPS_ENCRYPTED_VAULT !== "undefined" ? SUPAWPS_ENCRYPTED_VAULT : null;
    if (!vault || !vault.slots) throw new Error("Vault terenkripsi belum termuat.");

    // Always test Admin slot first so Admin passphrase unlocks both Admin & Viewer pages
    try {
      const unwrappedAdmin = await this.tryUnwrapSlot(vault.slots.admin, cleanPass, vault.iterations);
      return await this.finishUnlockWithDek(unwrappedAdmin.dek, "admin", rememberDevice);
    } catch (e) {
      // Try Viewer slot next
    }

    try {
      const unwrappedViewer = await this.tryUnwrapSlot(vault.slots.viewer, cleanPass, vault.iterations);
      if (requireAdmin) {
        throw new Error("VIEWER_ROLE_ON_ADMIN");
      }
      return await this.finishUnlockWithDek(unwrappedViewer.dek, "viewer", rememberDevice);
    } catch (e) {
      if (e && e.message === "VIEWER_ROLE_ON_ADMIN") {
        throw new Error("Passphrase ini khusus Layar Publik (Viewer). Masukkan Admin Passphrase untuk membuka halaman Administrator.");
      }
      throw new Error("Passphrase tidak sesuai. Periksa huruf besar/kecil dan tanda hubung.");
    }
  },

  async tryResumeSession(requireAdmin = false) {
    let rawToken = null;
    try {
      rawToken = sessionStorage.getItem(VAULT_SESSION_KEY) || localStorage.getItem(VAULT_TRUSTED_KEY);
    } catch (e) {
      rawToken = null;
    }
    if (!rawToken) return false;
    try {
      const parsed = JSON.parse(rawToken);
      if (!parsed || !parsed.dek || !parsed.role) return false;
      if (requireAdmin && parsed.role !== "admin") return false;
      await this.finishUnlockWithDek(parsed.dek, parsed.role, null);
      return true;
    } catch (e) {
      return false;
    }
  },

  async readEncryptedDBRecord() {
    if (!this.activeDekKey) return null;
    const raw = SafeStorage.getItem(DB_STORAGE_KEY);
    if (!raw) return null;
    try {
      const env = JSON.parse(raw);
      if (!env || !env.iv || !env.ct) return null;
      const plainBuf = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: this.b64ToBytes(env.iv) },
        this.activeDekKey,
        this.b64ToBytes(env.ct)
      );
      return JSON.parse(new TextDecoder().decode(plainBuf));
    } catch (e) {
      return null;
    }
  },

  async persistEncryptedState(serializedJson) {
    if (!this.activeDekKey) return;
    const seq = ++this.writeSeq;
    try {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encBuf = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        this.activeDekKey,
        new TextEncoder().encode(serializedJson)
      );
      if (seq !== this.writeSeq) return;
      const envelope = JSON.stringify({
        v: 2,
        iv: this.bytesToB64(iv),
        ct: this.bytesToB64(new Uint8Array(encBuf))
      });
      SafeStorage.setItem(DB_STORAGE_KEY, envelope);
      if (MandorSyncChannel) {
        try {
          MandorSyncChannel.postMessage({ type: "ENC_DB_UPDATED", ts: Date.now() });
        } catch (err) {
          // ignore broadcast error
        }
      }
    } catch (e) {
      // ignore transient crypto error
    }
  },

  lockSession() {
    this.unlocked = false;
    this.role = null;
    this.activeDekBytes = null;
    this.activeDekKey = null;
    try {
      sessionStorage.removeItem(VAULT_SESSION_KEY);
      localStorage.removeItem(VAULT_TRUSTED_KEY);
    } catch (e) {
      // ignore
    }
    rebuildRosterRuntimeIndexes([]);
    DEFAULT_PIMPINAN_PROFILE = { employeeId: "", name: "Belum Diatur", nip: "", role: "Pimpinan Unit", photo: "", status: "Belum Diatur" };
    DEFAULT_GSHEET_ID = "";
    DEFAULT_GSHEET_URL = "";
    DEFAULT_GSHEET_CONFIG = { ...DEFAULT_GSHEET_CONFIG, spreadsheetId: "", spreadsheetUrl: "" };
    INITIAL_GSHEET_SNAPSHOT = { activities: [], leadership: [], attendance: [] };
    WPS_MEETING_SEED = { reports: [], links: [], themes: [] };
    MandorDB.data = MandorDB.normalizeAll(null);
  },

  async buildRotatedVaultJS(newViewerPass, newAdminPass) {
    if (!this.unlocked || this.role !== "admin") {
      throw new Error("Hanya sesi Administrator yang dapat mengenkripsi ulang Vault.");
    }
    const iterations = 250000;
    const newDekBytes = crypto.getRandomValues(new Uint8Array(32));
    const newDekB64 = this.bytesToB64(newDekBytes);
    const newDekKey = await crypto.subtle.importKey("raw", newDekBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);

    const cur = MandorDB.data;
    const payloadObj = {
      schema: "SUPAWPS_VAULT_PAYLOAD_V1",
      generatedAt: new Date().toISOString(),
      roster: cur.employees,
      pimpinanProfile: cur.pimpinanProfile,
      gsheetConfig: cur.gsheetConfig,
      gsheetSnapshot: INITIAL_GSHEET_SNAPSHOT,
      meetingSeed: {
        reports: cur.reports,
        links: cur.links,
        themes: cur.themes
      },
      initialGraphPositions: WPS_INITIAL_POSITIONS
    };

    const payloadIv = crypto.getRandomValues(new Uint8Array(12));
    const payloadCtBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: payloadIv },
      newDekKey,
      new TextEncoder().encode(JSON.stringify(payloadObj))
    );

    const wrapSlot = async (passphrase, role) => {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const kek = await this.deriveKek(passphrase, salt, iterations, ["encrypt"]);
      const ctBuf = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        kek,
        new TextEncoder().encode(JSON.stringify({ dek: newDekB64, role }))
      );
      return {
        salt: this.bytesToB64(salt),
        iv: this.bytesToB64(iv),
        ct: this.bytesToB64(new Uint8Array(ctBuf))
      };
    };

    const nextVault = {
      version: 1,
      kdf: "PBKDF2-SHA256",
      iterations,
      cipher: "AES-256-GCM",
      slots: {
        viewer: await wrapSlot(newViewerPass, "viewer"),
        admin: await wrapSlot(newAdminPass, "admin")
      },
      payload: {
        iv: this.bytesToB64(payloadIv),
        ct: this.bytesToB64(new Uint8Array(payloadCtBuf))
      }
    };

    return `/**\n * vault-data.js\n * Encrypted Data Vault (AES-256-GCM + PBKDF2-HMAC-SHA256, 250,000 iterations).\n */\nconst SUPAWPS_ENCRYPTED_VAULT = ${JSON.stringify(nextVault, null, 2)};\n`;
  }
};

const MandorDB = {
  data: null,

  normalizeAll(raw) {
    const hadSummary = Boolean(raw && typeof raw.attendanceSummary === "object");
    const savedRosterVersion = Number(raw?.rosterVersion) || 0;
    const savedIntelVersion = Number(raw?.intelVersion) || 0;
    const savedGSheetVersion = Number(raw?.gsheetVersion) || 0;
    const needsOfficialRosterUpgrade = !raw || savedRosterVersion < CURRENT_ROSTER_VERSION;
    const needsIntelSeedUpgrade = !raw || savedIntelVersion < CURRENT_INTEL_VERSION;
    const needsGSheetSeedUpgrade = !raw || savedGSheetVersion < CURRENT_GSHEET_VERSION;

    const employees = (!needsOfficialRosterUpgrade && Array.isArray(raw?.employees))
      ? raw.employees.map((e, i) => normalizeEmployeeRecord(e, i))
      : DEFAULT_SAMPLE_EMPLOYEES.map((e, i) => normalizeEmployeeRecord(e, i));

    let rawProf = raw?.pimpinanProfile || DEFAULT_PIMPINAN_PROFILE;
    const isOldPlaceholderLeader =
      needsOfficialRosterUpgrade &&
      (!rawProf.name ||
        rawProf.employeeId === "emp-101" ||
        rawProf.name === "Belum Diatur");

    if (isOldPlaceholderLeader) {
      rawProf = { ...DEFAULT_PIMPINAN_PROFILE };
    }

    const prof = {
      employeeId: String(rawProf.employeeId || ""),
      name: String(rawProf.name || "Belum Diatur"),
      nip: String(rawProf.nip || ""),
      role: String(rawProf.role || "Belum ada jabatan"),
      photo: String(rawProf.photo || ""),
      status: String(rawProf.status || "Belum Diatur")
    };

    const attSummary = normalizeAttendanceSummary(raw?.attendanceSummary, raw?.attendance);
    if (
      needsOfficialRosterUpgrade &&
      attSummary.hadirCount === 0 &&
      attSummary.agendaCount === 0 &&
      attSummary.dinasCount === 0 &&
      attSummary.cutiCount === 0
    ) {
      attSummary.hadirCount = employees.length;
    }

    const seedIntel = getDefaultSeedIntel();
    const rawReports = (!needsIntelSeedUpgrade && Array.isArray(raw?.reports))
      ? raw.reports
      : seedIntel.reports;
    const rawLinks = (!needsIntelSeedUpgrade && Array.isArray(raw?.links))
      ? raw.links
      : seedIntel.links;
    const rawThemes = (!needsIntelSeedUpgrade && Array.isArray(raw?.themes))
      ? raw.themes
      : seedIntel.themes;

    const reports = rawReports.map((r, i) => normalizeReportRecord(r, i, employees));
    const links = rawLinks
      .map((l, i) => normalizeLinkRecord(l, i))
      .filter((l) => l.a && l.b && l.a !== l.b);
    const themes = rawThemes.map((t, i) => normalizeThemeRecord(t, i));
    const customGraphPositions = (raw?.customGraphPositions && typeof raw.customGraphPositions === "object")
      ? raw.customGraphPositions
      : {};

    const gsheetConfig = normalizeGSheetConfig(raw?.gsheetConfig);

    let finalActivities = Array.isArray(raw?.activities)
      ? raw.activities.map((item, i) => normalizeActivityRecord(item, i))
      : [];
    let finalLeadership = Array.isArray(raw?.leadershipAgenda)
      ? raw.leadershipAgenda.map((item, i) => normalizeLeadershipRecord(item, i))
      : [];
    let finalAttSummary = attSummary;
    let finalExtraAtt = normalizeExtraAttendance(raw?.extraAttendance, raw?.attendance, hadSummary);

    if (needsGSheetSeedUpgrade) {
      if (finalActivities.length === 0) {
        finalActivities = parseSheetActivitiesRows(INITIAL_GSHEET_SNAPSHOT.activities, employees, []);
      }
      if (finalLeadership.length === 0) {
        finalLeadership = parseSheetLeadershipRows(INITIAL_GSHEET_SNAPSHOT.leadership, employees, []);
      }
      const parsedAtt = parseSheetAttendanceRows(INITIAL_GSHEET_SNAPSHOT.attendance, employees);
      if (parsedAtt && finalAttSummary.agendaCount === 0 && finalAttSummary.dinasCount === 0 && finalAttSummary.cutiCount === 0) {
        finalAttSummary = parsedAtt.attendanceSummary;
        finalExtraAtt = parsedAtt.extraAttendance;
        if (parsedAtt.chiefStatus) prof.status = parsedAtt.chiefStatus;
      }
    }

    return {
      rosterVersion: CURRENT_ROSTER_VERSION,
      intelVersion: CURRENT_INTEL_VERSION,
      gsheetVersion: CURRENT_GSHEET_VERSION,
      gsheetConfig,
      pimpinanProfile: prof,
      employees,
      attendanceSummary: finalAttSummary,
      extraAttendance: finalExtraAtt,
      leadershipAgenda: finalLeadership,
      activities: finalActivities,
      reports,
      links,
      themes,
      customGraphPositions
    };
  },

  init() {
    // Locked bootstrap state (empty until VaultSecurity unlocks in memory)
    this.data = this.normalizeAll(null);
    return this.data;
  },

  initFromDecryptedRecord(decryptedRecord = null) {
    this.data = this.normalizeAll(decryptedRecord);
    this.save();
    return this.data;
  },

  async reloadFromStorage() {
    if (!VaultSecurity.unlocked) return this.data;
    const decrypted = await VaultSecurity.readEncryptedDBRecord();
    if (decrypted) {
      this.data = this.normalizeAll(decrypted);
    }
    return this.data;
  },

  save() {
    this.data.rosterVersion = CURRENT_ROSTER_VERSION;
    this.data.intelVersion = CURRENT_INTEL_VERSION;
    this.data.gsheetVersion = CURRENT_GSHEET_VERSION;
    if (!VaultSecurity.unlocked) return;
    const serialized = JSON.stringify(this.data);
    VaultSecurity.persistEncryptedState(serialized);
  },

  resetToEmpty() {
    // Kosongkan jadwal operasional harian, tetap pertahankan Daftar Pegawai & Arsip Riwayat Rapat / Linkage Graph
    const currentEmployees = this.data?.employees || [];
    const chief = currentEmployees.find(e => e.kategori === "pimpinan") || null;
    this.data = {
      rosterVersion: CURRENT_ROSTER_VERSION,
      intelVersion: CURRENT_INTEL_VERSION,
      gsheetVersion: CURRENT_GSHEET_VERSION,
      gsheetConfig: this.data?.gsheetConfig || { ...DEFAULT_GSHEET_CONFIG },
      pimpinanProfile: chief
        ? {
            employeeId: chief.id,
            name: chief.nama,
            nip: chief.nip,
            role: chief.unit ? `${chief.jabatan} • ${chief.unit}` : chief.jabatan,
            photo: chief.foto || "",
            status: "Hadir"
          }
        : {
            employeeId: "",
            name: "Belum Diatur",
            nip: "",
            role: "Belum ada jabatan",
            photo: "",
            status: "Belum Diatur"
          },
      employees: currentEmployees,
      attendanceSummary: {
        ...DEFAULT_ATTENDANCE_SUMMARY,
        hadirCount: currentEmployees.length,
        agendaEmpIds: [],
        dinasEmpIds: [],
        cutiEmpIds: []
      },
      extraAttendance: [],
      leadershipAgenda: [],
      activities: [],
      reports: this.data?.reports || [],
      links: this.data?.links || [],
      themes: this.data?.themes || [],
      customGraphPositions: this.data?.customGraphPositions || {}
    };
    this.save();
    return this.data;
  },

  exportJSON() {
    const blob = new Blob([JSON.stringify(this.data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `database-supawps-intelligence-${getLocalISODate()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  importJSON(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") throw new Error("Format JSON tidak valid");
    if (Array.isArray(parsed)) {
      this.data.employees = parsed.map((e, i) => normalizeEmployeeRecord(e, i));
    } else if (parsed.schemaVersion === "1.0.0" && Array.isArray(parsed.reports) && Array.isArray(parsed.links)) {
      // Support importing a WPS Meeting Intelligence MVP 0.3 backup JSON directly!
      this.data.reports = parsed.reports.map((r, i) => normalizeReportRecord(r, i, this.data.employees));
      this.data.links = parsed.links.map((l, i) => normalizeLinkRecord(l, i)).filter(l => l.a && l.b && l.a !== l.b);
      if (Array.isArray(parsed.themes)) {
        this.data.themes = parsed.themes.map((t, i) => normalizeThemeRecord(t, i));
      }
    } else {
      this.data = this.normalizeAll({
        ...parsed,
        rosterVersion: CURRENT_ROSTER_VERSION,
        intelVersion: CURRENT_INTEL_VERSION
      });
    }
    this.save();
    return this.data;
  },

  // --- CRUD: Daftar Pegawai (Nama, NIP, Jabatan, Unit Organisasi, Foto) ---
  getEmployeeById(empId) {
    return this.data.employees.find(e => String(e.id) === String(empId)) || null;
  },

  addEmployee(empPayload) {
    const nextNo = this.data.employees.reduce((max, e) => Math.max(max, Number(e.no) || 0), 0) + 1;
    const newEmp = normalizeEmployeeRecord(
      { ...empPayload, id: `emp-${Date.now()}`, no: nextNo },
      this.data.employees.length
    );
    this.data.employees.push(newEmp);
    this.save();
    return newEmp;
  },

  updateEmployee(empId, updated) {
    const idx = this.data.employees.findIndex(e => String(e.id) === String(empId));
    if (idx === -1) return null;
    this.data.employees[idx] = normalizeEmployeeRecord(
      { ...this.data.employees[idx], ...updated, id: String(empId) },
      idx
    );
    const savedEmp = this.data.employees[idx];

    if (String(this.data.pimpinanProfile.employeeId) === String(empId)) {
      this.data.pimpinanProfile.name = savedEmp.nama;
      this.data.pimpinanProfile.nip = savedEmp.nip;
      this.data.pimpinanProfile.role = savedEmp.unit ? `${savedEmp.jabatan} • ${savedEmp.unit}` : savedEmp.jabatan;
      this.data.pimpinanProfile.photo = savedEmp.foto;
    }

    this.save();
    return savedEmp;
  },

  deleteEmployee(empId) {
    const targetId = String(empId);
    this.data.employees = this.data.employees.filter(e => String(e.id) !== targetId);
    if (String(this.data.pimpinanProfile.employeeId) === targetId) {
      this.data.pimpinanProfile.employeeId = "";
    }
    this.save();
  },

  clearAllEmployees() {
    this.data.employees = [];
    this.save();
  },

  seedSampleEmployees() {
    this.data.employees = DEFAULT_SAMPLE_EMPLOYEES.map((e, i) => normalizeEmployeeRecord(e, i));
    this.save();
  },

  // --- CRUD: Profil Pimpinan ---
  updatePimpinanProfile(profile) {
    this.data.pimpinanProfile = { ...this.data.pimpinanProfile, ...profile };
    this.save();
  },

  // --- CRUD: Daftar Hadir Pegawai ---
  updateAttendanceSummary(summaryPayload) {
    this.data.attendanceSummary = normalizeAttendanceSummary({
      ...this.data.attendanceSummary,
      ...summaryPayload
    });
    this.save();
    return this.data.attendanceSummary;
  },

  addExtraAttendance(item) {
    const newItem = {
      id: Date.now(),
      status: String(item.status || "Lainnya").trim(),
      empIds: Array.isArray(item.empIds) ? item.empIds.map(String) : [],
      sub: String(item.sub || "").trim(),
      count: Math.max(0, parseInt(item.count, 10) || 0),
      color: item.color || "#64748B"
    };
    this.data.extraAttendance.push(newItem);
    this.save();
    return newItem;
  },

  deleteExtraAttendance(id) {
    this.data.extraAttendance = this.data.extraAttendance.filter(x => x.id !== Number(id));
    this.save();
  },

  // --- CRUD: Agenda Pimpinan (+ Peserta) ---
  addLeadership(item) {
    const newItem = normalizeLeadershipRecord(
      { ...item, id: Date.now() },
      this.data.leadershipAgenda.length
    );
    this.data.leadershipAgenda.push(newItem);
    this.save();
    return newItem;
  },

  updateLeadership(id, updated) {
    const idx = this.data.leadershipAgenda.findIndex(x => x.id === Number(id));
    if (idx !== -1) {
      this.data.leadershipAgenda[idx] = normalizeLeadershipRecord(
        { ...this.data.leadershipAgenda[idx], ...updated, id: Number(id) },
        idx
      );
      this.save();
    }
  },

  deleteLeadership(id) {
    this.data.leadershipAgenda = this.data.leadershipAgenda.filter(x => x.id !== Number(id));
    this.save();
  },

  // --- CRUD: Update Kegiatan & Agenda Hari Ini ---
  addActivity(item) {
    const col = (this.data.activities.length % 3) + 1;
    const newItem = normalizeActivityRecord(
      { ...item, id: Date.now(), column: col },
      this.data.activities.length
    );
    this.data.activities.push(newItem);
    this.save();
    return newItem;
  },

  updateActivity(id, updated) {
    const idx = this.data.activities.findIndex(x => x.id === Number(id));
    if (idx !== -1) {
      this.data.activities[idx] = normalizeActivityRecord(
        { ...this.data.activities[idx], ...updated, id: Number(id) },
        idx
      );
      this.save();
    }
  },

  deleteActivity(id) {
    this.data.activities = this.data.activities.filter(x => x.id !== Number(id));
    this.save();
  },

  // =========================================================
  // CRUD: RIWAYAT RAPAT (MEETING REPORTS) & AGENDA LINKING
  // =========================================================

  getReportById(repId) {
    return this.data.reports.find(r => String(r.id) === String(repId)) || null;
  },

  _bindReportToWebsiteAgenda(reportId, agendaRef) {
    // Unbind from any prior website agenda that no longer matches
    this.data.activities.forEach((act) => {
      act.reportIds = (act.reportIds || []).filter((rid) => rid !== reportId);
    });
    this.data.leadershipAgenda.forEach((lead) => {
      lead.reportIds = (lead.reportIds || []).filter((rid) => rid !== reportId);
    });

    if (!agendaRef) return;
    if (agendaRef.startsWith("act:")) {
      const actId = Number(agendaRef.slice(4));
      const act = this.data.activities.find((a) => a.id === actId);
      if (act) act.reportIds = [...new Set([...(act.reportIds || []), reportId])];
    } else if (agendaRef.startsWith("lead:")) {
      const leadId = Number(agendaRef.slice(5));
      const lead = this.data.leadershipAgenda.find((l) => l.id === leadId);
      if (lead) lead.reportIds = [...new Set([...(lead.reportIds || []), reportId])];
    }
  },

  addReport(payload, themeIds = [], inlineLinks = []) {
    const maxNum = this.data.reports.reduce((max, r) => {
      const n = parseInt(r.id, 10);
      return Number.isNaN(n) ? max : Math.max(max, n);
    }, 33);
    const nextId = String(maxNum + 1).padStart(3, "0");

    const newRep = normalizeReportRecord(
      { ...payload, id: nextId },
      this.data.reports.length,
      this.data.employees
    );
    this.data.reports.push(newRep);

    if (newRep.agendaRef) {
      this._bindReportToWebsiteAgenda(newRep.id, newRep.agendaRef);
    }

    if (Array.isArray(themeIds) && themeIds.length > 0) {
      this.setReportThemes(newRep.id, themeIds, false);
    }

    if (Array.isArray(inlineLinks)) {
      inlineLinks.forEach((lnk) => {
        if (lnk && lnk.targetId && lnk.targetId !== newRep.id) {
          this.addLink(
            {
              a: newRep.id,
              b: lnk.targetId,
              kind: lnk.kind || "irisan",
              strength: Number(lnk.strength) || 2,
              label: lnk.label || `Kaitan #${newRep.id} ↔ #${lnk.targetId}`,
              why: lnk.why || "Keterkaitan topik pembahasan antarrapat.",
              value: lnk.value || "",
              caution: lnk.caution || "Keterkaitan analitis tidak otomatis membuktikan kelanjutan mandat resmi."
            },
            false
          );
        }
      });
    }

    this.save();
    return newRep;
  },

  updateReport(repId, updated, themeIds = null, inlineLinks = null) {
    const idx = this.data.reports.findIndex(r => String(r.id) === String(repId));
    if (idx === -1) return null;
    const prev = this.data.reports[idx];
    const saved = normalizeReportRecord(
      { ...prev, ...updated, id: prev.id, subissues: updated.subissues !== undefined ? updated.subissues : prev.subissues },
      idx,
      this.data.employees
    );
    this.data.reports[idx] = saved;

    this._bindReportToWebsiteAgenda(saved.id, saved.agendaRef);

    if (Array.isArray(themeIds)) {
      this.setReportThemes(saved.id, themeIds, false);
    }

    if (Array.isArray(inlineLinks)) {
      inlineLinks.forEach((lnk) => {
        if (lnk && lnk.targetId && lnk.targetId !== saved.id) {
          this.addLink(
            {
              a: saved.id,
              b: lnk.targetId,
              kind: lnk.kind || "irisan",
              strength: Number(lnk.strength) || 2,
              label: lnk.label || `Kaitan #${saved.id} ↔ #${lnk.targetId}`,
              why: lnk.why || "Keterkaitan topik pembahasan antarrapat.",
              value: lnk.value || "",
              caution: lnk.caution || "Keterkaitan analitis tidak otomatis membuktikan kelanjutan mandat resmi."
            },
            false
          );
        }
      });
    }

    this.save();
    return saved;
  },

  deleteReport(repId) {
    const target = String(repId);
    this.data.reports = this.data.reports.filter(r => String(r.id) !== target);
    this.data.links = this.data.links.filter(l => l.a !== target && l.b !== target);
    this.data.themes.forEach((t) => {
      t.members = (t.members || []).filter(m => m !== target);
    });
    this._bindReportToWebsiteAgenda(target, "");
    if (this.data.customGraphPositions) {
      delete this.data.customGraphPositions[target];
    }
    this.save();
  },

  // =========================================================
  // CRUD: LINKAGE GRAPH EDGES (LINKS) & THEMES
  // =========================================================

  getLinkById(linkId) {
    return this.data.links.find(l => String(l.id) === String(linkId)) || null;
  },

  addLink(payload, persist = true) {
    const maxNum = this.data.links.reduce((max, l) => {
      const m = String(l.id || "").match(/\d+/);
      return m ? Math.max(max, parseInt(m[0], 10)) : max;
    }, 128);
    const nextId = `L${String(maxNum + 1).padStart(3, "0")}`;
    const newLink = normalizeLinkRecord({ ...payload, id: nextId }, this.data.links.length);
    if (!newLink.a || !newLink.b || newLink.a === newLink.b) return null;
    this.data.links.push(newLink);
    if (persist) this.save();
    return newLink;
  },

  updateLink(linkId, updated) {
    const idx = this.data.links.findIndex(l => String(l.id) === String(linkId));
    if (idx === -1) return null;
    const merged = normalizeLinkRecord({ ...this.data.links[idx], ...updated, id: String(linkId) }, idx);
    if (!merged.a || !merged.b || merged.a === merged.b) return null;
    this.data.links[idx] = merged;
    this.save();
    return merged;
  },

  deleteLink(linkId) {
    this.data.links = this.data.links.filter(l => String(l.id) !== String(linkId));
    this.save();
  },

  getThemeById(themeId) {
    return this.data.themes.find(t => String(t.id) === String(themeId)) || null;
  },

  setReportThemes(reportId, selectedThemeIds = [], persist = true) {
    const target = String(reportId);
    const selectedSet = new Set(selectedThemeIds.map(String));
    this.data.themes.forEach((theme) => {
      const has = (theme.members || []).includes(target);
      if (selectedSet.has(theme.id) && !has) {
        theme.members = [...(theme.members || []), target];
      } else if (!selectedSet.has(theme.id) && has) {
        theme.members = (theme.members || []).filter(m => m !== target);
      }
    });
    if (persist) this.save();
  },

  saveTheme(payload) {
    if (payload.id) {
      const idx = this.data.themes.findIndex(t => t.id === payload.id);
      if (idx !== -1) {
        this.data.themes[idx] = normalizeThemeRecord({ ...this.data.themes[idx], ...payload }, idx);
        this.save();
        return this.data.themes[idx];
      }
    }
    const maxNum = this.data.themes.reduce((max, t) => {
      const m = String(t.id || "").match(/\d+/);
      return m ? Math.max(max, parseInt(m[0], 10)) : max;
    }, 24);
    const nextId = `T${String(maxNum + 1).padStart(2, "0")}`;
    const created = normalizeThemeRecord({ ...payload, id: nextId }, this.data.themes.length);
    this.data.themes.push(created);
    this.save();
    return created;
  },

  deleteTheme(themeId) {
    this.data.themes = this.data.themes.filter(t => String(t.id) !== String(themeId));
    this.save();
  },

  saveGraphNodePosition(repId, x, y) {
    if (!this.data.customGraphPositions) this.data.customGraphPositions = {};
    this.data.customGraphPositions[String(repId)] = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
    this.save();
  },

  resetGraphNodePositions() {
    this.data.customGraphPositions = {};
    this.save();
  },

  // =========================================================
  // GOOGLE SHEETS LIVE CONFIGURATION & SYNC ENGINE
  // =========================================================

  updateGSheetConfig(patch) {
    this.data.gsheetConfig = normalizeGSheetConfig({
      ...(this.data.gsheetConfig || DEFAULT_GSHEET_CONFIG),
      ...patch
    });
    this.save();
    return this.data.gsheetConfig;
  },

  async syncFromGoogleSheet(overrideCfg = null) {
    const cfg = normalizeGSheetConfig({
      ...(this.data.gsheetConfig || DEFAULT_GSHEET_CONFIG),
      ...(overrideCfg || {})
    });
    this.data.gsheetConfig = cfg;

    if (!cfg.spreadsheetId && !cfg.appsScriptUrl) {
      throw new Error("Masukkan URL atau ID Google Spreadsheet terlebih dahulu.");
    }

    const employees = this.data.employees || [];
    const syncedParts = [];

    if (cfg.appsScriptUrl) {
      const res = await fetch(`${cfg.appsScriptUrl}${cfg.appsScriptUrl.includes("?") ? "&" : "?"}_ts=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Apps Script HTTP ${res.status}`);
      const payload = await res.json();
      if (cfg.syncActivities && Array.isArray(payload.activities)) {
        this.data.activities = parseSheetActivitiesRows(payload.activities, employees, this.data.activities);
        syncedParts.push(`${this.data.activities.length} Agenda`);
      }
      if (cfg.syncLeadership && Array.isArray(payload.leadership)) {
        this.data.leadershipAgenda = parseSheetLeadershipRows(payload.leadership, employees, this.data.leadershipAgenda);
        syncedParts.push(`${this.data.leadershipAgenda.length} Agenda Pimpinan`);
      }
      if (cfg.syncAttendance && Array.isArray(payload.attendance)) {
        const att = parseSheetAttendanceRows(payload.attendance, employees);
        if (att) {
          this.data.attendanceSummary = att.attendanceSummary;
          this.data.extraAttendance = att.extraAttendance;
          if (att.chiefStatus) this.data.pimpinanProfile.status = att.chiefStatus;
          syncedParts.push("Daftar Hadir");
        }
      }
    } else {
      const jobs = [];
      if (cfg.syncActivities) {
        jobs.push(
          fetchGoogleSheetTabRows(cfg.spreadsheetId, cfg.sheetTabActivities).then((rows) => {
            this.data.activities = parseSheetActivitiesRows(rows, employees, this.data.activities);
            syncedParts.push(`${this.data.activities.length} Agenda`);
          })
        );
      }
      if (cfg.syncLeadership) {
        jobs.push(
          fetchGoogleSheetTabRows(cfg.spreadsheetId, cfg.sheetTabLeadership).then((rows) => {
            this.data.leadershipAgenda = parseSheetLeadershipRows(rows, employees, this.data.leadershipAgenda);
            syncedParts.push(`${this.data.leadershipAgenda.length} Agenda Pimpinan`);
          })
        );
      }
      if (cfg.syncAttendance) {
        jobs.push(
          fetchGoogleSheetTabRows(cfg.spreadsheetId, cfg.sheetTabAttendance).then((rows) => {
            const att = parseSheetAttendanceRows(rows, employees);
            if (att) {
              this.data.attendanceSummary = att.attendanceSummary;
              this.data.extraAttendance = att.extraAttendance;
              if (att.chiefStatus) this.data.pimpinanProfile.status = att.chiefStatus;
              syncedParts.push("Daftar Hadir");
            }
          })
        );
      }
      await Promise.all(jobs);
    }

    (this.data.reports || []).forEach((rep) => {
      if (rep.agendaRef) {
        this._bindReportToWebsiteAgenda(rep.id, rep.agendaRef);
      }
    });

    const now = new Date();
    const stamp = `${getLocalISODate(now)} ${secondsToHMS(now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds())}`;
    this.data.gsheetConfig.lastSyncAt = stamp;
    this.data.gsheetConfig.lastSyncStatus = "ok";
    this.data.gsheetConfig.lastSyncMessage = `Tersinkron (${syncedParts.join(" • ")})`;
    this.save();
    return this.data.gsheetConfig;
  }
};
