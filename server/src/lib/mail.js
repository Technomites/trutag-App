// Transactional email. Every email is stored in email_outbox. It is sent through the SMTP server set on the
// console Email settings page (table email_settings); until that is saved, the SMTP_* values in .env are used.
// Without an SMTP host the email is printed to the console so links can be opened in development.
import nodemailer from 'nodemailer';
import { q, one } from '../db.js';
import { decryptSecret } from './security.js';

/** Effective settings: { source: 'console'|'env', enabled, host, port, security, username, password, from_name, from_email, support_email } */
export async function mailConfig() {
  const row = await one('SELECT * FROM email_settings WHERE id = 1').catch(() => null);
  if (row) {
    let password = null;
    try { password = decryptSecret(row.password_enc); } catch { password = null; } // SECRETS_KEY changed: password must be entered again
    return {
      source: 'console', enabled: !!row.enabled, host: row.host || null, port: row.port || 587, security: row.security,
      username: row.username || null, password, from_name: row.from_name || null, from_email: row.from_email || null,
      support_email: row.support_email || null,
    };
  }
  // .env fallback. MAIL_FROM is "Name <address>" or a bare address.
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(process.env.MAIL_FROM || '');
  const port = Number(process.env.SMTP_PORT || 587);
  return {
    source: 'env', enabled: true, host: process.env.SMTP_HOST || null, port, security: port === 465 ? 'ssl' : 'starttls',
    username: process.env.SMTP_USER || null, password: process.env.SMTP_PASS || null,
    from_name: m ? m[1].trim() || null : null, from_email: m ? m[2].trim() : (process.env.MAIL_FROM || '').trim() || null,
    support_email: process.env.SUPPORT_EMAIL || null,
  };
}

const transportOptions = (c) => ({
  host: c.host, port: c.port, secure: c.security === 'ssl', ignoreTLS: c.security === 'none', requireTLS: c.security === 'starttls',
  auth: c.username ? { user: c.username, pass: c.password || '' } : undefined,
  connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
});

/** Transports are reused until the settings change. */
let cached = { key: null, transport: null };
function transportFor(c) {
  const key = JSON.stringify([c.host, c.port, c.security, c.username, c.password]);
  if (cached.key !== key) {
    cached = {
      key,
      transport: nodemailer.createTransport(transportOptions(c)),
    };
  }
  return cached.transport;
}
const fromHeader = (c) => (c.from_name ? { name: c.from_name, address: c.from_email } : c.from_email);
const canSend = (c) => c.enabled && c.host && c.from_email;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Set from the settings just before a template renders (rendering is synchronous).
let supportEmail = 'support@iinovontrutag.com';
const SUPPORT = () => supportEmail;

function layout(title, bodyHtml, button) {
  return `<!doctype html><html lang="en"><body style="margin:0;background:#F6F7F4;font-family:Montserrat,Arial,sans-serif;color:#141212">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border:1px solid #D6D3D3;border-radius:8px">
<tr><td style="padding:24px 32px;border-bottom:1px solid #D6D3D3;font-weight:700;font-size:16px">iinovon <span style="color:#3F7A2A">TRUTAG</span></td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:28px;font-weight:500">${esc(title)}</h1>
<div style="font-size:14px;line-height:21px">${bodyHtml}</div>
${button ? `<p style="margin:24px 0"><a href="${esc(button.href)}" style="display:inline-block;background:#66B846;color:#0B0204;text-decoration:none;font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:13px;padding:14px 24px;border-radius:8px">${esc(button.label)}</a></p>
<p style="font-size:12px;line-height:16px;color:#4A4747">If the button doesn’t work, copy this link into your browser:<br><span style="word-break:break-all">${esc(button.href)}</span></p>` : ''}
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid #D6D3D3;font-size:12px;line-height:16px;color:#4A4747">TRUTAG Signal by iinovon · Questions? ${esc(SUPPORT())}</td></tr>
</table></td></tr></table></body></html>`;
}

const templates = {
  test: () => ({
    subject: 'TRUTAG Signal test email',
    html: layout('Email is working', '<p>This test came from the Email settings page in the iinovon console. TRUTAG Signal can send invitations, password resets and alerts.</p>'),
    text: 'This test came from the Email settings page in the iinovon console. TRUTAG Signal can send email.\n',
  }),
  // vars: name, client_name, inviter, link
  invite: (v) => ({
    subject: `You’re invited to ${v.client_name} on TRUTAG Signal`,
    html: layout(`Join ${v.client_name} on TRUTAG Signal`,
      `<p>Hi ${esc(v.name)},</p><p>${esc(v.inviter)} invited you to the ${esc(v.client_name)} dashboard. Choose your password to start.</p><p>This link works for 7 days. If you weren’t expecting it, you can ignore this email.</p>`,
      { href: v.link, label: 'Accept invitation' }),
    text: `Hi ${v.name},\n\n${v.inviter} invited you to the ${v.client_name} dashboard on TRUTAG Signal.\nAccept (link works for 7 days): ${v.link}\n`,
  }),
  // vars: name, link
  reset: (v) => ({
    subject: 'Reset your TRUTAG Signal password',
    html: layout('Reset your password',
      `<p>Hi ${esc(v.name)},</p><p>Someone asked to reset the password for this account. If it was you, choose a new password below.</p><p>This link works once, for 30 minutes. If you didn’t ask, ignore this email: your password stays the same.</p>`,
      { href: v.link, label: 'Choose a new password' }),
    text: `Hi ${v.name},\n\nReset your password (works once, for 30 minutes): ${v.link}\nIf you didn’t ask, ignore this email.\n`,
  }),
  // vars: name, when, device
  changed: (v) => ({
    subject: 'Your TRUTAG Signal password was changed',
    html: layout('Your password was changed',
      `<p>Hi ${esc(v.name)},</p><p>Your password was changed on ${esc(v.when)}${v.device ? ` from ${esc(v.device)}` : ''}. Other devices were signed out.</p><p>If this wasn’t you, contact ${esc(SUPPORT())} straight away.</p>`),
    text: `Hi ${v.name},\n\nYour password was changed on ${v.when}. Other devices were signed out.\nIf this wasn’t you, contact ${SUPPORT()}.\n`,
  }),
  // vars: client_name, when, serial, reason, link
  alert: (v) => ({
    subject: `Not genuine tap · ${v.client_name}`,
    html: layout('A tap needs a look',
      `<p>A tap at ${esc(v.when)} was <strong>Not genuine</strong>${v.serial ? ` for tag ${esc(v.serial)}` : ''}. Reason: ${esc(v.reason)}.</p>`,
      { href: v.link, label: 'Open alerts' }),
    text: `A tap at ${v.when} was Not genuine. Reason: ${v.reason}. Open alerts: ${v.link}\n`,
  }),
  // vars: client_name, day, genuine, not_genuine, link_used, link
  summary: (v) => ({
    subject: `Daily summary · ${v.client_name}`,
    html: layout(`Yesterday at ${v.client_name}`,
      `<p>Genuine taps: <strong>${v.genuine}</strong><br>Not genuine: <strong>${v.not_genuine}</strong><br>Link already used: <strong>${v.link_used}</strong></p>`,
      { href: v.link, label: 'Open overview' }),
    text: `${v.day}: genuine ${v.genuine}, not genuine ${v.not_genuine}, link already used ${v.link_used}. ${v.link}\n`,
  }),
};

export async function sendMail(template, to, vars) {
  const c = await mailConfig();
  supportEmail = c.support_email || 'support@iinovontrutag.com';
  const t = templates[template](vars);
  const r = await q('INSERT INTO email_outbox (to_email, template, subject, html, text) VALUES (?,?,?,?,?)', [to, template, t.subject, t.html, t.text]);
  if (!canSend(c)) {
    console.log(`\n[mail] (${c.enabled ? 'no SMTP host' : 'sending turned off'}) to ${to} · ${t.subject}\n${t.text}`);
    return;
  }
  try {
    await transportFor(c).sendMail({ from: fromHeader(c), to, subject: t.subject, html: t.html, text: t.text });
    await q('UPDATE email_outbox SET sent_at = ? WHERE id = ?', [new Date(), r.insertId]);
  } catch (e) {
    console.error('[mail] send failed', e.message);
    await q('UPDATE email_outbox SET error = ? WHERE id = ?', [String(e.message).slice(0, 255), r.insertId]);
  }
}

/** Sends a test email with the given settings (not necessarily saved). Returns { ok } or { ok: false, error }. */
export async function sendTestMail(c, to) {
  if (!c.host) return { ok: false, error: 'Enter the SMTP server first.' };
  if (!c.from_email) return { ok: false, error: 'Enter the From email first.' };
  // Render with the form's support address, then put the saved one back: an unsaved form must not change later emails.
  const saved = supportEmail;
  supportEmail = c.support_email || 'support@iinovontrutag.com';
  let t;
  try { t = templates.test({}); } finally { supportEmail = saved; }
  try {
    const tr = nodemailer.createTransport(transportOptions(c));
    await tr.sendMail({ from: fromHeader(c), to, subject: t.subject, html: t.html, text: t.text });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e).slice(0, 300) };
  }
}

export const webUrl = (path) => `${(process.env.WEB_URL || 'http://localhost:3100').replace(/\/$/, '')}${path}`;
export const fmtPk = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(' at ', ', ');
