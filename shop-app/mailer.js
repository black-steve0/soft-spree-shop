const nodemailer = require('nodemailer');

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;
  if (!process.env.SMTP_HOST) return null;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: String(process.env.SMTP_SECURE || 'false') === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

async function sendVerificationEmail({ to, link, lang }) {
  const isAr = lang === 'ar';
  const subject = isAr ? 'تأكيد بريدك الإلكتروني' : 'Confirm your email';
  const heading = isAr ? 'مرحباً بك!' : 'Welcome!';
  const body = isAr
    ? 'يرجى تأكيد بريدك الإلكتروني بالضغط على الزر أدناه:'
    : 'Please confirm your email address by clicking the button below:';
  const cta = isAr ? 'تأكيد البريد' : 'Verify email';

  const html = `
  <div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#fdf8f4;color:#3b3530;border-radius:14px">
    <h2 style="color:#7a3f2a;margin:0 0 12px">${heading}</h2>
    <p style="color:#5a534c;line-height:1.6">${body}</p>
    <p style="text-align:center;margin:28px 0">
      <a href="${link}" style="background:#7a3f2a;color:#fff;padding:12px 28px;border-radius:999px;text-decoration:none;font-weight:600">${cta}</a>
    </p>
    <p style="font-size:12px;color:#9a8f86;word-break:break-all">${link}</p>
  </div>`;

  const t = getTransporter();
  if (!t) {
    console.log(`\n[email] No SMTP configured. Verification link for ${to}:\n  ${link}\n`);
    return { dev: true };
  }
  await t.sendMail({
    from: process.env.MAIL_FROM || 'no-reply@example.com',
    to, subject, html,
    text: `${heading}\n\n${body}\n${link}`,
  });
  return { dev: false };
}

module.exports = { sendVerificationEmail };
