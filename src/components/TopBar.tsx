import React from 'react';
import { ArrowLeft, Settings, Store, Wifi, WifiOff } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { AppPage } from './uiHelpers';
import { tr } from './uiHelpers';

interface TopBarProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
  isOnline: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentPage,
  onNavigate,
  isOnline,
}) => {
  const { language, toggleLanguage } = useI18n();
  const isHome = currentPage === 'dashboard';

  return (
    <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 shadow-xs">
      <div className="max-w-5xl mx-auto px-3 sm:px-4 h-16 flex items-center justify-between gap-2">
        {/* Left: Back button (when off dashboard) + App Title */}
        <div className="flex items-center gap-2 min-w-0">
          {!isHome && (
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              aria-label={tr(language, 'Back to Dashboard', 'मुख्य पृष्ठमा फर्कनुहोस्')}
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-green-50 hover:text-green-800 hover:border-green-300 active:bg-green-100 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-2 text-left min-h-[44px] rounded-xl px-1.5 hover:bg-green-50 focus:outline-none focus:ring-2 focus:ring-green-600 min-w-0"
          >
            <span className="w-9 h-9 rounded-xl bg-green-700 text-white flex items-center justify-center shrink-0">
              <Store className="w-5 h-5" />
            </span>
            <span className="truncate">
              <span className="block font-extrabold text-base sm:text-lg tracking-tight text-slate-900 leading-tight truncate">
                MY KIRANA BILL
              </span>
              <span className="hidden sm:block text-[11px] font-medium text-green-700 leading-tight">
                {tr(language, 'Nepal Grocery POS', 'किराना बिलिङ प्रणाली')}
              </span>
            </span>
          </button>
        </div>

        {/* Right: Offline/Online status + Language Switch + Shop Settings */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Offline / Online indicator */}
          <span
            title={
              isOnline
                ? tr(language, 'Online (Offline Ready)', 'अनलाइन (अफलाइन तयार)')
                : tr(language, 'Offline Mode — Saved Locally', 'अफलाइन मोड — मोबाइलमै सुरक्षित')
            }
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-semibold border ${
              isOnline
                ? 'bg-green-50 text-green-800 border-green-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-green-700" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-700" />
            )}
            <span className="hidden sm:inline">
              {isOnline
                ? tr(language, 'Online', 'अनलाइन')
                : tr(language, 'Offline', 'अफलाइन')}
            </span>
          </span>

          {/* Prominent EN / नेपाली toggle */}
          <button
            type="button"
            onClick={toggleLanguage}
            data-testid="language-toggle"
            aria-label={tr(language, 'Switch language to Nepali', 'भाषा अंग्रेजीमा बदल्नुहोस्')}
            className="min-h-[44px] px-3 rounded-xl border-2 border-green-700 bg-green-50 text-green-900 font-bold text-sm hover:bg-green-100 active:bg-green-200 inline-flex items-center gap-1.5"
          >
            <span className={language === 'en' ? 'text-green-800 underline decoration-2 underline-offset-2' : 'text-slate-500 font-medium'}>
              EN
            </span>
            <span className="text-slate-400">/</span>
            <span className={language === 'ne' ? 'text-green-800 underline decoration-2 underline-offset-2' : 'text-slate-500 font-medium'}>
              नेपाली
            </span>
          </button>

          {/* Shop Settings Gear */}
          <button
            type="button"
            onClick={() => onNavigate('shop-settings')}
            data-testid="shop-settings-button"
            aria-label={tr(language, 'Shop Settings', 'पसल सेटिङ')}
            title={tr(language, 'Shop Settings', 'पसल सेटिङ')}
            className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border ${
              currentPage === 'shop-settings'
                ? 'bg-green-700 text-white border-green-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
};
