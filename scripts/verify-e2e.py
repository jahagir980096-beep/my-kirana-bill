#!/usr/bin/env python3
"""
End-to-End Real Headless Chromium Verification for MY KIRANA BILL (standalone/index.html)
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from playwright.sync_api import sync_playwright

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
STANDALONE_DIR = os.path.join(PROJECT_ROOT, "standalone")


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def assert_contains(haystack: str, needle: str, label: str):
    if needle not in haystack:
        raise AssertionError(f"[{label}] Expected to contain {needle!r}, got:\n{haystack}")


def run_e2e():
    port = find_free_port()
    server = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=STANDALONE_DIR,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    url = f"http://127.0.0.1:{port}/index.html"
    console_errors = []
    page_errors = []
    passed = []

    try:
        # Wait for HTTP server to accept connections
        for _ in range(30):
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                    break
            except OSError:
                time.sleep(0.1)

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(accept_downloads=True)
            page = context.new_page()

            # Stub window.print so print dialog doesn't block headless execution, while counting calls
            page.add_init_script("""
                window.__printCalls = 0;
                window.print = () => { window.__printCalls += 1; };
            """)

            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # ------------------------------------------------------------------
            # TEST 1: Initial Dashboard — 0 bills, NPR 0.00, strictly 7 elements
            # ------------------------------------------------------------------
            page.goto(url, wait_until="networkidle")
            page.wait_for_selector('[data-testid="dashboard-view"]')

            assert page.locator('[data-testid="today-sales-value"]').inner_text().strip() == "NPR 0.00"
            assert page.locator('[data-testid="today-bills-value"]').inner_text().strip() == "0"
            assert page.locator('[data-testid="today-cash-value"]').inner_text().strip() == "NPR 0.00"

            for tid in [
                "dashboard-new-bill",
                "dashboard-today-sales",
                "dashboard-today-bills",
                "dashboard-today-cash",
                "dashboard-bill-history",
                "dashboard-manage-items",
                "dashboard-printer-settings",
            ]:
                assert page.locator(f'[data-testid="{tid}"]').is_visible(), f"Missing dashboard element {tid}"

            dash_text = page.locator('[data-testid="dashboard-view"]').inner_text()
            for forbidden in ["stock", "inventory", "supplier", "warehouse", "purchase", "branch", "subscription", "erp"]:
                assert forbidden not in dash_text.lower(), f"Forbidden word {forbidden} found on dashboard"
            passed.append("1. Initial Dashboard: 0 bills, NPR 0.00 sales, strictly 7 requested items, zero bloat")

            # ------------------------------------------------------------------
            # TEST 2: Language Toggle EN <-> Nepali (आजको कुल बिक्री)
            # ------------------------------------------------------------------
            page.click('[data-testid="lang-toggle"]')
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"dashboard-view\"]')?.innerText.includes('आजको कुल बिक्री')"
            )
            dash_ne = page.locator('[data-testid="dashboard-view"]').inner_text()
            assert_contains(dash_ne, "आजको कुल बिक्री", "Nepali Dashboard")
            assert_contains(dash_ne, "नयाँ बिल", "Nepali New Bill")
            page.click('[data-testid="lang-toggle"]')
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"dashboard-view\"]')?.innerText.includes(\"Today's Total Sales\")"
            )
            dash_en = page.locator('[data-testid="dashboard-view"]').inner_text()
            assert_contains(dash_en, "Today's Total Sales", "English Dashboard restored")
            passed.append("2. Language Toggle: EN <-> Nepali (आजको कुल बिक्री) switches cleanly")

            # ------------------------------------------------------------------
            # TEST 3: Manage Items — 12 default items, Add, Edit, Delete
            # ------------------------------------------------------------------
            page.click('[data-testid="dashboard-manage-items"]')
            page.wait_for_selector('[data-testid="items-view"]')
            item_rows = page.locator('[data-testid^="item-row-"]')
            assert item_rows.count() == 12, f"Expected 12 default items, got {item_rows.count()}"

            page.click('[data-testid="open-add-item-btn"]')
            page.fill('[data-testid="item-form-name-en"]', "Beaten Rice")
            page.fill('[data-testid="item-form-name-ne"]', "चिउरा")
            page.fill('[data-testid="item-form-price"]', "130")
            page.select_option('[data-testid="item-form-unit"]', "KG")
            page.click('[data-testid="item-form-save-btn"]')
            page.wait_for_function("() => document.querySelectorAll('[data-testid^=\"item-row-\"]').length === 13")
            assert item_rows.count() == 13, f"Expected 13 items after add, got {item_rows.count()}"

            new_row = page.locator('[data-testid^="item-row-"]', has_text="Beaten Rice")
            new_row_tid = new_row.get_attribute("data-testid")
            new_item_id = new_row_tid.replace("item-row-", "")

            page.click(f'[data-testid="edit-item-{new_item_id}"]')
            page.fill('[data-testid="item-form-price"]', "145")
            page.click('[data-testid="item-form-save-btn"]')
            page.wait_for_function(
                "(id) => document.querySelector(`[data-testid=\"item-row-${id}\"]`)?.innerText.includes('145')",
                arg=new_item_id,
            )
            assert_contains(new_row.inner_text(), "145", "Edited item price")

            page.click(f'[data-testid="delete-item-{new_item_id}"]')
            page.click('[data-testid="confirm-delete-btn"]')
            page.wait_for_function("() => document.querySelectorAll('[data-testid^=\"item-row-\"]').length === 12")
            assert item_rows.count() == 12, f"Expected 12 items after delete, got {item_rows.count()}"
            passed.append("3. Manage Items: 12 default items verified + Add, Edit, Delete CRUD passed")

            # ------------------------------------------------------------------
            # TEST 4: New Bill — Rice 250g + Dal 500g + Biscuit 2pc@20 - NPR 5 = 140.00
            # ------------------------------------------------------------------
            page.click('[data-testid="nav-home"]')
            page.click('[data-testid="dashboard-new-bill"]')
            page.wait_for_selector('[data-testid="new-bill-view"]')

            # Rice 250g @ 100/KG = 25.00
            page.click('[data-testid="catalog-item-item-rice"]')
            page.wait_for_selector('[data-testid="weight-modal"]')
            page.click('[data-testid="quick-qty-250-Gram"]')
            assert_contains(page.locator('[data-testid="weight-live-amount"]').inner_text(), "25.00", "Rice 250g live calc")
            page.click('[data-testid="weight-add-btn"]')

            # Dal 500g @ 160/KG = 80.00
            page.click('[data-testid="catalog-item-item-dal"]')
            page.wait_for_selector('[data-testid="weight-modal"]')
            page.click('[data-testid="quick-qty-500-Gram"]')
            assert_contains(page.locator('[data-testid="weight-live-amount"]').inner_text(), "80.00", "Dal 500g live calc")
            page.click('[data-testid="weight-add-btn"]')

            # Manual Custom Item: Biscuit 2 Piece @ 20 = 40.00
            page.click('[data-testid="add-custom-item-btn"]')
            page.wait_for_selector('[data-testid="custom-item-modal"]')
            page.fill('[data-testid="custom-name-en"]', "Biscuit")
            page.fill('[data-testid="custom-qty"]', "2")
            page.select_option('[data-testid="custom-unit"]', "Piece")
            page.fill('[data-testid="custom-rate"]', "20")
            assert_contains(page.locator('[data-testid="custom-live-amount"]').inner_text(), "40.00", "Custom Biscuit live calc")
            page.click('[data-testid="custom-add-btn"]')

            # Apply NPR 5 discount -> Subtotal 145.00, Discount 5.00, Total 140.00
            page.click('[data-testid="discount-type-amount"]')
            page.fill('[data-testid="discount-input"]', "5")
            assert_contains(page.locator('[data-testid="bill-subtotal"]').inner_text(), "145.00", "Bill subtotal")
            assert_contains(page.locator('[data-testid="bill-discount"]').inner_text(), "5.00", "Bill discount")
            assert_contains(page.locator('[data-testid="bill-total"]').inner_text(), "140.00", "Bill grand total")

            # Select CASH and Save Bill
            page.click('[data-testid="payment-CASH"]')
            page.click('[data-testid="save-bill-btn"]')
            page.wait_for_selector('[data-testid="receipt-modal"]')

            receipt_text = page.locator('[data-testid="receipt-modal"] [data-testid="receipt-view"]').inner_text()
            for expected_str in [
                "0001",
                "Rice (चामल)",
                "250 Gram",
                "Rs.25.00",
                "Dal (दाल)",
                "500 Gram",
                "Rs.80.00",
                "Biscuit",
                "Rs.40.00",
                "NPR 140.00",
                "CASH",
                "धन्यवाद!",
                "फेरि आउनुहोला।",
            ]:
                assert_contains(receipt_text, expected_str, "Receipt #0001")
            passed.append("4. New Bill #0001: Rice 250g (25) + Dal 500g (80) + Biscuit 2pc@20 (40) - 5 = NPR 140.00 + bilingual receipt verified")

            # ------------------------------------------------------------------
            # TEST 5: Reload Page -> IndexedDB Persistence Verified
            # ------------------------------------------------------------------
            page.reload(wait_until="networkidle")
            page.wait_for_selector('[data-testid="dashboard-view"]')
            assert page.locator('[data-testid="today-sales-value"]').inner_text().strip() == "NPR 140.00"
            assert page.locator('[data-testid="today-bills-value"]').inner_text().strip() == "1"
            assert page.locator('[data-testid="today-cash-value"]').inner_text().strip() == "NPR 140.00"
            passed.append("5. IndexedDB Persistence: Reload preserved Today's Sales NPR 140.00, Bills 1, Cash NPR 140.00")

            # ------------------------------------------------------------------
            # TEST 6: Second Bill with QR + 10% Discount -> Daily Sales Report
            # ------------------------------------------------------------------
            page.click('[data-testid="dashboard-new-bill"]')
            page.wait_for_selector('[data-testid="new-bill-view"]')
            page.click('[data-testid="catalog-item-item-cooking-oil"]')
            page.wait_for_selector('[data-testid="weight-modal"]')
            page.click('[data-testid="quick-qty-500-ML"]')
            assert_contains(page.locator('[data-testid="weight-live-amount"]').inner_text(), "130.00", "Oil 500ml")
            page.click('[data-testid="weight-add-btn"]')

            page.click('[data-testid="discount-type-percent"]')
            page.fill('[data-testid="discount-input"]', "10")
            assert_contains(page.locator('[data-testid="bill-total"]').inner_text(), "117.00", "Bill #0002 total")

            page.click('[data-testid="payment-QR"]')
            page.click('[data-testid="save-bill-btn"]')
            page.wait_for_selector('[data-testid="receipt-modal"]')
            assert_contains(page.locator('[data-testid="receipt-modal"] [data-testid="receipt-view"]').inner_text(), "0002", "Bill #0002")
            page.click('[data-testid="receipt-close-btn"]')

            page.click('[data-testid="nav-home"]')
            page.click('[data-testid="dashboard-today-sales"]')
            page.wait_for_selector('[data-testid="report-view"]')
            assert_contains(page.locator('[data-testid="report-total-sales"]').inner_text(), "NPR 257.00", "Report Total Sales")
            assert_contains(page.locator('[data-testid="report-total-bills"]').inner_text(), "2", "Report Total Bills")
            assert_contains(page.locator('[data-testid="report-cash-sales"]').inner_text(), "NPR 140.00", "Report Cash")
            assert_contains(page.locator('[data-testid="report-qr-sales"]').inner_text(), "NPR 117.00", "Report QR")
            assert_contains(page.locator('[data-testid="report-total-discounts"]').inner_text(), "NPR 18.00", "Report Discounts")
            passed.append("6. Daily Sales Report: Cash NPR 140.00 + QR NPR 117.00 = Total NPR 257.00, 2 bills, Discounts NPR 18.00")

            # ------------------------------------------------------------------
            # TEST 7: Bill History — Search, Date Filter, View Details, Reprint, NO Delete
            # ------------------------------------------------------------------
            page.click('[data-testid="nav-home"]')
            page.click('[data-testid="dashboard-bill-history"]')
            page.wait_for_selector('[data-testid="history-view"]')

            page.fill('[data-testid="history-search-input"]', "0001")
            assert page.locator('[data-testid="history-bill-row-0001"]').is_visible()
            assert page.locator('[data-testid="history-bill-row-0002"]').count() == 0
            page.fill('[data-testid="history-search-input"]', "")

            page.fill('[data-testid="history-date-input"]', "2020-01-01")
            assert page.locator('[data-testid^="history-bill-row-"]').count() == 0
            today_key = datetime.now().strftime("%Y-%m-%d")
            page.fill('[data-testid="history-date-input"]', today_key)
            assert page.locator('[data-testid^="history-bill-row-"]').count() == 2

            # Verify NO delete button exists inside history view
            assert page.locator('[data-testid="history-view"] button', has_text="Delete").count() == 0, "Delete button must NOT exist in Bill History"
            assert page.locator('[data-testid="history-view"] button', has_text="Remove").count() == 0, "Remove button must NOT exist in Bill History"

            page.click('[data-testid="history-bill-row-0001"]')
            page.wait_for_selector('[data-testid="receipt-modal"]')
            assert_contains(page.locator('[data-testid="receipt-modal"] [data-testid="receipt-view"]').inner_text(), "Rice (चामल)", "History bill detail")
            before_prints = page.evaluate("window.__printCalls")
            page.click('[data-testid="receipt-print-btn"]')
            after_prints = page.evaluate("window.__printCalls")
            assert after_prints > before_prints, "Reprint did not trigger window.print()"
            page.click('[data-testid="receipt-close-btn"]')
            passed.append("7. Bill History: Search #0001, Date filter, Detail modal, Reprint & zero delete buttons verified")

            # ------------------------------------------------------------------
            # TEST 8: Printer Settings — 58mm <-> 80mm, Test Printer, Honest BT Note
            # ------------------------------------------------------------------
            page.click('[data-testid="nav-home"]')
            page.click('[data-testid="dashboard-printer-settings"]')
            page.wait_for_selector('[data-testid="printer-view"]')

            page.click('[data-testid="paper-size-80mm"]')
            page.wait_for_selector('[data-testid="printer-live-preview"] [data-paper="80mm"]')
            page.click('[data-testid="paper-size-58mm"]')
            page.wait_for_selector('[data-testid="printer-live-preview"] [data-paper="58mm"]')

            page.click('[data-testid="conn-bluetooth"]')
            page.wait_for_selector('[data-testid="bluetooth-web-note"]')
            bt_note = page.locator('[data-testid="bluetooth-web-note"]').inner_text()
            assert_contains(bt_note, "Android APK", "Honest Web Bluetooth note")

            page.click('[data-testid="conn-browser"]')
            page.wait_for_function("() => !document.querySelector('[data-testid=\"bluetooth-web-note\"]')")
            before_test_print = page.evaluate("window.__printCalls")
            page.click('[data-testid="test-printer-btn"]')
            page.wait_for_function("(prev) => window.__printCalls > prev", arg=before_test_print)
            after_test_print = page.evaluate("window.__printCalls")
            assert after_test_print > before_test_print, "Test Printer did not invoke print"

            page.click('[data-testid="nav-home"]')
            assert page.locator('[data-testid="today-bills-value"]').inner_text().strip() == "2", "Test Printer must not create a real bill!"
            passed.append("8. Printer Settings: 58mm <-> 80mm preview, Test Printer (no dummy bill), honest Web Bluetooth notice verified")

            # ------------------------------------------------------------------
            # TEST 9: JSON Backup Export & Non-Destructive Restore
            # ------------------------------------------------------------------
            page.click('[data-testid="nav-settings"]')
            page.wait_for_selector('[data-testid="settings-view"]')

            with page.expect_download() as dl_info:
                page.click('[data-testid="backup-export-btn"]')
            download = dl_info.value
            backup_path = os.path.join(tempfile.gettempdir(), "kirana-e2e-backup.json")
            download.save_as(backup_path)

            with open(backup_path, "r", encoding="utf-8") as f:
                backup_data = json.load(f)
            assert backup_data["app"] == "MY_KIRANA_BILL"
            assert len(backup_data["items"]) == 12
            assert len(backup_data["bills"]) == 2
            assert backup_data["lastBillSequence"] == 2

            # Create a 3rd bill (#0003) AFTER exporting backup
            page.click('[data-testid="nav-home"]')
            page.click('[data-testid="dashboard-new-bill"]')
            page.click('[data-testid="catalog-item-item-salt"]')
            page.click('[data-testid="weight-add-btn"]')
            page.click('[data-testid="payment-CASH"]')
            page.click('[data-testid="save-bill-btn"]')
            page.wait_for_selector('[data-testid="receipt-modal"]')
            assert_contains(page.locator('[data-testid="receipt-modal"] [data-testid="receipt-view"]').inner_text(), "0003", "Bill #0003 before restore")
            page.click('[data-testid="receipt-close-btn"]')

            # Restore older 2-bill backup -> bill #0003 MUST be preserved!
            page.click('[data-testid="nav-settings"]')
            page.wait_for_selector('[data-testid="settings-view"]')
            page.set_input_files('[data-testid="backup-import-input"]', backup_path)
            page.wait_for_function(
                "() => document.querySelector('[data-testid=\"backup-status-msg\"]')?.textContent?.trim().length > 0"
            )
            page.click('[data-testid="nav-home"]')
            assert page.locator('[data-testid="today-bills-value"]').inner_text().strip() == "3", "Older backup restore must NEVER lose newer bill #0003!"
            assert page.locator('[data-testid="today-sales-value"]').inner_text().strip() == "NPR 287.00"
            passed.append("9. JSON Backup & Restore: Export validated (12 items, 2 bills) + restoring older backup preserved newer bill #0003 (3 bills, NPR 287.00)")

            # ------------------------------------------------------------------
            # TEST 10: 100% Offline Mode Billing (context.set_offline(True))
            # ------------------------------------------------------------------
            context.set_offline(True)
            page.evaluate("window.dispatchEvent(new Event('offline'))")
            page.click('[data-testid="dashboard-new-bill"]')
            page.wait_for_selector('[data-testid="new-bill-view"]')
            page.click('[data-testid="catalog-item-item-tea"]')
            page.click('[data-testid="weight-add-btn"]')
            page.click('[data-testid="payment-CASH"]')
            page.click('[data-testid="save-bill-btn"]')
            page.wait_for_selector('[data-testid="receipt-modal"]')
            assert_contains(page.locator('[data-testid="receipt-modal"] [data-testid="receipt-view"]').inner_text(), "0004", "Offline Bill #0004")
            assert_contains(page.locator('[data-testid="receipt-modal"] [data-testid="receipt-view"]').inner_text(), "NPR 120.00", "Offline Bill #0004 amount")
            page.click('[data-testid="receipt-close-btn"]')

            page.click('[data-testid="nav-home"]')
            assert page.locator('[data-testid="today-bills-value"]').inner_text().strip() == "4"
            assert page.locator('[data-testid="today-sales-value"]').inner_text().strip() == "NPR 407.00"
            passed.append("10. Offline Mode (offline=True): Created Bill #0004 (Tea, NPR 120.00) 100% offline; Dashboard shows 4 bills, NPR 407.00")

            context.set_offline(False)
            browser.close()

        if console_errors or page_errors:
            raise AssertionError(f"Browser errors detected! console={console_errors}, page={page_errors}")

        print("\n=== ALL 10 HEADLESS CHROMIUM E2E TESTS PASSED ===")
        for p_msg in passed:
            print("  [PASS]", p_msg)
        print("  [PASS] Zero browser console errors & zero uncaught page errors")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()


if __name__ == "__main__":
    run_e2e()
