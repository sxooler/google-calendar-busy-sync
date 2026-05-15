function sync(calendarId, primaryEventTitle, cfg) {
  vlog_(cfg, 'sync begin calendarId=' + calendarId);

  var targetCal =
    cfg.targetCalendarId != null && String(cfg.targetCalendarId).trim()
      ? String(cfg.targetCalendarId).trim()
      : 'primary';

  var window = computeSyncWindowIso_(cfg.horizonDays);
  var timeMin = window.timeMin;
  var timeMax = window.timeMax;

  var sourceEvents = listAllEventsInWindow_(calendarId, timeMin, timeMax, cfg);
  var targetEvents = listAllEventsInWindow_(targetCal, timeMin, timeMax, cfg);

  var fpJson = computeSourceFingerprint_(sourceEvents);
  var stored = readFingerprintProp_(calendarId);
  if (stored && stored === fpJson) {
    Logger.log('sync skip:unchanged calendarId=' + calendarId);
    vlog_(cfg, 'op=sync skip:unchanged calendarId=' + calendarId);
    return { status: 'skip:unchanged', created: 0, updated: 0, deleted: 0 };
  }

  var byKey = {};
  var legacyCandidates = [];
  for (var ti = 0; ti < targetEvents.length; ti++) {
    var tev = targetEvents[ti];
    var priv = getPrivateExtended_(tev);
    if (priv[CAL_SYNC_SOURCE_PROP] === calendarId && priv[CAL_SYNC_KEY_PROP]) {
      byKey[priv[CAL_SYNC_KEY_PROP]] = tev;
    }
    if (tev.summary === primaryEventTitle && !priv[CAL_SYNC_KEY_PROP]) {
      legacyCandidates.push(tev);
    }
  }

  var sourceIds = {};
  for (var si = 0; si < sourceEvents.length; si++) {
    var se = sourceEvents[si];
    if (se.status !== 'cancelled') {
      sourceIds[se.id] = true;
    }
  }

  var listedInstanceCount = sourceEvents.length;
  vlog_(cfg, 'reconcile writes begin sourceCount=' + listedInstanceCount);

  var updatedCount = 0;
  var createdCount = 0;
  var deletedCount = 0;
  var matchedLegacyIds = {};

  for (var sxi = 0; sxi < sourceEvents.length; sxi++) {
    var sourceEvent = sourceEvents[sxi];
    if (sourceEvent.status === 'cancelled') {
      continue;
    }

    var match = byKey[sourceEvent.id];
    var legacyMatch = null;
    if (!match) {
      for (var li = 0; li < legacyCandidates.length; li++) {
        var cand = legacyCandidates[li];
        if (matchedLegacyIds[cand.id]) {
          continue;
        }
        if (eventsTimesEqual_(cand, sourceEvent)) {
          legacyMatch = cand;
          break;
        }
      }
    }

    var body = buildMirrorBody_(sourceEvent, primaryEventTitle, calendarId, cfg);

    if (match) {
      if (shouldSkipCreateForFilters_(sourceEvent, cfg)) {
        calendarApiWithRetry_(
          'events.remove',
          function () {
            return Calendar.Events.remove(targetCal, match.id);
          },
          cfg
        );
        deletedCount++;
        continue;
      }
      calendarApiWithRetry_(
        'events.patch',
        function () {
          return Calendar.Events.patch(body, targetCal, match.id);
        },
        cfg
      );
      updatedCount++;
    } else if (legacyMatch) {
      if (shouldSkipCreateForFilters_(sourceEvent, cfg)) {
        calendarApiWithRetry_(
          'events.remove',
          function () {
            return Calendar.Events.remove(targetCal, legacyMatch.id);
          },
          cfg
        );
        deletedCount++;
        continue;
      }
      calendarApiWithRetry_(
        'events.patch',
        function () {
          return Calendar.Events.patch(body, targetCal, legacyMatch.id);
        },
        cfg
      );
      matchedLegacyIds[legacyMatch.id] = true;
      updatedCount++;
    } else {
      if (shouldSkipCreateForFilters_(sourceEvent, cfg)) {
        continue;
      }
      calendarApiWithRetry_(
        'events.insert',
        function () {
          return Calendar.Events.insert(body, targetCal);
        },
        cfg
      );
      createdCount++;
    }
  }

  var keyList = Object.keys(byKey);
  for (var ki = 0; ki < keyList.length; ki++) {
    var key = keyList[ki];
    if (sourceIds[key]) {
      continue;
    }
    var tgt = byKey[key];
    calendarApiWithRetry_(
      'events.remove',
      function () {
        return Calendar.Events.remove(targetCal, tgt.id);
      },
      cfg
    );
    deletedCount++;
  }

  if (cfg.deleteUnmatchedLegacy) {
    for (var lgi = 0; lgi < legacyCandidates.length; lgi++) {
      var leg = legacyCandidates[lgi];
      if (matchedLegacyIds[leg.id]) {
        continue;
      }
      calendarApiWithRetry_(
        'events.remove',
        function () {
          return Calendar.Events.remove(targetCal, leg.id);
        },
        cfg
      );
      deletedCount++;
    }
  } else if (legacyCandidates.length > 0) {
    vlog_(cfg, 'legacy cleanup skipped (CALSYNC_DELETE_UNMATCHED_LEGACY not true)');
  }

  Logger.log('Target mirror events updated: ' + updatedCount);
  Logger.log('Target mirror events created: ' + createdCount);
  Logger.log('Target mirror events deleted: ' + deletedCount);

  writeFingerprintProp_(calendarId, fpJson);
  return { status: 'ok', created: createdCount, updated: updatedCount, deleted: deletedCount };
}

function syncAll() {
  var cfg = getMergedConfig_();
  var sources = cfg.sources;
  if (sources === null) {
    Logger.log('syncAll: no sources configured (CALSYNC_SOURCES_JSON parse error)');
    return;
  }
  if (sources.length === 0) {
    Logger.log('syncAll: no sources configured');
    return;
  }

  var rows = [];
  for (var i = 0; i < sources.length; i++) {
    var sid = sources[i].id;
    if (cfg.minRunIntervalMinutes > 0) {
      var rawLast = getScriptProp_(propKeyForCalendarId_(sid, CALSYNC_LAST_OK_PREFIX));
      var lastOk = parseInt(String(rawLast || ''), 10);
      if (!isNaN(lastOk) && lastOk > 0) {
        var minMs = cfg.minRunIntervalMinutes * 60 * 1000;
        var elapsed = Date.now() - lastOk;
        if (elapsed < minMs) {
          var remainingMs = minMs - elapsed;
          Logger.log('syncAll skip:throttle calendarId=' + sid);
          vlog_(
            cfg,
            'op=syncAll skip:throttle calendarId=' + sid + ' remainingMs=' + remainingMs
          );
          rows.push({
            calendarId: sid,
            status: 'skip:throttle',
            created: 0,
            updated: 0,
            deleted: 0
          });
          continue;
        }
      }
    }
    try {
      var r = sync(sid, sources[i].title, cfg);
      setScriptProp_(propKeyForCalendarId_(sid, CALSYNC_LAST_OK_PREFIX), String(Date.now()));
      rows.push({
        calendarId: sid,
        status: r.status,
        created: r.created != null ? r.created : 0,
        updated: r.updated != null ? r.updated : 0,
        deleted: r.deleted != null ? r.deleted : 0
      });
    } catch (e) {
      Logger.log('syncAll: calendarId=' + sid + ' error=' + (e && e.message ? e.message : String(e)));
      rows.push({
        calendarId: sid,
        status: 'err',
        created: 0,
        updated: 0,
        deleted: 0,
        errorMessage: e && e.message ? e.message : String(e)
      });
    }
  }

  var n = rows.length;
  var ok = 0;
  var st = 0;
  var su = 0;
  var er = 0;
  var sumC = 0;
  var sumU = 0;
  var sumD = 0;
  for (var j = 0; j < rows.length; j++) {
    var row = rows[j];
    if (row.status === 'ok') {
      ok++;
    } else if (row.status === 'skip:throttle') {
      st++;
    } else if (row.status === 'skip:unchanged') {
      su++;
    } else if (row.status === 'err') {
      er++;
    }
    sumC += row.created || 0;
    sumU += row.updated || 0;
    sumD += row.deleted || 0;
  }

  var detailParts = [];
  for (var k = 0; k < rows.length; k++) {
    var rr = rows[k];
    var tok =
      rr.calendarId +
      ':' +
      rr.status +
      ':c' +
      (rr.created || 0) +
      ':u' +
      (rr.updated || 0) +
      ':d' +
      (rr.deleted || 0);
    detailParts.push(tok);
  }
  Logger.log('[CALSYNC_DETAIL] ' + detailParts.join(';'));
  Logger.log(
    '[CALSYNC_SUMMARY] sources=' +
      n +
      ' ok=' +
      ok +
      ' skip:throttle=' +
      st +
      ' skip:unchanged=' +
      su +
      ' err=' +
      er +
      ' created=' +
      sumC +
      ' updated=' +
      sumU +
      ' deleted=' +
      sumD
  );
}
