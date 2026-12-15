const NAME = 'Squatterz';
const PHONE = '(770) 628-2877';

export const MAIL_ADDRESS = process.env.MAIL_FROM_ADDRESS || 'noreply@gosquatterz.com';

export function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function mailDisplayName(name) {
  return String(name || '').replace(/[<>"\r\n]/g, '').trim().slice(0, 80);
}

export function contractorFrom(name) {
  const display = mailDisplayName(name) || NAME;
  return `${display} <${MAIL_ADDRESS}>`;
}

export async function businessBrandForId() {
  return { name: NAME, phone: PHONE, tagline: 'Commercial property cleanup' };
}

export async function businessNameForId() {
  return NAME;
}

export async function businessNameForUser() {
  return NAME;
}
