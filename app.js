// app.js — UI wiring: date input, geolocation, saved coordinates, rendering.
// All times are displayed in Finnish time (Europe/Helsinki), DST-aware,
// regardless of the visitor's own time zone.

"use strict";

const TIME_FMT = new Intl.DateTimeFormat(undefined, {
  timeZone: "Europe/Helsinki",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const COORDS_KEY = "sunlight.coords";

const $ = (id) => document.getElementById(id);
const dateInput = $("date");
const latInput = $("lat");
const lonInput = $("lon");
const statusEl = $("status");
const resultsEl = $("results");
const locationInfoEl = $("locationInfo");

// Currently used location. `label` describes where it came from.
let current = null;

// Today's date as seen in Helsinki (en-CA gives YYYY-MM-DD, matching <input type=date>).
function todayInHelsinki() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function setStatus(message) {
  statusEl.textContent = message;
}

function loadSavedCoords() {
  try {
    const raw = localStorage.getItem(COORDS_KEY);
    if (!raw) return null;
    const { lat, lon } = JSON.parse(raw);
    if (Number.isFinite(lat) && Number.isFinite(lon) &&
        lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return { lat, lon };
    }
  } catch { /* corrupted storage — ignore */ }
  return null;
}

function saveCoords(lat, lon) {
  try {
    localStorage.setItem(COORDS_KEY, JSON.stringify({ lat, lon }));
  } catch { /* private mode etc. — just don't persist */ }
}

function geolocate() {
  if (!("geolocation" in navigator)) {
    setStatus("Geolocation is not available in this browser. Enter coordinates manually.");
    return;
  }
  setStatus("Requesting your location…");
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      current = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        label: "your current location",
      };
      setStatus("");
      render();
    },
    (err) => {
      setStatus(`Could not get your location (${err.message}). Enter latitude and longitude manually below.`);
    },
    { timeout: 10000, maximumAge: 600000 }
  );
}

function formatDuration(minutes) {
  const m = Math.round(minutes);
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

// Row text when an event does not exist that day.
function polarNote(status, altDesc) {
  if (status === "always-below") return `never rises above ${altDesc} — 24 h darkness`;
  if (status === "always-above") return `never sinks below ${altDesc} — no darkness`;
  return "—";
}

function render() {
  if (!current) return;

  const [y, m, d] = dateInput.value.split("-").map(Number);
  if (!y) return;

  const ev = window.sunEvents(y, m, d, current.lat, current.lon);
  const f = (x) => (x ? TIME_FMT.format(x) : "—");

  const rows = [
    {
      label: "Nautical twilight begins",
      value: ev.nauticalBegin
        ? f(ev.nauticalBegin)
        : polarNote(ev.nauticalStatus, "−12°"),
    },
    {
      label: "Sunrise",
      value: ev.sunrise
        ? f(ev.sunrise)
        : polarNote(ev.riseSetStatus, "the horizon"),
    },
    {
      label: "Sunset",
      value: ev.sunset
        ? f(ev.sunset)
        : polarNote(ev.riseSetStatus, "the horizon"),
    },
    {
      label: "Nautical twilight ends",
      value: ev.nauticalEnd
        ? f(ev.nauticalEnd)
        : polarNote(ev.nauticalStatus, "−12°"),
    },
  ];

  let extra = "";
  if (ev.sunrise && ev.sunset) {
    const dayLen = (ev.sunset - ev.sunrise) / 60000;
    extra = `<p class="daylength">Day length: ${formatDuration(dayLen)}</p>`;
  }

  resultsEl.innerHTML = `
    <table>
      <tbody>
        ${rows.map((r) => `<tr><th>${r.label}</th><td>${r.value}</td></tr>`).join("")}
      </tbody>
    </table>
    ${extra}`;

  const latStr = `${Math.abs(current.lat).toFixed(2)}° ${current.lat >= 0 ? "N" : "S"}`;
  const lonStr = `${Math.abs(current.lon).toFixed(2)}° ${current.lon >= 0 ? "E" : "W"}`;
  locationInfoEl.textContent =
    `${dateInput.value} · ${latStr}, ${lonStr} (${current.label})`;
}

// ---- wiring ----

dateInput.value = todayInHelsinki();
dateInput.addEventListener("change", render);

$("useMyLocation").addEventListener("click", geolocate);

$("coordForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const lat = parseFloat(latInput.value);
  const lon = parseFloat(lonInput.value);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lon) || lon < -180 || lon > 180) {
    setStatus("Please enter valid coordinates: latitude −90…90, longitude −180…180.");
    return;
  }
  saveCoords(lat, lon);
  current = { lat, lon, label: "saved coordinates" };
  setStatus("Coordinates saved — they will be used next time you visit.");
  render();
});

// Startup: saved manual coordinates take priority; otherwise ask for location.
const saved = loadSavedCoords();
if (saved) {
  latInput.value = saved.lat;
  lonInput.value = saved.lon;
  current = { lat: saved.lat, lon: saved.lon, label: "saved coordinates" };
  render();
} else {
  geolocate();
}

// PWA: register the service worker (relative path → scope is the app's directory).
// Makes the page installable on Android and work fully offline.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* offline support unavailable */ });
}
