import React, { useMemo, useState } from 'react';
import { Edit3, Package, Plus, Search, Trash2, X } from 'lucide-react';
import type { GroceryItem, UnitType } from '../types';
import { useI18n } from '../i18n/I18nContext';
import { deleteItem, saveItem } from '../db/database';
import { formatNPR, formatUnitLabel } from '../utils/formatters';
import { ALL_UNITS, formatItemTitle, tr } from '../components/uiHelpers';

interface ItemsPageProps {
  items: GroceryItem[];
  onItemsChanged: () => Promise<void> | void;
}

interface ItemFormState {
  id?: string;
  nameEn: string;
  nameNe: string;
  price: string;
  unit: UnitType;
  barcode: string;
}

const EMPTY_FORM: ItemFormState = {
  nameEn: '',
  nameNe: '',
  price: '',
  unit: 'KG',
  barcode: '',
};

export const ItemsPage: React.FC<ItemsPageProps> = ({
  items,
  onItemsChanged,
}) => {
  const { language } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<ItemFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<GroceryItem | null>(
    null,
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.nameEn.toLowerCase().includes(q) ||
        item.nameNe.toLowerCase().includes(q) ||
        (item.barcode && item.barcode.toLowerCase().includes(q)),
    );
  }, [items, searchQuery]);

  const openAddModal = () => {
    setForm(EMPTY_FORM);
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: GroceryItem) => {
    setForm({
      id: item.id,
      nameEn: item.nameEn,
      nameNe: item.nameNe,
      price: String(item.price),
      unit: item.unit,
      barcode: item.barcode ?? '',
    });
    setError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const nameEn = form.nameEn.trim();
    const nameNe = form.nameNe.trim();
    const price = Number.parseFloat(form.price);

    if (!nameEn && !nameNe) {
      setError(
        tr(
          language,
          'Please enter an item name (English or Nepali).',
          'कृपया सामानको नाम (अंग्रेजी वा नेपाली) लेख्नुहोस्।',
        ),
      );
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError(
        tr(
          language,
          'Please enter a valid price greater than 0.',
          'कृपया ० भन्दा बढी मान्य मूल्य लेख्नुहोस्।',
        ),
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await saveItem({
        id: form.id,
        nameEn: nameEn || nameNe,
        nameNe: nameNe || nameEn,
        price,
        unit: form.unit,
        barcode: form.barcode.trim() || undefined,
      });
      await onItemsChanged();
      setModalOpen(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr(language, 'Failed to save item.', 'सामान सुरक्षित गर्न सकिएन।'),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDeleteItem) return;
    await deleteItem(confirmDeleteItem.id);
    setConfirmDeleteItem(null);
    await onItemsChanged();
  };

  return (
    <main className="max-w-4xl mx-auto px-3 sm:px-4 py-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            {tr(language, 'Manage Items', 'सामान व्यवस्थापन')}
          </h1>
          <p className="text-sm text-slate-600">
            {tr(
              language,
              `${items.length} grocery items saved`,
              `${items.length} सामान सुरक्षित छन्`,
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          data-testid="add-new-item-btn"
          className="min-h-[48px] px-4 rounded-xl bg-green-700 hover:bg-green-800 active:bg-green-900 text-white font-bold text-sm sm:text-base inline-flex items-center gap-2 shadow-xs"
        >
          <Plus className="w-5 h-5" />
          {tr(language, 'Add New Item', 'नयाँ सामान थप्नुहोस्')}
        </button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          data-testid="items-search-input"
          placeholder={tr(
            language,
            'Search items by English name, नेपाली name, or barcode...',
            'सामान खोज्नुहोस् (नाम वा बारकोड)...',
          )}
          className="w-full min-h-[48px] pl-11 pr-10 rounded-xl border-2 border-slate-200 focus:border-green-700 focus:outline-none bg-white text-base"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label={tr(language, 'Clear search', 'खोज मेटाउनुहोस्')}
            className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Items List */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-8 text-center space-y-2">
          <Package className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="font-semibold text-slate-700">
            {tr(language, 'No items found.', 'कुनै सामान फेला परेन।')}
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden shadow-2xs">
          {filteredItems.map((item) => {
            const title = formatItemTitle(item.nameEn, item.nameNe, language);
            return (
              <div
                key={item.id}
                data-testid={`manage-item-${item.id}`}
                className="p-3.5 sm:p-4 flex items-center justify-between gap-3 hover:bg-green-50/30"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-slate-900 text-base leading-snug">
                    {title.primary}
                    {title.secondary && (
                      <span className="text-slate-500 font-medium text-sm ml-1.5">
                        ({title.secondary})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-sm">
                    <span className="font-extrabold text-green-700">
                      {formatNPR(item.price)} / {formatUnitLabel(item.unit, language)}
                    </span>
                    {item.barcode && (
                      <span className="text-xs text-slate-500 font-mono bg-slate-100 px-2 py-0.5 rounded">
                        #{item.barcode}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    aria-label={tr(language, `Edit ${item.nameEn}`, `${item.nameNe} सम्पादन`)}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-green-50 hover:border-green-400 text-slate-800 font-semibold text-sm inline-flex items-center gap-1.5"
                  >
                    <Edit3 className="w-4 h-4 text-green-700" />
                    <span className="hidden sm:inline">
                      {tr(language, 'Edit', 'सम्पादन')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteItem(item)}
                    aria-label={tr(language, `Delete ${item.nameEn}`, `${item.nameNe} मेटाउनुहोस्`)}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-300 text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Item Modal (STRICTLY NO STOCK/INVENTORY FIELDS) */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            form.id
              ? tr(language, 'Edit Item', 'सामान सम्पादन')
              : tr(language, 'Add New Item', 'नयाँ सामान थप्नुहोस्')
          }
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[92vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3.5 bg-green-50 border-b border-green-100">
              <h2 className="font-bold text-slate-900 text-lg">
                {form.id
                  ? tr(language, 'Edit Item', 'सामान सम्पादन गर्नुहोस्')
                  : tr(language, 'Add New Item', 'नयाँ सामान थप्नुहोस्')}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={tr(language, 'Close', 'बन्द गर्नुहोस्')}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-4 space-y-3.5 overflow-y-auto">
              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm font-medium"
                >
                  {error}
                </div>
              )}

              <div>
                <label
                  htmlFor="item-name-en"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  {tr(language, 'English Name', 'अंग्रेजी नाम')} *
                </label>
                <input
                  id="item-name-en"
                  type="text"
                  value={form.nameEn}
                  onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                  placeholder="e.g. Rice"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base"
                  required
                />
              </div>

              <div>
                <label
                  htmlFor="item-name-ne"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  {tr(language, 'Nepali Name (नेपाली नाम)', 'नेपाली नाम')}
                </label>
                <input
                  id="item-name-ne"
                  type="text"
                  value={form.nameNe}
                  onChange={(e) => setForm({ ...form, nameNe: e.target.value })}
                  placeholder="जस्तै: चामल"
                  className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="item-price"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    {tr(language, 'Price (NPR)', 'मूल्य (रु)')} *
                  </label>
                  <input
                    id="item-price"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="100"
                    className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="item-unit"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    {tr(language, 'Unit', 'एकाइ')} *
                  </label>
                  <select
                    id="item-unit"
                    value={form.unit}
                    onChange={(e) =>
                      setForm({ ...form, unit: e.target.value as UnitType })
                    }
                    className="w-full min-h-[46px] px-3 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-bold bg-white"
                  >
                    {ALL_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {formatUnitLabel(u, language)} ({u})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="item-barcode"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  {tr(language, 'Barcode (Optional)', 'बारकोड (ऐच्छिक)')}
                </label>
                <input
                  id="item-barcode"
                  type="text"
                  value={form.barcode}
                  onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                  placeholder={tr(language, 'Optional barcode number', 'ऐच्छिक बारकोड नम्बर')}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border-2 border-slate-300 focus:border-green-700 focus:outline-none text-base font-mono"
                />
              </div>

              <div className="pt-2 flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="flex-1 min-h-[48px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
                >
                  {tr(language, 'Cancel', 'रद्द गर्नुहोस्')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[48px] rounded-xl bg-green-700 hover:bg-green-800 disabled:opacity-60 text-white font-bold"
                >
                  {saving
                    ? tr(language, 'Saving...', 'सुरक्षित हुँदैछ...')
                    : tr(language, 'Save Item', 'सुरक्षित गर्नुहोस्')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Item Confirmation Modal */}
      {confirmDeleteItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full max-w-sm rounded-2xl shadow-xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-bold text-lg text-slate-900">
              {tr(language, 'Delete Item?', 'सामान मेटाउने?')}
            </h2>
            <p className="text-sm text-slate-600">
              {tr(
                language,
                `Remove "${confirmDeleteItem.nameEn}" from your items list? Existing saved bills will NOT be affected.`,
                `"${confirmDeleteItem.nameNe || confirmDeleteItem.nameEn}" सामान सूचीबाट हटाउने? पुराना सुरक्षित बिलहरू सुरक्षित नै रहनेछन्।`,
              )}
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteItem(null)}
                className="flex-1 min-h-[46px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold"
              >
                {tr(language, 'Cancel', 'रद्द')}
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirmed}
                className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold"
              >
                {tr(language, 'Delete', 'मेटाउनुहोस्')}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
};
