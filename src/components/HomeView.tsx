import React from 'react';
import {
  ArrowRight,
  Banknote,
  Building2,
  ClipboardList,
  Hammer,
  Package,
  Users,
  Wrench,
} from 'lucide-react';
import type { ModuleKey, ModulePermissions, StoreSettings } from '../types';
import {
  calculate22kGoldRate,
  canReadModule,
  DEFAULT_GOLD_22K_MULTIPLIER_PERCENT,
  formatINR,
  formatWeight,
  type HomeMetrics,
} from '../utils/ledger';

interface HomeViewProps {
  metrics: HomeMetrics;
  settings: StoreSettings;
  permissions: ModulePermissions;
  onOpenModule: (module: ModuleKey) => void;
  onOpenSettings: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  metrics,
  settings,
  permissions,
  onOpenModule,
  onOpenSettings,
}) => {
  const blocks: Array<{
    key: ModuleKey;
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    primaryValue: string;
    secondaryValue?: string;
    valueTone?: 'neutral' | 'positive' | 'negative';
    caption: string;
  }> = [
    {
      key: 'cash',
      title: 'Cash',
      icon: Banknote,
      primaryValue: `${metrics.todayCashNet >= 0 ? '+' : ''}${formatINR(metrics.todayCashNet)}`,
      valueTone:
        metrics.todayCashNet > 0
          ? 'positive'
          : metrics.todayCashNet < 0
            ? 'negative'
            : 'neutral',
      caption: 'Today’s net',
    },
    {
      key: 'customers',
      title: 'Customers',
      icon: Users,
      primaryValue: formatINR(metrics.customersReceivableCash),
      valueTone: metrics.customersReceivableCash > 0 ? 'positive' : 'neutral',
      caption: 'Total receivable',
    },
    {
      key: 'workers',
      title: 'Workers',
      icon: Hammer,
      primaryValue: `Gold ${formatWeight(metrics.workersGoldHeldGrams, 'gold')}`,
      secondaryValue: `Silver ${formatWeight(metrics.workersSilverHeldGrams, 'silver')}`,
      caption: 'Metal with workers',
    },
    {
      key: 'dealers',
      title: 'Dealers',
      icon: Building2,
      primaryValue: formatINR(metrics.dealersNetPayableCash),
      secondaryValue:
        metrics.dealersWeOweGoldGrams > 0
          ? `Gold ${formatWeight(metrics.dealersWeOweGoldGrams, 'gold')}`
          : undefined,
      valueTone: metrics.dealersNetPayableCash > 0 ? 'negative' : 'neutral',
      caption: 'Net payable',
    },
    {
      key: 'orders',
      title: 'Orders',
      icon: ClipboardList,
      primaryValue: `${metrics.openOrdersCount}`,
      caption: metrics.openOrdersCount === 1 ? 'Open order' : 'Open orders',
    },
    {
      key: 'repairs',
      title: 'Repairs',
      icon: Wrench,
      primaryValue: `${metrics.pendingRepairsCount}`,
      caption: metrics.pendingRepairsCount === 1 ? 'Item pending' : 'Items pending',
    },
    {
      key: 'stock',
      title: 'Stock',
      icon: Package,
      primaryValue: `Gold ${formatWeight(metrics.stockGoldInHandGrams, 'gold')}`,
      secondaryValue: `Silver ${formatWeight(metrics.stockSilverInHandGrams, 'silver')}`,
      caption: 'Gold & silver in hand',
    },
  ];

  const visibleBlocks = blocks.filter((b) => canReadModule(permissions, b.key));

  return (
    <div className="space-y-6">
      {/* Side-by-side Gold & Silver Manual Rates Strip (Display only, editable in Settings) */}
      <section
        aria-label="Today's gold and silver rates"
        className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-4 sm:p-5"
      >
        <div className="flex items-center justify-between gap-4 mb-3">
          <h2 className="text-sm font-medium text-[#6E6557] dark:text-[#A99E8C]">
            Today&apos;s manual reference rates
          </h2>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-sm font-medium text-[#875B15] dark:text-[#E8BC6E] hover:underline whitespace-nowrap shrink-0"
          >
            Update rates
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-6">
          <div className="flex items-baseline justify-between border-t border-[#F0EAE0] dark:border-[#26221B] pt-3 gap-2">
            <div className="min-w-0">
              <span className="text-sm font-semibold text-[#875B15] dark:text-[#F2C57C]">Gold 24K</span>
              <span className="ml-1.5 text-xs text-[#6E6557] dark:text-[#A99E8C]">per 10 g (Pure)</span>
            </div>
            <span className="text-lg font-semibold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2] shrink-0">
              {settings.goldRatePer10g > 0 ? formatINR(settings.goldRatePer10g) : 'Not set'}
            </span>
          </div>

          <div className="flex items-baseline justify-between border-t border-[#F0EAE0] dark:border-[#26221B] pt-3 gap-2">
            <div className="min-w-0">
              <span className="text-sm font-semibold text-[#A97624] dark:text-[#F8DFAA]">Gold 22K</span>
              <span className="ml-1.5 text-xs text-[#6E6557] dark:text-[#A99E8C]">
                per 10 g ({settings.gold22kMultiplierPercent ?? DEFAULT_GOLD_22K_MULTIPLIER_PERCENT}%)
              </span>
            </div>
            <span className="text-lg font-semibold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2] shrink-0">
              {settings.goldRatePer10g > 0
                ? formatINR(
                    calculate22kGoldRate(
                      settings.goldRatePer10g,
                      settings.gold22kMultiplierPercent ?? DEFAULT_GOLD_22K_MULTIPLIER_PERCENT
                    )
                  )
                : 'Not set'}
            </span>
          </div>

          <div className="flex items-baseline justify-between border-t border-[#F0EAE0] dark:border-[#26221B] pt-3 gap-2">
            <div className="min-w-0">
              <span className="text-sm font-semibold text-[#5C6168] dark:text-[#CBD1D8]">Silver</span>
              <span className="ml-1.5 text-xs text-[#6E6557] dark:text-[#A99E8C]">per 1 kg (999)</span>
            </div>
            <span className="text-lg font-semibold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2] shrink-0">
              {settings.silverRatePerKg > 0 ? formatINR(settings.silverRatePerKg) : 'Not set'}
            </span>
          </div>
        </div>
      </section>

      {/* Seven Large Tappable Module Blocks (MVP Spec Section 4) */}
      <section aria-label="Store modules">
        {visibleBlocks.length === 0 ? (
          <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-8 text-center">
            <p className="text-base text-[#595246] dark:text-[#BFB5A3]">
              No modules are assigned to this account yet. Ask the store owner to grant Read or Write access.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-5">
            {visibleBlocks.map((block) => {
              const Icon = block.icon;
              const isWideStock = block.key === 'stock' && visibleBlocks.length === 7;
              const toneClass =
                block.valueTone === 'positive'
                  ? 'text-[#15803D] dark:text-[#4ADE80]'
                  : block.valueTone === 'negative'
                    ? 'text-[#B91C1C] dark:text-[#F87171]'
                    : 'text-[#1C1915] dark:text-[#F5EFE2]';

              if (isWideStock) {
                return (
                  <button
                    key={block.key}
                    type="button"
                    onClick={() => onOpenModule(block.key)}
                    className="col-span-2 lg:col-span-3 group relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 hover:border-[#A97624] dark:hover:border-[#E8BC6E] active:scale-[0.995] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#875B15]"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-[#FAF4E8] dark:bg-[#241F17] flex items-center justify-center text-[#875B15] dark:text-[#E8BC6E] shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-lg font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                          {block.title}
                        </div>
                        <div className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
                          {block.caption}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-6 sm:gap-10">
                      <div>
                        <div className="text-xs font-medium text-[#875B15] dark:text-[#F2C57C]">Gold</div>
                        <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
                          {formatWeight(metrics.stockGoldInHandGrams, 'gold')}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs font-medium text-[#5C6168] dark:text-[#CBD1D8]">Silver</div>
                        <div className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
                          {formatWeight(metrics.stockSilverInHandGrams, 'silver')}
                        </div>
                      </div>
                      <ArrowRight className="hidden sm:block w-5 h-5 text-[#A99E8C] group-hover:text-[#875B15] dark:group-hover:text-[#E8BC6E] group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                );
              }

              return (
                <button
                  key={block.key}
                  type="button"
                  onClick={() => onOpenModule(block.key)}
                  className="group relative flex flex-col justify-between text-left rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-4 sm:p-6 min-h-[144px] sm:min-h-[164px] hover:border-[#A97624] dark:hover:border-[#E8BC6E] active:scale-[0.99] transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#875B15]"
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#FAF4E8] dark:bg-[#241F17] flex items-center justify-center text-[#875B15] dark:text-[#E8BC6E]">
                      <Icon className="w-5 h-5" />
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#A99E8C] group-hover:text-[#875B15] dark:group-hover:text-[#E8BC6E] group-hover:translate-x-0.5 transition-transform" />
                  </div>

                  <div className="mt-4 space-y-1">
                    <div className="text-base sm:text-lg font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                      {block.title}
                    </div>
                    <div className={`text-lg sm:text-2xl font-bold font-mono tabular-nums leading-tight ${toneClass}`}>
                      {block.primaryValue}
                    </div>
                    {block.secondaryValue && (
                      <div className="text-sm sm:text-base font-semibold font-mono tabular-nums text-[#595246] dark:text-[#C5BBA8]">
                        {block.secondaryValue}
                      </div>
                    )}
                    <div className="text-xs sm:text-sm text-[#6E6557] dark:text-[#A99E8C] pt-0.5">
                      {block.caption}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
