function extractGoogleApiError_(e) {
  var httpCode = 0;
  var reason = '';
  var msg = e && e.message ? String(e.message) : String(e);
  var d = e && e.details;
  if (typeof d === 'string') {
    try {
      d = JSON.parse(d);
    } catch (x) {
      d = null;
    }
  }
  if (d && typeof d === 'object') {
    if (d.code != null) {
      httpCode = parseInt(String(d.code), 10) || 0;
    }
    if (d.errors && d.errors.length && d.errors[0] && d.errors[0].reason) {
      reason = String(d.errors[0].reason);
    }
  }
  if (!httpCode) {
    var m = msg.match(/(?:returned code|status:)\s*(\d{3})\b/i);
    if (!m) {
      m = msg.match(/\b(\d{3})\b/);
    }
    if (m) {
      httpCode = parseInt(m[m.length - 1], 10) || 0;
    }
  }
  return { httpCode: httpCode, reason: reason, message: msg };
}

function isTransientCalendarError_(info, opName) {
  var code = info.httpCode;
  var r = (info.reason || '').toLowerCase();
  var msg = (info.message || '').toLowerCase();

  if (code === 429 || code === 408) {
    return true;
  }
  if (code === 502 || code === 503 || code === 504) {
    return true;
  }
  if (code === 403) {
    if (r === 'quotaexceeded' || r === 'forbiddenfornonorganizer') {
      return false;
    }
    if (r === 'ratelimitexceeded' || r === 'userratelimitexceeded') {
      return true;
    }
    // Message fallback when errors[].reason is missing
    if (
      msg.indexOf('quotaexceeded') === -1 &&
      msg.indexOf('calendar usage limits exceeded') === -1 &&
      msg.indexOf('forbiddenfornonorganizer') === -1
    ) {
      if (
        msg.indexOf('userratelimitexceeded') !== -1 ||
        msg.indexOf('ratelimitexceeded') !== -1 ||
        msg.indexOf('user rate limit exceeded') !== -1 ||
        msg.indexOf('rate limit exceeded') !== -1
      ) {
        return true;
      }
    }
  }
  if (code === 500 && (!r || r === 'backenderror')) {
    return true;
  }
  if (code === 404 && opName.indexOf('events.list') === 0) {
    return true;
  }
  if (msg.indexOf('service invoked too many times: calendar') !== -1) {
    return true;
  }
  if (code === 400 || code === 401) {
    return false;
  }
  if (code === 409 && r === 'duplicate') {
    return false;
  }
  if (code === 412 && r === 'conditionnotmet') {
    return false;
  }
  return false;
}

function calendarApiWithRetry_(opName, fn, cfg) {
  var attempt;
  for (attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return fn();
    } catch (e) {
      if (attempt >= MAX_ATTEMPTS) {
        throw e;
      }
      var info = extractGoogleApiError_(e);
      if (!isTransientCalendarError_(info, opName)) {
        throw e;
      }
      var delayMs = Math.min(
        RETRY_MAX_DELAY_MS,
        Math.round(
          RETRY_BASE_MS * Math.pow(RETRY_MULTIPLIER, attempt - 1) * (1 + (Math.random() * 2 - 1) * 0.2)
        )
      );
      vlog_(cfg, 'retry op=' + opName + ' attempt=' + attempt + ' sleepMs=' + delayMs + ' reason=' + (info.reason || ''));
      Utilities.sleep(delayMs);
    }
  }
}

function computeSourceFingerprint_(sourceEvents) {
  var maxUpdatedMs = 0;
  var nonCancelledCount = 0;
  for (var i = 0; i < sourceEvents.length; i++) {
    var e = sourceEvents[i];
    if (e.status !== 'cancelled') {
      nonCancelledCount++;
    }
    if (e.updated) {
      var t = new Date(e.updated).getTime();
      if (!isNaN(t) && t > maxUpdatedMs) {
        maxUpdatedMs = t;
      }
    }
  }
  return JSON.stringify({ maxUpdatedMs: maxUpdatedMs, nonCancelledCount: nonCancelledCount });
}

function readFingerprintProp_(calendarId) {
  var key = propKeyForCalendarId_(calendarId, CALSYNC_FP_PREFIX);
  var s = getScriptProp_(key);
  return s != null ? String(s) : '';
}

function writeFingerprintProp_(calendarId, json) {
  var key = propKeyForCalendarId_(calendarId, CALSYNC_FP_PREFIX);
  setScriptProp_(key, json);
}

function computeSyncWindowIso_(horizonDays) {
  var days = horizonDays;
  if (days == null || isNaN(days)) {
    days = 7;
  }
  var today = new Date();
  var enddate = new Date();
  enddate.setDate(today.getDate() + days);
  return {
    timeMin: today.toISOString(),
    timeMax: enddate.toISOString()
  };
}

function buildMirrorDescription_(sourceEvent, mode) {
  if (mode === 'summary') {
    return sourceEvent.summary ? String(sourceEvent.summary) : '';
  }
  if (mode === 'full') {
    var parts = [];
    if (sourceEvent.summary) {
      parts.push(String(sourceEvent.summary));
    }
    if (sourceEvent.description) {
      parts.push(String(sourceEvent.description));
    }
    return parts.join('\n\n');
  }
  return '';
}

function listAllEventsInWindow_(calendarId, timeMinIso, timeMaxIso, cfg) {
  vlog_(cfg, 'list start calendarId=' + calendarId + ' timeMin=' + timeMinIso + ' timeMax=' + timeMaxIso);
  var all = [];
  var pageToken;
  do {
    var req = {
      timeMin: timeMinIso,
      timeMax: timeMaxIso,
      singleEvents: true,
      maxResults: 2500
    };
    if (pageToken) {
      req.pageToken = pageToken;
    }
    var response = calendarApiWithRetry_(
      'events.list',
      function () {
        return Calendar.Events.list(calendarId, req);
      },
      cfg
    );
    var items = response.items || [];
    for (var i = 0; i < items.length; i++) {
      all.push(items[i]);
    }
    pageToken = response.nextPageToken;
  } while (pageToken);
  return all;
}

function getPrivateExtended_(event) {
  var ep = event.extendedProperties;
  if (!ep || !ep.private) {
    return {};
  }
  return ep.private;
}

function buildMirrorBody_(sourceEvent, primaryEventTitle, sourceCalendarId, cfg) {
  var priv = {};
  priv[CAL_SYNC_KEY_PROP] = sourceEvent.id;
  priv[CAL_SYNC_SOURCE_PROP] = sourceCalendarId;
  var mode = cfg && cfg.mirrorDescriptionMode ? cfg.mirrorDescriptionMode : 'full';
  return {
    summary: primaryEventTitle,
    description: buildMirrorDescription_(sourceEvent, mode),
    visibility: 'private',
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: priv },
    start: sourceEvent.start,
    end: sourceEvent.end
  };
}

function isAllDayStart_(start) {
  return !!(start && start.date && !start.dateTime);
}

function isWeekdayInstantFromStart_(start) {
  if (!start || !start.dateTime) {
    return false;
  }
  var d = new Date(start.dateTime);
  var n = d.getDay();
  return n >= 1 && n <= 5;
}

function isWeekdayForCreate_(start) {
  if (!start) {
    return false;
  }
  if (start.date && !start.dateTime) {
    var parts = String(start.date).split('-');
    if (parts.length !== 3) {
      return false;
    }
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10) - 1;
    var d = parseInt(parts[2], 10);
    var dt = new Date(Date.UTC(y, m, d));
    var n = dt.getUTCDay();
    return n >= 1 && n <= 5;
  }
  return isWeekdayInstantFromStart_(start);
}

function shouldSkipCreateForFilters_(sourceEvent, cfg) {
  if (cfg.busyOnly && sourceEvent.transparency === 'transparent') {
    return true;
  }
  if (!cfg.includeAllDay && isAllDayStart_(sourceEvent.start)) {
    return true;
  }
  if (!cfg.includeWeekends && !isWeekdayForCreate_(sourceEvent.start)) {
    return true;
  }
  return false;
}

function eventsTimesEqual_(a, b) {
  var as = a.start || {};
  var ae = a.end || {};
  var bs = b.start || {};
  var be = b.end || {};
  if (as.dateTime && ae.dateTime && bs.dateTime && be.dateTime) {
    return as.dateTime === bs.dateTime && ae.dateTime === be.dateTime;
  }
  if (as.date && ae.date && bs.date && be.date) {
    return as.date === bs.date && ae.date === be.date;
  }
  return false;
}
