// Відправка листів студентам з вашого Gmail. Інструкція — README, розділ «Листи студентам без домену».
// SECRET має збігатися зі змінною GAS_MAIL_SECRET на сервері.
const SECRET = "PASTE_GAS_MAIL_SECRET_HERE";

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.secret !== SECRET) return out({ ok: false, error: "forbidden" });
    const options = { name: d.name || "Lab Check", htmlBody: d.html };
    if (d.attachments && d.attachments.length) {
      options.attachments = d.attachments.map(function (a) {
        return Utilities.newBlob(Utilities.base64Decode(a.data), "application/octet-stream", a.name);
      });
    }
    MailApp.sendEmail(d.to, d.subject, "Відкрийте лист у форматі HTML.", options);
    return out({ ok: true, remaining: MailApp.getRemainingDailyQuota() });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Запустіть один раз у редакторі, щоб надати дозвіл на відправку пошти.
function authorize() {
  MailApp.sendEmail(Session.getActiveUser().getEmail(), "Lab Check: пошту підключено", "Листи студентам надсилатимуться з цього акаунта.");
}
