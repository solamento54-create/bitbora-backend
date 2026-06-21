const nodemailer = require("nodemailer");

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    console.warn("⚠️  SMTP não configurado — e-mails serão apenas logados no console.");
    return null;
  }

  transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  return transporter;
}

/**
 * Envia um e-mail. Se SMTP não estiver configurado, loga no console (útil em dev).
 */
async function sendMail({ to, subject, html }) {
  const t = getTransporter();
  const from = process.env.MAIL_FROM || "BitBora <noreply@bitbora.dev>";

  if (!t) {
    console.log("📧 [EMAIL SIMULADO]");
    console.log(`   Para: ${to}`);
    console.log(`   Assunto: ${subject}`);
    console.log(`   Corpo: ${html.replace(/<[^>]+>/g, "").slice(0, 200)}...`);
    return { simulated: true };
  }

  const info = await t.sendMail({ from, to, subject, html });
  console.log(`📧 E-mail enviado: ${info.messageId}`);
  return info;
}

module.exports = { sendMail };
