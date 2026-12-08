// LiveTrack Fwd: emails a link to the custom tracker when Wahoo sends a LiveTrack email.
// Setup: paste into a project at script.google.com, set the three values below,
// run install() once and approve Gmail access.
const ME = 'you@example.com';
// One address or a comma-separated list in a single string, e.g.
// 'friend1@example.com, friend2@example.com'. Use '' to send only to ME.
const FRIENDS = 'friend@example.com';
const MY_NAME = 'FIRSTNAME LASTNAME'; // exactly as shown in your Wahoo LiveTrack email
const TRACKER = 'https://halfassedapps.github.io/wahoo-livetrack/?t=';
const LOGO_URL = 'https://halfassedapps.github.io/wahoo-livetrack/icons/powered-by.png';

function install() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'checkLiveTrack')
    .forEach(t => ScriptApp.deleteTrigger(t));
  check_(false); // mark existing emails as seen
  ScriptApp.newTrigger('checkLiveTrack').timeBased().everyMinutes(1).create();
}

function checkLiveTrack() { check_(true); }

function check_(send) {
  const props = PropertiesService.getScriptProperties();
  const seen = JSON.parse(props.getProperty('seen') || '[]');
  const sent = JSON.parse(props.getProperty('sent') || '[]'); // ride ID + day
  const q = 'from:no-reply@wahooligan.com subject:"Wahoo Live Track" newer_than:1d';

  GmailApp.search(q).forEach(thread => thread.getMessages().forEach(msg => {
    if (!msg.getFrom().includes('no-reply@wahooligan.com')) return;
    if (seen.includes(msg.getId())) return;
    const m = msg.getBody().match(/wahooligan\.com\/users\/live\/([A-Za-z0-9_-]+)/);
    if (m && send) {
      // One email per ride ID per day.
      const key = m[1] + ' ' + Utilities.formatDate(msg.getDate(), 'America/New_York', 'yyyy-MM-dd');
      if (!sent.includes(key)) {
        sendLink_(msg, m[1]);
        sent.push(key);
        props.setProperty('sent', JSON.stringify(sent.slice(-100)));
      }
    }
    seen.push(msg.getId());
    props.setProperty('seen', JSON.stringify(seen.slice(-200)));
  }));
}

function sendLink_(msg, rideId) {
  const url = TRACKER + rideId;
  const who = msg.getPlainBody()
    .match(/([^\r\n]+?)\s+is\s+(?:currently\s+working\s+out|starting\s+an\s+activity)/);
  const name = (who ? who[1].trim() : 'A rider').replace(/[<>&"]/g, '');

  // My rides go to me and my friends; everyone else's come only to me.
  const to = name.toUpperCase() === MY_NAME.toUpperCase() ? [ME, FRIENDS].filter(Boolean).join(', ') : ME;

  GmailApp.sendEmail(to, 'LiveTrack: ' + name, name + ' is riding. Follow along: ' + url, {
    htmlBody:
      '<div style="font-family:Arial,sans-serif;text-align:center;padding:24px">' +
      '<a href="' + url + '"><img src="' + LOGO_URL + '" width="320" alt="LiveTrack by Half Assed Apps" style="border:0"></a>' +
      '<p style="font-size:18px">' + name + ' is riding.</p>' +
      '<p><a href="' + url + '" style="display:inline-block;background:#ff4f2e;color:#fff;' +
      'font-size:18px;font-weight:bold;text-decoration:none;padding:14px 28px;border-radius:8px">' +
      'Follow live</a></p></div>'
  });
}

// Run manually to send a sample from the latest Wahoo email.
// If that email is for your own ride, FRIENDS get the sample too.
function test() {
  const thread = GmailApp.search('from:no-reply@wahooligan.com subject:"Wahoo Live Track"', 0, 1)[0];
  const msg = thread.getMessages().pop();
  sendLink_(msg, msg.getBody().match(/wahooligan\.com\/users\/live\/([A-Za-z0-9_-]+)/)[1]);
}
