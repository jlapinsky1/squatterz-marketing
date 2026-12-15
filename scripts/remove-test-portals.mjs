/**
 * Sign into leftover regression portals and delete them.
 *   node scripts/remove-test-portals.mjs email password [email password...]
 */
import { chromium } from 'playwright';
import { signInAndDeletePortal } from './remove-signed-in-portal.mjs';

const site = (process.env.FLOW_SITE || 'https://gosquatterz.com').replace(/\/$/, '');
const args = process.argv.slice(2);
if (args.length < 2 || args.length % 2 !== 0) {
  console.error('Pass email and password pairs.');
  process.exit(1);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (let i = 0; i < args.length; i += 2) {
    const email = args[i];
    const password = args[i + 1];
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(20000);
    try {
      const result = await signInAndDeletePortal(page, { site, email, password });
      if (result.status !== 200 || result.body?.removed !== true) {
        console.error(`FAIL  ${email}  ${result.body?.error || result.status}`);
        process.exitCode = 1;
      } else {
        console.log(`removed  ${result.body.companyName}  ${email}`);
      }
    } catch (err) {
      console.error(`FAIL  ${email}`);
      console.error(err?.message || err);
      process.exitCode = 1;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

if (process.exitCode) process.exit(process.exitCode);
