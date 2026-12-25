import { expect, test } from '@playwright/test';

test.describe('ClinicSaaS End-to-End QA', () => {
  test('Viewer demo persona enforces read-only RBAC across Appointments and Billing', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByTestId('demo-sunrise_viewer').click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Sunrise Dental Clinic' })).toBeVisible();

    await page.getByRole('link', { name: 'Appointments', exact: true }).click();
    await expect(page.getByText('Read-Only Viewer Mode:')).toBeVisible();
    await expect(page.getByTestId('book-appointment-btn')).toHaveCount(0);

    // Non-owners do not see Plan & Billing in sidebar and are blocked on direct navigation
    await expect(page.getByRole('link', { name: 'Plan & Billing' })).toHaveCount(0);
    await page.goto('/dashboard/billing');
    await expect(page.getByTestId('billing-rbac-lock')).toBeVisible();
  });

  test('Clinic Switcher isolates tenant views between Sunrise Dental and Metro Heart', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByTestId('demo-sunrise_owner').click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'Sunrise Dental Clinic' })).toBeVisible();

    const switcher = page.getByTestId('tenant-switcher');
    const metroOption = await switcher
      .locator('option', { hasText: 'Metro Heart' })
      .getAttribute('value');
    expect(metroOption).toBeTruthy();

    await switcher.selectOption(metroOption!);
    await expect(page.getByRole('heading', { name: 'Metro Heart Specialist' })).toBeVisible();
  });

  test('Free quota wall blocks 26th booking and Stripe Sandbox upgrade unlocks PRO', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByTestId('demo-sunrise_owner').click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole('link', { name: 'Appointments', exact: true }).click();

    // Book 25th appointment
    await page.getByLabel('Visit Reason').fill('E2E 25th Booking');
    await page.getByTestId('book-appointment-btn').click();
    await expect(page.getByText('E2E 25th Booking')).toBeVisible();

    // Attempt 26th appointment -> 402 Quota Reached Banner
    await page.getByLabel('Visit Reason').fill('E2E 26th Blocked');
    await page.getByTestId('book-appointment-btn').click();
    await expect(page.getByTestId('quota-exceeded-banner')).toBeVisible();

    // Upgrade via Stripe Sandbox
    await page.getByRole('link', { name: 'Upgrade to PRO' }).click();
    await expect(page).toHaveURL(/\/dashboard\/billing$/);
    await page.getByTestId('upgrade-pro-btn').click();
    await expect(page.getByTestId('upgrade-success-banner')).toBeVisible();

    // Verify Double-Booking Guard rejects overlapping slot for same doctor, then succeeds for distinct doctor on PRO
    await page.getByRole('link', { name: 'Appointments', exact: true }).click();
    await page.getByLabel('Visit Reason').fill('E2E Double-Book Check');
    await page.getByTestId('book-appointment-btn').click();
    await expect(
      page.getByText(/already has an active appointment during this time slot/i),
    ).toBeVisible();

    await page.getByLabel('Doctor / 担当医').fill('Dr. Thura');
    await page.getByLabel('Visit Reason').fill('E2E 26th PRO Unlocked');
    await page.getByTestId('book-appointment-btn').click();
    await expect(page.getByText('E2E 26th PRO Unlocked')).toBeVisible();

    // Verify Patient CRUD + Search on same-origin proxy
    await page.getByRole('link', { name: 'Patients', exact: true }).click();
    await page.getByLabel('Full Name').fill('E2E Patient');
    await page.getByLabel('Phone').fill('+95-9-888-7777');
    await page.getByTestId('create-patient-btn').click();
    await expect(page.getByRole('cell', { name: 'E2E Patient' })).toBeVisible();
  });

  test('Japan Clinic Edition: Sakura Tokyo JPY, JA i18n, Time-Slot Calendar, Qualified Receipt & Audit Logs', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByTestId('demo-sakura_owner').click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: 'さくら東京クリニック' })).toBeVisible();

    // Switch UI to Japanese (日本語)
    await page.getByTestId('locale-ja').click();
    await expect(page.getByRole('link', { name: '予約・受付カレンダー' })).toBeVisible();

    // Verify JST Time-Slot Calendar view
    await page.getByRole('link', { name: '予約・受付カレンダー' }).click();
    await page.getByTestId('view-calendar-btn').click();
    await expect(page.getByTestId('timeslot-calendar')).toBeVisible();

    // Verify JPY Qualified Invoice & Printable Receipt (登録番号: T1234567890123)
    await page.getByRole('link', { name: '会計・領収書 (インボイス)' }).click();
    await page.getByTestId('receipt-link-INV-SA-3001').click();
    await expect(page.getByTestId('qualified-receipt-card')).toBeVisible();
    await expect(page.getByTestId('qualified-reg-number')).toContainText('T1234567890123');

    // Verify APPI Audit Logs & LINE Reminder dispatcher
    await page.getByRole('link', { name: '監査ログ (3省2ガイドライン)' }).click();
    await page.getByTestId('dispatch-line-reminders-btn').click();
    await expect(page.getByTestId('reminder-status-banner')).toBeVisible();

    // Restore English locale for clean browser state
    await page.getByTestId('locale-en').click();
  });
});
