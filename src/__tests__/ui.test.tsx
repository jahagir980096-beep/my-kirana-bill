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
import { resetDatabaseForTests } from '../db/database';

function renderApp() {
  return render(
    <I18nProvider>
      <App />
    </I18nProvider>,
  );
}

describe('MY KIRANA BILL — UI Integration Tests', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await resetDatabaseForTests();
  });

  afterEach(async () => {
    cleanup();
    await resetDatabaseForTests();
  });

  it('loads the clean Dashboard with strictly the 7 elements and zero dummy sales', async () => {
    renderApp();

    const newBillBtn = await screen.findByTestId('dashboard-new-bill');
    expect(newBillBtn).toHaveTextContent('New Bill');

    const todaySalesCard = screen.getByTestId('dashboard-today-sales');
    expect(todaySalesCard).toHaveTextContent("Today's Total Sales");
    expect(todaySalesCard).toHaveTextContent('NPR 0.00');

    const todayBillsCard = screen.getByTestId('dashboard-today-bills');
    expect(todayBillsCard).toHaveTextContent("Today's Total Bills");
    expect(todayBillsCard).toHaveTextContent('0');

    const todayCashCard = screen.getByTestId('dashboard-today-cash');
    expect(todayCashCard).toHaveTextContent("Today's Cash Sales");
    expect(todayCashCard).toHaveTextContent('NPR 0.00');

    expect(screen.getByTestId('dashboard-bill-history')).toHaveTextContent('Bill History');
    expect(screen.getByTestId('dashboard-manage-items')).toHaveTextContent('Manage Items');
    expect(screen.getByTestId('dashboard-printer-settings')).toHaveTextContent(
      'Printer Settings',
    );

    // Ensure no prohibited ERP / inventory terms appear on Dashboard
    expect(screen.queryByText(/stock/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/inventory/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/supplier/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/warehouse/i)).not.toBeInTheDocument();
  });

  it('toggles language seamlessly between English and Nepali (नेपाली)', async () => {
    renderApp();

    await screen.findByTestId('dashboard-today-sales');
    expect(screen.getByTestId('dashboard-today-sales')).toHaveTextContent(
      "Today's Total Sales",
    );

    fireEvent.click(screen.getByTestId('language-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-today-sales')).toHaveTextContent(
        'आजको कुल बिक्री',
      );
    });
    expect(screen.getByTestId('dashboard-new-bill')).toHaveTextContent('नयाँ बिल');
    expect(screen.getByTestId('dashboard-bill-history')).toHaveTextContent('बिल इतिहास');

    // Switch back to English
    fireEvent.click(screen.getByTestId('language-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-today-sales')).toHaveTextContent(
        "Today's Total Sales",
      );
    });
  });

  it('creates a bill with Rice 250g + Dal 500g + custom item + discount and updates Dashboard, History, and Daily Report', async () => {
    renderApp();

    // Navigate to New Bill
    const newBillBtn = await screen.findByTestId('dashboard-new-bill');
    fireEvent.click(newBillBtn);

    // 1. Add Rice 250g @ NPR 100/KG = NPR 25.00
    const riceTile = await screen.findByTestId('catalog-item-item-rice');
    fireEvent.click(riceTile);

    const calcDialog = await screen.findByRole('dialog');
    fireEvent.click(within(calcDialog).getByRole('button', { name: '250g' }));
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 25.00');
    fireEvent.click(screen.getByTestId('confirm-smart-item-btn'));

    // 2. Add Dal 500g @ NPR 160/KG = NPR 80.00
    fireEvent.click(screen.getByTestId('catalog-item-item-dal'));
    const dalDialog = await screen.findByRole('dialog');
    fireEvent.click(within(dalDialog).getByRole('button', { name: '500g' }));
    expect(screen.getByTestId('smart-calculated-amount')).toHaveTextContent('NPR 80.00');
    fireEvent.click(screen.getByTestId('confirm-smart-item-btn'));

    // 3. Add manual custom item: Biscuit 2 Piece @ NPR 15 = NPR 30.00
    fireEvent.click(screen.getByTestId('add-custom-item-btn'));
    fireEvent.change(screen.getByTestId('custom-item-name'), {
      target: { value: 'Biscuit' },
    });
    fireEvent.change(screen.getByTestId('custom-item-qty'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByTestId('custom-item-rate'), {
      target: { value: '15' },
    });
    fireEvent.click(screen.getByTestId('confirm-custom-item-btn'));

    // Verify Subtotal = 25 + 80 + 30 = NPR 135.00
    expect(screen.getByTestId('bill-subtotal')).toHaveTextContent('NPR 135.00');

    // Apply Discount of NPR 5 -> Total = NPR 130.00
    fireEvent.change(screen.getByTestId('bill-discount-input'), {
      target: { value: '5' },
    });
    expect(screen.getByTestId('bill-discount')).toHaveTextContent('NPR 5.00');
    expect(screen.getByTestId('bill-total-amount')).toHaveTextContent('NPR 130.00');

    // Choose CASH and save bill
    fireEvent.click(screen.getByTestId('payment-method-CASH'));
    fireEvent.click(screen.getByTestId('save-bill-btn'));

    // Receipt modal opens with exact thermal receipt details
    const receiptView = await screen.findByTestId('receipt-view');
    expect(receiptView).toHaveTextContent('0001');
    expect(receiptView).toHaveTextContent('Rice (चामल)');
    expect(receiptView).toHaveTextContent('250 Gram × Rs.100/KG');
    expect(receiptView).toHaveTextContent('Dal (दाल)');
    expect(receiptView).toHaveTextContent('Biscuit');
    expect(receiptView).toHaveTextContent('NPR 130.00');
    expect(receiptView).toHaveTextContent('CASH');
    expect(receiptView).toHaveTextContent('धन्यवाद!');
    expect(receiptView).toHaveTextContent('फेरि आउनुहोला।');

    // Close receipt modal and return to Dashboard
    fireEvent.click(screen.getByRole('button', { name: 'Start New Bill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));

    // Dashboard reflects updated today totals
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-today-sales')).toHaveTextContent('NPR 130.00');
    });
    expect(screen.getByTestId('dashboard-today-bills')).toHaveTextContent('1');
    expect(screen.getByTestId('dashboard-today-cash')).toHaveTextContent('NPR 130.00');

    // Check Bill History
    fireEvent.click(screen.getByTestId('dashboard-bill-history'));
    const historyRow = await screen.findByTestId('history-bill-0001');
    expect(historyRow).toHaveTextContent('#0001');
    expect(historyRow).toHaveTextContent('NPR 130.00');
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();

    // Return to Dashboard and tap Today's Total Sales to open Daily Sales Report
    fireEvent.click(screen.getByRole('button', { name: 'Back to Dashboard' }));
    fireEvent.click(await screen.findByTestId('dashboard-today-sales'));

    expect(await screen.findByTestId('report-total-sales')).toHaveTextContent(
      'NPR 130.00',
    );
    expect(screen.getByTestId('report-total-bills')).toHaveTextContent('1');
    expect(screen.getByTestId('report-cash-sales')).toHaveTextContent('NPR 130.00');
    expect(screen.getByTestId('report-total-discounts')).toHaveTextContent('NPR 5.00');
    expect(screen.getByTestId('report-bill-0001')).toBeInTheDocument();
  });

  it('shows honest web Bluetooth notice in Printer Settings and switches 58mm/80mm preview', async () => {
    renderApp();

    fireEvent.click(await screen.findByTestId('dashboard-printer-settings'));
    const preview = await screen.findByTestId('receipt-view');
    expect(preview).toHaveAttribute('data-paper', '58mm');

    fireEvent.click(screen.getByTestId('paper-size-80mm'));
    expect(screen.getByTestId('receipt-view')).toHaveAttribute('data-paper', '80mm');

    fireEvent.click(screen.getByTestId('conn-bluetooth'));
    expect(screen.getByText('Web Browser Notice')).toBeInTheDocument();
    expect(
      screen.getByText(/Direct Bluetooth ESC\/POS thermal printing requires the Android APK/i),
    ).toBeInTheDocument();
  });
});
