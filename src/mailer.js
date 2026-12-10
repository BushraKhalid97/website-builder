// Sends email over SMTP when SMTP_HOST is set; otherwise prints the email to the
// server log (handy in development: the reset link appears in the console).
const nodemailer = require('nodemailer');

const FROM = process.env.MAIL_FROM || 'SiteForge <no-reply@localhost>';
const transport = process.env.SMTP_HOST
  ? nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  })
  : null;

async function sendMail({ to, subject, text }) {
  if (!transport) {
    console.log(`\n--- email (SMTP not configured) ---\nTo: ${to}\nSubject: ${subject}\n\n${text}\n----------------------------------\n`);
    return;
  }
  await transport.sendMail({ from: FROM, to, subject, text });
}

module.exports = { sendMail, mailConfigured: !!transport };
