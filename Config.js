var SMOKE_SOURCE_CALENDAR_ID = 'primary'; // CHANGE — operator must set to a calendar ID they can read (e.g. 'primary' or 'name@group.calendar.google.com')

var CAL_SYNC_KEY_PROP = 'CalSyncKey';
var CAL_SYNC_SOURCE_PROP = 'CalSyncSource';

/** Script property prefix + base64(calendarId) for per-source fingerprints. */
var CALSYNC_FP_PREFIX = 'CALSYNC_FP__';
/** Script property prefix + base64(calendarId) for per-source last successful sync epoch ms. */
var CALSYNC_LAST_OK_PREFIX = 'CALSYNC_LAST_OK__';

var MAX_ATTEMPTS = 3;
var RETRY_BASE_MS = 1000;
var RETRY_MULTIPLIER = 4;
var RETRY_MAX_DELAY_MS = 8000;

function parseBoolFromProperty_(s) {
  if (s == null) {
    return false;
  }
  return String(s).trim().toLowerCase() === 'true';
}

function parseHorizonDays_(raw) {
  if (raw == null || String(raw).trim() === '') {
    return 7;
  }
  var n = parseInt(String(raw).trim(), 10);
  if (isNaN(n)) {
    Logger.log('CALSYNC_HORIZON_DAYS clamp: NaN -> 1');
    return 1;
  }
  if (n < 1) {
    Logger.log('CALSYNC_HORIZON_DAYS clamp: ' + n + ' -> 1');
    return 1;
  }
  if (n > 366) {
    Logger.log('CALSYNC_HORIZON_DAYS clamp: ' + n + ' -> 366');
    return 366;
  }
  return n;
}

function parseMirrorDescriptionMode_(raw) {
  if (raw == null || String(raw).trim() === '') {
    return 'full';
  }
  var mode = String(raw).trim().toLowerCase();
  if (mode === 'none' || mode === 'summary' || mode === 'full') {
    return mode;
  }
  Logger.log('CALSYNC_MIRROR_DESCRIPTION clamp: invalid -> none');
  return 'none';
}

function parseMinRunIntervalMinutes_(raw) {
  if (raw == null || String(raw).trim() === '') {
    return 0;
  }
  var n = parseInt(String(raw).trim(), 10);
  if (isNaN(n)) {
    return 0;
  }
  if (n < 0) {
    Logger.log('CALSYNC_MIN_RUN_INTERVAL clamp: negative -> 0');
    return 0;
  }
  return n;
}

function getScriptProp_(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function setScriptProp_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, value);
}

function vlog_(cfg, msg) {
  if (cfg && cfg.verbose) {
    Logger.log('[CALSYNC_VERBOSE] ' + msg);
  }
}

function propKeyForCalendarId_(calendarId, prefix) {
  return prefix + Utilities.base64EncodeWebSafe(String(calendarId));
}

function parseSourcesJson_(raw) {
  if (raw == null) {
    return [];
  }
  var str = String(raw).trim();
  if (str === '') {
    return [];
  }
  var parsed;
  try {
    parsed = JSON.parse(str);
  } catch (e) {
    Logger.log('CALSYNC_SOURCES_JSON parse error: ' + (e && e.message ? e.message : String(e)));
    return null;
  }
  if (!Array.isArray(parsed)) {
    Logger.log('CALSYNC_SOURCES_JSON parse error: expected JSON array');
    return null;
  }
  var out = [];
  for (var i = 0; i < parsed.length; i++) {
    var row = parsed[i];
    if (!row || typeof row !== 'object') {
      Logger.log('CALSYNC_SOURCES_JSON skip: index=' + i + ' reason=not_object');
      continue;
    }
    var id = row.id != null ? String(row.id).trim() : '';
    var title = row.title != null ? String(row.title) : '';
    if (!id) {
      Logger.log('CALSYNC_SOURCES_JSON skip: index=' + i + ' reason=empty_id');
      continue;
    }
    out.push({ id: id, title: title });
  }
  return out;
}

function getMergedConfig_() {
  var props = PropertiesService.getScriptProperties();
  var sources = parseSourcesJson_(props.getProperty('CALSYNC_SOURCES_JSON'));
  var rawHorizon = props.getProperty('CALSYNC_HORIZON_DAYS');
  var rawTarget = props.getProperty('CALSYNC_TARGET_CALENDAR_ID');
  var target = rawTarget != null ? String(rawTarget).trim() : '';
  if (!target) {
    target = 'primary';
  }
  return {
    sources: sources,
    horizonDays: parseHorizonDays_(rawHorizon),
    targetCalendarId: target,
    includeAllDay: parseBoolFromProperty_(props.getProperty('CALSYNC_INCLUDE_ALL_DAY')),
    includeWeekends: parseBoolFromProperty_(props.getProperty('CALSYNC_INCLUDE_WEEKENDS')),
    busyOnly: parseBoolFromProperty_(props.getProperty('CALSYNC_BUSY_ONLY')),
    mirrorDescriptionMode: parseMirrorDescriptionMode_(props.getProperty('CALSYNC_MIRROR_DESCRIPTION')),
    minRunIntervalMinutes: parseMinRunIntervalMinutes_(props.getProperty('CALSYNC_MIN_RUN_INTERVAL_MINUTES')),
    deleteUnmatchedLegacy: parseBoolFromProperty_(props.getProperty('CALSYNC_DELETE_UNMATCHED_LEGACY')),
    verbose: parseBoolFromProperty_(props.getProperty('CALSYNC_VERBOSE'))
  };
}
