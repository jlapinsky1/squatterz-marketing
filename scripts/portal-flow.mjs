/**
 * Live regression through the site as one new customer.
 * First job request creates the portal. Login works again.
 * A second property gets its own request.
 *
 * Hits production, creates one client, then deletes that portal.
 * Both work orders must land on the squatterz Rivet account and be scored
 * by the junk engine. Those Rivet bookings are deleted with the portal.
 *   npm run test:flow
 */
import { chromium } from 'playwright';
import { deleteSignedInPortal, signInAndDeletePortal } from './remove-signed-in-portal.mjs';

const site = (process.env.FLOW_SITE || 'https://gosquatterz.com').replace(/\/$/, '');
const rivetSite = (process.env.FLOW_RIVET || 'https://myrivet.io').replace(/\/$/, '');
const stamp = Date.now();
const email = process.env.FLOW_EMAIL || `jonathanlapinsky1+flow${stamp}@gmail.com`;
const password = process.env.FLOW_PASSWORD || 'Flow-Test-2026!';
const company = `Flow Regression ${stamp}`;
const firstProperty = 'Flow Ridge Apartments';
const secondProperty = 'Flow Creek Homes';

function fail(step, detail) {
  console.error(`FAIL  ${step}`);
  if (detail) console.error(detail);
  process.exitCode = 1;
  throw new Error(step);
}

async function shot(page, name) {
  const path = `/tmp/squatterz-flow-${name}.png`;
  await page.screenshot({ path, fullPage: true }).catch(() => {});
  console.error(`      screenshot ${path}`);
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(20000);
let created = false;
let reachedPortal = false;
let rivetSeen = 0;

async function rivetRegression(action = 'lookup') {
  const res = await fetch(`${rivetSite}/api/regression-booking`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, action }),
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

function bookingNamed(bookings, needle) {
  return (bookings || []).find((row) => String(row.description || '').includes(needle));
}

function assertJunkBooking(row, label, expected) {
  if (!row) fail(label, 'Rivet has no matching booking');
  const problems = [];
  if (row.businessSlug !== 'squatterz') problems.push(`account ${row.businessSlug || 'missing'}`);
  if (row.vertical !== 'junk_removal') problems.push(`type ${row.vertical || 'missing'}`);
  if (row.engine !== 'junk_removal') problems.push('the junk engine did not score it');
  if (!row.hasPrice) problems.push('no price');
  if (row.quantity !== expected.quantity) problems.push(`quantity ${row.quantity || 'missing'}`);
  for (const item of expected.items) {
    if (!(row.items || []).includes(item)) problems.push(`missing ${item}`);
  }
  if (problems.length) fail(label, problems.join('; '));
}

async function expectRivetBooking(needle, expected, count) {
  let last = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    last = await rivetRegression('lookup');
    const bookings = last.body?.bookings || [];
    if (last.status === 200 && bookings.length >= count && bookingNamed(bookings, needle)) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (!last || last.status !== 200) {
    fail('Rivet received the work order', last?.body?.error || `Rivet returned ${last?.status}`);
  }
  const bookings = last.body.bookings || [];
  if (bookings.length < count) {
    fail('Rivet received the work order', `expected ${count} booking(s), found ${bookings.length}`);
  }
  assertJunkBooking(bookingNamed(bookings, needle), `Rivet scored ${needle}`, expected);
  rivetSeen = bookings.length;
  console.log(`ok    Rivet scored ${needle} on squatterz`);
}

try {
  console.log(`Account  ${email}`);

  await page.goto(`${site}/portal/start`, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('Oakwood Ridge Apartments').fill(firstProperty);
  await page.getByPlaceholder('1240 Ridge Blvd').fill('100 Flow Lane');
  await page.getByPlaceholder('Gainesville').fill('Braselton');
  await page.getByPlaceholder('30501').fill('30517');
  await page.getByRole('combobox', { name: /Property Type/ }).selectOption('apartment_multifamily');
  await page.getByPlaceholder('Unit 14B, Dumpster Area').fill('12B');
  await page.getByRole('combobox', { name: /Service Needed/ }).selectOption('Unit Turnover Cleanout');
  await page.getByPlaceholder('Describe what needs to go').fill('Flow regression. Mattress and bags of trash in unit 12B.');
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByPlaceholder('Jordan Rivera').fill('Flow Tester');
  await page.getByPlaceholder('Apex Property Management').fill(company);
  await page.getByPlaceholder('jordan@propertyco.com').fill(email);
  await page.getByPlaceholder('(770) 555-0100').fill('7705550199');
  await page.getByRole('button', { name: 'Continue' }).click();

  const passwordFields = page.getByPlaceholder('Min. 8 characters');
  try {
    await passwordFields.waitFor({ timeout: 20000 });
  } catch (err) {
    await shot(page, 'contact');
    fail('reach account step', await page.locator('body').innerText());
  }
  console.log('ok    contact accepted');

  await passwordFields.fill(password);
  await page.getByPlaceholder('Re-enter password').fill(password);
  await page.getByRole('checkbox').check();
  created = true;
  await page.getByRole('button', { name: 'Create Account & Submit Request' }).click();

  try {
    await page.waitForURL('**/portal', { timeout: 30000 });
    await page.getByText(firstProperty).first().waitFor();
    reachedPortal = true;
  } catch (err) {
    await shot(page, 'submit');
    fail('portal created and first job visible', await page.locator('body').innerText());
  }
  console.log('ok    portal created and first job is visible');
  await expectRivetBooking('Mattress', {
    quantity: 'Whole house / cleanout',
    items: ['mattress'],
  }, 1);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/portal/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log In' }).click();
  try {
    await page.waitForURL('**/portal');
    await page.getByText(firstProperty).first().waitFor();
  } catch (err) {
    await shot(page, 'relogin');
    fail('login again shows the first job', await page.locator('body').innerText());
  }
  console.log('ok    login again still shows the job');

  await page.getByRole('button', { name: 'Properties' }).click();
  await page.getByRole('button', { name: 'Add Property' }).click();
  await page.getByPlaceholder('Lakeside Apartments').fill(secondProperty);
  await page.getByPlaceholder('123 Main St, Gainesville, GA').fill('200 Flow Creek, Braselton, GA 30517');
  await page.locator('form').getByRole('button', { name: 'Add Property' }).click();
  try {
    await page.getByRole('heading', { name: secondProperty }).waitFor();
  } catch (err) {
    await shot(page, 'property');
    fail('second property saved', await page.locator('body').innerText());
  }
  console.log('ok    second property saved');

  await page.getByRole('button', { name: 'New Request' }).click();
  await page.getByLabel(/Property/).selectOption({ label: secondProperty });
  await page.getByPlaceholder('Bldg 4').fill('4A');
  await page.getByPlaceholder('e.g. Tenant move-out cleanout').fill('Flow regression. Couch and boxes at Flow Creek.');
  await page.getByRole('button', { name: 'Submit Request' }).click();
  try {
    await page.getByRole('heading', { name: 'Request received' }).waitFor();
  } catch (err) {
    await shot(page, 'second-job');
    fail('second request submitted', await page.locator('body').innerText());
  }
  await page.getByRole('button', { name: 'Back to Dashboard' }).click();
  await page.getByText(firstProperty).first().waitFor();
  await page.getByText(secondProperty).first().waitFor();
  console.log('ok    second request shows under its property');
  await expectRivetBooking('Couch', {
    quantity: 'A few items (1-5)',
    items: ['couch'],
  }, 2);
  console.log('');
  console.log('Passed.');
} catch (err) {
  if (!process.exitCode) {
    await shot(page, 'error').catch(() => {});
    console.error(err?.message || err);
    process.exitCode = 1;
  }
} finally {
  if (created) {
    try {
      const removed = await rivetRegression('delete');
      if (removed.status !== 200) {
        throw new Error(removed.body?.error || `Rivet cleanup returned ${removed.status}`);
      }
      if (rivetSeen && Number(removed.body?.removed) < 1) {
        throw new Error('Rivet still has the regression booking');
      }
      console.log(`ok    removed ${removed.body?.removed || 0} Rivet test booking(s)`);
    } catch (err) {
      console.error('FAIL  remove Rivet test bookings');
      console.error(err?.message || err);
      process.exitCode = 1;
    }
    try {
      let result = await deleteSignedInPortal(page);
      if (result.status !== 200) {
        try {
          result = await signInAndDeletePortal(page, { site, email, password });
        } catch (err) {
          if (reachedPortal) throw err;
          result = { status: 0, body: {} };
        }
      }
      if (result.status === 200 && result.body?.removed === true) {
        console.log(`ok    removed test portal ${email}`);
      } else if (reachedPortal) {
        throw new Error(result.body?.error || `Delete returned ${result.status}`);
      } else {
        console.log('ok    no test portal was created');
      }
    } catch (err) {
      console.error('FAIL  remove test portal');
      console.error(err?.message || err);
      process.exitCode = 1;
    }
  }
  await browser.close();
}

if (process.exitCode) process.exit(process.exitCode);
