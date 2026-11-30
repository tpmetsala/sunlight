// sun.js — sunrise / sunset and nautical twilight calculations.
//
// Uses the classic "sunrise equation" (simplified Meeus solar position):
// mean anomaly -> equation of center -> ecliptic longitude -> declination,
// plus the equation of time for the transit (solar noon). Accuracy is well
// within the few-minutes requirement (typically < 1 min in Finland).
//
// Returns instants (Date objects). Formatting/timezone handling belongs to
// the UI layer (app.js always renders in Europe/Helsinki).

"use strict";

const DEG = Math.PI / 180;

// Standard altitude for sunrise/sunset: atmospheric refraction (-0.566 deg)
// plus the sun's semidiameter (-0.267 deg).
const ALT_RISE_SET = -0.833;
// Nautical twilight: centre of the sun at -12 degrees.
const ALT_NAUTICAL = -12;

function norm360(x) {
  x %= 360;
  return x < 0 ? x + 360 : x;
}

function norm180(x) {
  x = norm360(x);
  return x > 180 ? x - 360 : x;
}

// Solar declination (deg) and equation of time (minutes) for a UT timestamp (ms).
function sunParams(ms) {
  const jd = ms / 86400000 + 2440587.5; // Julian date
  const n = jd - 2451545.0;             // days since J2000
  const L = norm360(280.46 + 0.9856474 * n);                                   // mean longitude, deg
  const g = norm360(356.047 + 0.98560028 * n);                                 // mean anomaly, deg
  const lam = norm360(L + 1.915 * Math.sin(g * DEG) + 0.020 * Math.sin(2 * g * DEG)); // apparent ecliptic longitude, deg
  const eps = 23.439 - 0.0000004 * n;                                          // obliquity of the ecliptic, deg
  const dec = Math.asin(Math.sin(eps * DEG) * Math.sin(lam * DEG)) / DEG;      // declination
  const alpha = Math.atan2(Math.cos(eps * DEG) * Math.sin(lam * DEG), Math.cos(lam * DEG)) / DEG; // right ascension
  const eqTime = 4 * norm180(L - alpha);                                       // equation of time, minutes
  return { dec, eqTime };
}

// Local solar transit (solar noon) in minutes east of 00:00 UTC of the given UTC day.
// May lie outside [0, 1440] for extreme longitudes; all callers handle that.
function solarNoonMin(msDay0, lon) {
  let t = 720 - 4 * lon; // first guess: mean solar noon
  for (let i = 0; i < 2; i++) {
    t = 720 - 4 * lon - sunParams(msDay0 + t * 60000).eqTime;
  }
  return t;
}

// Times (ms) when the sun crosses altitude altDeg on the UTC day msDay0.
// Returns { beginMs, endMs } — begin = crossing before solar noon, end = after —
// or { status: "always-below" | "always-above" } when there is no crossing.
function crossingsAtAltitude(msDay0, lat, lon, altDeg) {
  const noon = solarNoonMin(msDay0, lon);
  const sinLat = Math.sin(lat * DEG), cosLat = Math.cos(lat * DEG), sinAlt = Math.sin(altDeg * DEG);

  function halfDayMinutes(dec) {
    const c = (sinAlt - sinLat * Math.sin(dec * DEG)) / (cosLat * Math.cos(dec * DEG));
    if (c >= 1) return "always-below"; // sun stays below this altitude all day
    if (c <= -1) return "always-above"; // sun stays above this altitude all day
    return Math.acos(c) / DEG * 4;      // hour angle -> minutes (4 min per degree)
  }

  // Pass 1: declination at solar noon.
  let h = halfDayMinutes(sunParams(msDay0 + noon * 60000).dec);
  if (typeof h === "string") return { status: h };
  const b0 = noon - h, e0 = noon + h;

  // Pass 2: refine with the declination evaluated at each crossing itself
  // (declination changes fastest near the equinoxes; this keeps high latitudes accurate).
  const hB = halfDayMinutes(sunParams(msDay0 + b0 * 60000).dec);
  const hE = halfDayMinutes(sunParams(msDay0 + e0 * 60000).dec);
  if (typeof hB === "string" || typeof hE === "string") return { status: typeof hB === "string" ? hB : hE };

  return { beginMs: msDay0 + (noon - hB) * 60000, endMs: msDay0 + (noon + hE) * 60000 };
}

// Main entry: for a calendar date (y, m 1-12, d) and location (deg, lon east-positive)
// return the four instants, or null with a status when the sun does not cross the altitude.
function sunEvents(y, m, d, lat, lon) {
  const msDay0 = Date.UTC(y, m - 1, d);
  const rs = crossingsAtAltitude(msDay0, lat, lon, ALT_RISE_SET);
  const nt = crossingsAtAltitude(msDay0, lat, lon, ALT_NAUTICAL);
  return {
    sunrise: rs.beginMs != null ? new Date(rs.beginMs) : null,
    sunset: rs.endMs != null ? new Date(rs.endMs) : null,
    riseSetStatus: rs.status || null, // "always-below" = polar night, "always-above" = midnight sun
    nauticalBegin: nt.beginMs != null ? new Date(nt.beginMs) : null,
    nauticalEnd: nt.endMs != null ? new Date(nt.endMs) : null,
    nauticalStatus: nt.status || null,
  };
}

if (typeof window !== "undefined") {
  window.sunEvents = sunEvents;
}
if (typeof module !== "undefined") {
  module.exports = { sunEvents };
}
