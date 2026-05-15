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

  var today = new Date();
  var enddate = new Date();
  enddate.setDate(today.getDate() + 7);

  var timeMin = today.toISOString();
  var timeMax = enddate.toISOString();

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
    null
  );

  var items = response.items || [];
  Logger.log('smokeListSourceCalendar: eventCount=' + items.length + ' calendarId=' + calendarId + ' timeMin=' + timeMin + ' timeMax=' + timeMax);
}
