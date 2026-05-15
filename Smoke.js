function smokeListSourceCalendar() {
  var props = PropertiesService.getScriptProperties();
  var fromProp = props.getProperty('CALSYNC_SMOKE_SOURCE_CALENDAR_ID');
  var calendarId =
    fromProp != null && String(fromProp).trim()
      ? String(fromProp).trim()
      : (SMOKE_SOURCE_CALENDAR_ID || '').toString().trim();
  if (!calendarId) {
    Logger.log('smokeListSourceCalendar: ERROR — set CALSYNC_SMOKE_SOURCE_CALENDAR_ID or SMOKE_SOURCE_CALENDAR_ID in Config.js before running.');
    return;
  }

  var cfg = getMergedConfig_();
  var window = computeSyncWindowIso_(cfg.horizonDays);
  var timeMin = window.timeMin;
  var timeMax = window.timeMax;

  var response = calendarApiWithRetry_(
    'events.list(smoke)',
    function () {
      return Calendar.Events.list(calendarId, {
        timeMin: timeMin,
        timeMax: timeMax,
        singleEvents: true,
        maxResults: 50
      });
    },
    cfg
  );

  var items = response.items || [];
  Logger.log('smokeListSourceCalendar: eventCount=' + items.length + ' calendarId=' + calendarId + ' timeMin=' + timeMin + ' timeMax=' + timeMax);
}
