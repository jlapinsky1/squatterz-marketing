/**
 * Live regression through the site as one new customer.
 * First job request creates the portal. Login works again.
 * A second property gets its own request.
 *
 * Hits production, creates one client, then deletes that portal.
 *   npm run test:flow
 */
import { chromium } from 'playwright';
import { deleteSignedInPortal, signInAndDeletePortal } from './remove-signed-in-portal.mjs';

const site = (process.env.FLOW_SITE || 'https://gosquatterz.com').replace(/\/$/, '');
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
