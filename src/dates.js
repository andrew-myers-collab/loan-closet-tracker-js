"use strict";
// Dates are ISO strings (YYYY-MM-DD). All math runs in UTC, so no time zone shifts a day.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86400000;

function toUtc(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

// Return true when the text is a real calendar date in the form YYYY-MM-DD.
function isIsoDate(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const t = new Date(toUtc(text));
  return t.getUTCFullYear() >= 1 && t.toISOString().slice(0, 10) === text;
}

function addDays(iso, days) {
  return new Date(toUtc(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(fromIso, toIso) {
  return Math.round((toUtc(toIso) - toUtc(fromIso)) / DAY_MS);
}

// "2026-03-02" -> "Mar 02"
function shortDate(iso) {
  const [, m, d] = iso.split("-");
  return `${MONTHS[Number(m) - 1]} ${d}`;
}

// "2026-06-01" -> "Jun 01, 2026"
function longDate(iso) {
  return `${shortDate(iso)}, ${iso.slice(0, 4)}`;
}

// The real date on this computer, as an ISO string.
function realToday() {
  const n = new Date();
  const pad = (v) => String(v).padStart(2, "0");
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
}

module.exports = { isIsoDate, addDays, daysBetween, shortDate, longDate, realToday };
