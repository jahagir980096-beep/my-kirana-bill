import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  History,
  Settings,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { APP_VERSION } from '../utils/offlineUpdater';
import type { AppPage } from './uiHelpers';
import { tr } from './uiHelpers';

interface TopBarProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onBack?: () => void;
  onForward?: () => void;
  isOnline: boolean;
  onOpenCalculator?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  currentPage,
  onNavigate,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  isOnline,
  onOpenCalculator,
}) => {
  const { language, toggleLanguage } = useI18n();
  const isHome = currentPage === 'dashboard';
  const effectiveCanGoBack = onBack ? Boolean(canGoBack) : !isHome;
  const effectiveCanGoForward = Boolean(onForward && canGoForward);
  const showMobileNavButtons = !isHome || effectiveCanGoBack || effectiveCanGoForward;

  const handleBackClick = () => {
    if (onBack) {
      if (effectiveCanGoBack) onBack();
    } else if (!isHome) {
      onNavigate('dashboard');
    }
  };

  const handleForwardClick = () => {
    if (onForward && effectiveCanGoForward) {
      onForward();
    }
  };

  return (
    <header className="no-print sticky top-0 z-30 bg-white border-b border-slate-200 shadow-xs shrink-0 overflow-hidden">
      <div className="w-full max-w-5xl lg:max-w-none mx-auto px-2 sm:px-4 h-14 sm:h-16 lg:h-12 flex items-center justify-between gap-1.5 sm:gap-2">
        {/* Left: Back & Forward keys + App Logo & Title */}
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 overflow-hidden">
          <div
            className={`${
              showMobileNavButtons ? 'inline-flex' : 'hidden sm:inline-flex'
            } items-center gap-1 shrink-0`}
          >
            <button
              type="button"
              onClick={handleBackClick}
              disabled={!effectiveCanGoBack}
              data-testid="topbar-back-btn"
              aria-label={tr(language, 'Back to Dashboard', 'पछाडि जानुहोस्')}
              title={tr(language, 'Back (Alt+←)', 'पछाडि (Alt+←)')}
              className={`min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-xl lg:rounded-lg border shrink-0 transition-colors ${
                effectiveCanGoBack
                  ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-green-50 hover:text-green-800 hover:border-green-300 active:bg-green-100'
                  : 'border-slate-200/70 bg-slate-50/50 text-slate-300 cursor-not-allowed'
              }`}
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5 lg:w-4 lg:h-4" />
            </button>
            <button
              type="button"
              onClick={handleForwardClick}
              disabled={!effectiveCanGoForward}
              data-testid="topbar-forward-btn"
              aria-label={tr(language, 'Forward', 'अगाडि जानुहोस्')}
              title={tr(language, 'Forward (Alt+→)', 'अगाडि (Alt+→)')}
              className={`min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] lg:min-h-[32px] lg:min-w-[32px] inline-flex items-center justify-center rounded-xl lg:rounded-lg border shrink-0 transition-colors ${
                effectiveCanGoForward
                  ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-green-50 hover:text-green-800 hover:border-green-300 active:bg-green-100'
                  : 'border-slate-200/70 bg-slate-50/50 text-slate-300 cursor-not-allowed'
              }`}
            >
              <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 lg:w-4 lg:h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="flex items-center gap-1.5 sm:gap-2 text-left min-h-[38px] sm:min-h-[44px] lg:min-h-[36px] rounded-xl lg:rounded-lg px-1 sm:px-1.5 hover:bg-green-50 focus:outline-none focus:ring-2 focus:ring-green-600 min-w-0"
          >
            <img
              src="./icon-192.png"
              alt="MY KIRANA BILL"
              className="w-8 h-8 sm:w-9 sm:h-9 lg:w-8 lg:h-8 rounded-full object-cover bg-white ring-1 ring-green-200 shrink-0"
            />
            <span className={`${showMobileNavButtons ? 'hidden sm:block' : 'block'} min-w-0 truncate`}>
              <span className="block font-extrabold text-xs sm:text-lg lg:text-sm tracking-tight text-slate-900 leading-tight truncate">
                MY KIRANA BILL
              </span>
              <span className="hidden sm:block text-[11px] lg:text-[10px] font-medium text-green-700 leading-tight">
                {tr(language, 'Nepal Grocery POS', 'किराना बिलिङ प्रणाली')} • v{APP_VERSION}
              </span>
            </span>
          </button>
        </div>

        {/* Right: Offline/Online status + Language Switch + Quick Actions */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Offline / Online indicator (hidden on narrow mobile when Online to prevent crowding) */}
          <span
            title={
              isOnline
                ? tr(language, 'Online (Offline Ready)', 'अनलाइन (अफलाइन तयार)')
                : tr(language, 'Offline Mode — Saved Locally', 'अफलाइन मोड — मोबाइलमै सुरक्षित')
            }
            className={`${
              isOnline ? 'hidden sm:inline-flex' : 'inline-flex'
            } items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 lg:py-1 rounded-full text-xs lg:text-[11px] font-semibold border ${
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
            className="min-h-[38px] sm:min-h-[44px] lg:min-h-[34px] px-2 sm:px-3 lg:px-2.5 rounded-xl lg:rounded-lg border-2 border-green-700 bg-green-50 text-green-900 font-bold text-xs sm:text-sm lg:text-xs hover:bg-green-100 active:bg-green-200 inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap"
          >
            <span className={language === 'en' ? 'text-green-800 underline decoration-2 underline-offset-2' : 'text-slate-500 font-medium'}>
              EN
            </span>
            <span className="text-slate-400">/</span>
            <span className={language === 'ne' ? 'text-green-800 underline decoration-2 underline-offset-2' : 'text-slate-500 font-medium'}>
              नेपाली
            </span>
          </button>

          {/* Quick Bill History Button */}
          <button
            type="button"
            onClick={() => onNavigate('bill-history')}
            data-testid="topbar-bill-history-btn"
            aria-label={tr(language, 'Bill History', 'बिल इतिहास')}
            title={tr(language, 'Bill History', 'बिल इतिहास')}
            className={`min-h-[38px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] lg:min-h-[34px] lg:min-w-0 px-2 sm:px-3 lg:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl lg:rounded-lg border font-bold text-xs ${
              currentPage === 'bill-history'
                ? 'bg-green-700 text-white border-green-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300'
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline">
              {tr(language, 'Bills', 'बिल इतिहास')}
            </span>
          </button>

          {/* Calculator & NPR-INR Batta (F9) Button */}
          {onOpenCalculator && (
            <button
              type="button"
              onClick={onOpenCalculator}
              data-testid="topbar-calculator-btn"
              aria-label={tr(
                language,
                'Calculator & INR-NPR Batta (F9)',
                'क्याल्कुलेटर र भारु-नेरु बट्टा (F9)',
              )}
              title={tr(
                language,
                'Calculator & INR-NPR Batta (Press F9)',
                'क्याल्कुलेटर र भारु-नेरु बट्टा (F9 थिच्नुहोस्)',
              )}
              className="min-h-[38px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] lg:min-h-[34px] lg:min-w-0 px-2 sm:px-3 lg:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl lg:rounded-lg border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 font-bold text-xs"
            >
              <Calculator className="w-4 h-4 text-amber-700 shrink-0" />
              <span className="hidden md:inline">
                {tr(language, 'Calc', 'हिसाब')}
              </span>
              <kbd className="hidden lg:inline-block px-1 py-0.2 rounded bg-amber-200/80 text-[10px] font-mono">
                F9
              </kbd>
            </button>
          )}

          {/* Customers / बाँकी खाता Button */}
          <button
            type="button"
            onClick={() => onNavigate('customers')}
            data-testid="customers-nav-button"
            aria-label={tr(language, 'Customers & Due (बाँकी खाता)', 'ग्राहक बाँकी खाता')}
            title={tr(language, 'Customers & Due (बाँकी खाता)', 'ग्राहक बाँकी खाता')}
            className={`min-h-[38px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] lg:min-h-[34px] lg:min-w-0 px-2 sm:px-3 lg:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl lg:rounded-lg border font-bold text-xs ${
              currentPage === 'customers'
                ? 'bg-rose-700 text-white border-rose-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50 hover:text-rose-800 hover:border-rose-300'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline">
              {tr(language, 'Customers', 'बाँकी खाता')}
            </span>
          </button>

          {/* Shop Settings Gear */}
          <button
            type="button"
            onClick={() => onNavigate('shop-settings')}
            data-testid="shop-settings-button"
            aria-label={tr(language, 'Shop Settings', 'पसल सेटिङ')}
            title={tr(language, 'Shop Settings', 'पसल सेटिङ')}
            className={`min-h-[38px] min-w-[38px] sm:min-h-[44px] sm:min-w-[44px] lg:min-h-[34px] lg:min-w-[34px] inline-flex items-center justify-center rounded-xl lg:rounded-lg border ${
              currentPage === 'shop-settings'
                ? 'bg-green-700 text-white border-green-700'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-green-50 hover:text-green-800 hover:border-green-300'
            }`}
          >
            <Settings className="w-4 h-4 sm:w-5 sm:h-5 lg:w-4 lg:h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
