/**
 * Shared date display helpers — the whole app shows dates as DD.MM.YYYY, never
 * the raw "YYYY-MM-DD" storage/input format.
 */

// Extracted via regex rather than `new Date(str)` so a plain "YYYY-MM-DD" (no
// time part) can't shift a day under UTC-parsing + local-timezone rendering.
"use strict";

Object.defineProperty(exports, "__esModule", {
  value: true
});
exports.formatDate = formatDate;
exports.formatDateTime = formatDateTime;
var ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;

function formatDate(input) {
  if (input == null || input === "") return "";
  if (typeof input === "string") {
    var m = input.match(ISO_DATE_RE);
    if (m) return m[3] + "." + m[2] + "." + m[1];
  }
  var d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return typeof input === "string" ? input : "";
  return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear();
}

function formatDateTime(input) {
  if (input == null || input === "") return "";
  var d = input instanceof Date ? input : new Date(input);
  if (isNaN(d.getTime())) return typeof input === "string" ? input : "";
  var time = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  return formatDate(d) + " " + time;
}