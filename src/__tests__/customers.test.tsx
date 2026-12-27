import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { App } from '../App';
import { I18nProvider } from '../i18n/I18nContext';
import {
  addCustomerPayment,
  createBill,
  deleteCustomerPayment,
  getAllBills,
  getAllCustomerPayments,
  getAllCustomers,
  resetDatabaseForTests,
  saveCustomer,
} from '../db/database';
import { exportBackupJson, restoreBackupJson } from '../db/backup';
import {
  buildBackupZipBundle,
  restoreBackupFromArrayBuffer,
} from '../db/backupBundle';
import { computeCustomerLedgerSummary } from '../utils/calculator';

function renderApp() {
  return render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  );
}

describe('Customer Credit / Udhar (बाँकी खाता)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await resetDatabaseForTests();
  });

  afterEach(async () => {
    cleanup();
    await resetDatabaseForTests();
  });

  it('computes exact customer ledger balance across credit, partial, cash bills and payments', async () => {
    const cust = await saveCustomer({
      nameEn: 'Sita Sharma',
      nameNe: 'सीता शर्मा',
      phone: '9841000000',
    });

    // 1. Cash bill linked to customer: NPR 100 (purchased +100, paid +100, due +0)
    await createBill({
      items: [
        {
          id: 'l1',
          nameEn: 'Rice',
          nameNe: 'चामल',
          quantity: 1,
          quantityUnit: 'KG',
          rate: 100,
          rateUnit: 'KG',
          amount: 100,
        },
      ],
      discount: 0,
      paymentMethod: 'CASH',
      customerId: cust.id,
      customerName: cust.nameEn,
      language: 'en',
    });

    // 2. Full credit bill: NPR 250 (purchased +250, paid +0, due +250)
    await createBill({
      items: [
        {
          id: 'l2',
          nameEn: 'Oil',
          nameNe: 'तेल',
          quantity: 1,
          quantityUnit: 'Liter',
          rate: 250,
          rateUnit: 'Liter',
          amount: 250,
        },
      ],
      discount: 0,
      paymentMethod: 'CREDIT',
      customerId: cust.id,
      customerName: cust.nameEn,
      language: 'en',
    });

    // 3. Partial credit bill: NPR 180, paid Rs. 50 now (due +130)
    await createBill({
      items: [
        {
          id: 'l3',
          nameEn: 'Dal',
          nameNe: 'दाल',
          quantity: 1,
          quantityUnit: 'KG',
          rate: 180,
          rateUnit: 'KG',
          amount: 180,
        },
      ],
      discount: 0,
      paymentMethod: 'CREDIT',
      customerId: cust.id,
      paidAmount: 50,
      customerName: cust.nameEn,
      language: 'en',
    });

    // 4. Subsequent payment of Rs. 200
    const pay = await addCustomerPayment({
      customerId: cust.id,
      amount: 200,
      method: 'QR',
      note: 'eSewa',
    });

    const bills = await getAllBills();
    const payments = await getAllCustomerPayments();
    const ledger = computeCustomerLedgerSummary(cust.id, bills, payments);

    expect(ledger.totalBills).toBe(3);
    expect(ledger.totalCreditBills).toBe(2);
    expect(ledger.totalPurchased).toBe(530);
    expect(ledger.totalPaidAtBilling).toBe(150);
    expect(ledger.totalPaymentsReceived).toBe(200);
    expect(ledger.totalPaid).toBe(350);
    expect(ledger.balanceDue).toBe(180);

    // Deleting a typo payment restores the due accurately
    await deleteCustomerPayment(pay.id);
    const updatedPayments = await getAllCustomerPayments();
    const updatedLedger = computeCustomerLedgerSummary(cust.id, bills, updatedPayments);
    expect(updatedLedger.balanceDue).toBe(380);
  });

  it('preserves customers, credit bills, and payments through JSON and ZIP backup/restore', async () => {
    const cust = await saveCustomer({
      nameEn: 'Hari Prasad',
      nameNe: 'हरि प्रसाद',
      phone: '9800001111',
      address: 'Pokhara',
    });
    await createBill({
      items: [
        {
          id: 'l1',
          nameEn: 'Sugar',
          nameNe: 'चिनी',
          quantity: 2,
          quantityUnit: 'KG',
          rate: 110,
          rateUnit: 'KG',
          amount: 220,
        },
      ],
      discount: 0,
      paymentMethod: 'CREDIT',
      customerId: cust.id,
      paidAmount: 20,
      customerName: cust.nameEn,
      language: 'en',
    });
    await addCustomerPayment({
      customerId: cust.id,
      amount: 100,
      method: 'CASH',
      note: 'Installment 1',
    });

    const json = await exportBackupJson();
    const zipBundle = await buildBackupZipBundle();

    await resetDatabaseForTests();

    // Test JSON restore
    await restoreBackupJson(json, 'merge');
    expect(await getAllCustomers()).toHaveLength(1);
    expect(await getAllCustomerPayments()).toHaveLength(1);
    const jsonBills = await getAllBills();
    expect(jsonBills[0].paymentMethod).toBe('CREDIT');
    expect(jsonBills[0].customerId).toBe(cust.id);
    expect(jsonBills[0].paidAmount).toBe(20);
    expect(jsonBills[0].dueAmount).toBe(200);

    await resetDatabaseForTests();

    // Test ZIP (JSON + Excel) restore
    const buf = zipBundle.bytes.buffer.slice(
      zipBundle.bytes.byteOffset,
      zipBundle.bytes.byteOffset + zipBundle.bytes.byteLength,
    ) as ArrayBuffer;
    const res = await restoreBackupFromArrayBuffer(buf, zipBundle.filename, 'merge');
    expect(res.format).toBe('zip');
    expect(await getAllCustomers()).toHaveLength(1);
    expect(await getAllCustomerPayments()).toHaveLength(1);
    const zipLedger = computeCustomerLedgerSummary(
      cust.id,
      await getAllBills(),
      await getAllCustomerPayments(),
    );
    expect(zipLedger.balanceDue).toBe(100);
  });

  it('supports end-to-end customer creation, credit billing, itemized history, and payment receipt in UI', async () => {
    renderApp();

    // Navigate to Customers page via TopBar
    const custNavBtn = await screen.findByTestId('customers-nav-button');
    fireEvent.click(custNavBtn);

    // Add a new customer with auto-Nepali name
    fireEvent.click(await screen.findByTestId('add-customer-btn'));
    fireEvent.change(screen.getByTestId('customer-form-name-en'), {
      target: { value: 'Ram' },
    });
    expect(screen.getByTestId('customer-form-name-ne')).toHaveValue('राम');
    fireEvent.change(screen.getByTestId('customer-form-phone'), {
      target: { value: '9851234567' },
    });
    fireEvent.click(screen.getByTestId('customer-form-save-btn'));

    // Detail view opens for the newly created customer
    await screen.findByTestId('customer-detail-balance');
    expect(screen.getByTestId('customer-detail-balance')).toHaveTextContent('NPR 0.00');

    // Tap "New Credit Bill" for this customer
    fireEvent.click(screen.getByTestId('new-bill-for-customer-btn'));

    // Add Rice 1 KG @ NPR 100
    const riceTile = await screen.findByTestId('catalog-item-item-rice');
    fireEvent.click(riceTile);
    const riceDialog = await screen.findByRole('dialog');
    fireEvent.click(within(riceDialog).getByRole('button', { name: '1 KG' }));
    fireEvent.click(screen.getByTestId('confirm-smart-item-btn'));

    // Add Dal 500g @ NPR 160 = NPR 80
    fireEvent.click(screen.getByTestId('catalog-item-item-dal'));
    const dalDialog = await screen.findByRole('dialog');
    fireEvent.click(within(dalDialog).getByRole('button', { name: '500g' }));
    fireEvent.click(screen.getByTestId('confirm-smart-item-btn'));

    // Credit panel should be active with Ram selected
    expect(screen.getByTestId('selected-credit-customer')).toHaveTextContent('Ram');
    expect(screen.getByTestId('bill-total-amount')).toHaveTextContent('NPR 180');

    // Pay Rs. 50 now -> Rs. 130 added to credit due
    fireEvent.change(screen.getByTestId('credit-paid-now-input'), {
      target: { value: '50' },
    });
    expect(screen.getByTestId('credit-due-preview')).toHaveTextContent('NPR 130');

    // Save bill and check receipt shows CREDIT + Paid Now + Balance Due
    fireEvent.click(screen.getByTestId('save-bill-btn'));
    const receipt = await screen.findByTestId('receipt-view');
    expect(receipt).toHaveTextContent('CREDIT');
    expect(receipt).toHaveTextContent('50.00');
    expect(receipt).toHaveTextContent('130.00');

    // Close receipt and open Customers page
    fireEvent.click(screen.getByRole('button', { name: 'Start New Bill' }));
    fireEvent.click(screen.getByTestId('customers-nav-button'));

    await waitFor(() => {
      expect(screen.getByTestId('customers-total-due')).toHaveTextContent('NPR 130.00');
    });

    // Open customer card
    const cards = await screen.findAllByText(/Ram/);
    fireEvent.click(cards[0]);

    expect(await screen.findByTestId('customer-total-purchased')).toHaveTextContent('NPR 180.00');
    expect(screen.getByTestId('customer-total-paid')).toHaveTextContent('NPR 50.00');
    expect(screen.getByTestId('customer-detail-balance')).toHaveTextContent('NPR 130.00');

    // Switch to "All Items Taken" tab and verify Rice & Dal appear
    fireEvent.click(screen.getByTestId('tab-customer-items'));
    expect(await screen.findByText(/Rice/)).toBeInTheDocument();
    expect(screen.getByText(/Dal/)).toBeInTheDocument();

    // Receive payment of Rs. 80 -> Balance Due becomes NPR 50.00
    fireEvent.click(screen.getByTestId('record-payment-btn'));
    fireEvent.change(screen.getByTestId('receive-payment-amount'), {
      target: { value: '80' },
    });
    fireEvent.click(screen.getByTestId('confirm-receive-payment-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('customer-detail-balance')).toHaveTextContent('NPR 50.00');
    });
    expect(screen.getByTestId('customer-total-paid')).toHaveTextContent('NPR 130.00');
  });
});
