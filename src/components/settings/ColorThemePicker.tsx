import React, { useEffect, useMemo, useState } from 'react';
import { Check, Palette, RotateCcw, Sun, Layers } from 'lucide-react';
import {
  APP_THEMES,
  APP_THEME_CHANGE_EVENT,
  DEFAULT_APP_THEME_ID,
  applyAppTheme,
  getStoredThemeId,
  resetAppTheme,
  type AppThemeCategory,
  type AppThemeDefinition,
  type AppThemeId,
} from '../../utils/appThemes';

type FilterMode = 'all' | AppThemeCategory;

export const ColorThemePicker: React.FC = () => {
  const [activeThemeId, setActiveThemeId] = useState<AppThemeId>(getStoredThemeId);
  const [filter, setFilter] = useState<FilterMode>('all');
  const [justApplied, setJustApplied] = useState<string | null>(null);

  useEffect(() => {
    const onThemeChange = (e: Event) => {
      const custom = e as CustomEvent<AppThemeDefinition>;
      if (custom?.detail?.id) {
        setActiveThemeId(custom.detail.id);
      }
    };
    window.addEventListener(APP_THEME_CHANGE_EVENT, onThemeChange);
    return () => window.removeEventListener(APP_THEME_CHANGE_EVENT, onThemeChange);
  }, []);

  useEffect(() => {
    if (!justApplied) return;
    const t = window.setTimeout(() => setJustApplied(null), 2200);
    return () => window.clearTimeout(t);
  }, [justApplied]);

  const lightCount = useMemo(
    () => APP_THEMES.filter((t) => t.category === 'light').length,
    []
  );
  const splitCount = useMemo(
    () => APP_THEMES.filter((t) => t.category === 'split').length,
    []
  );

  const visibleThemes = useMemo(() => {
    if (filter === 'all') return APP_THEMES;
    return APP_THEMES.filter((t) => t.category === filter);
  }, [filter]);

  const activeTheme = useMemo(
    () => APP_THEMES.find((t) => t.id === activeThemeId) || APP_THEMES[0],
    [activeThemeId]
  );

  const handleSelectTheme = (theme: AppThemeDefinition) => {
    applyAppTheme(theme.id, true);
    setActiveThemeId(theme.id);
    setJustApplied(theme.name);
  };

  const handleReset = () => {
    const def = resetAppTheme();
    setActiveThemeId(def.id);
    setJustApplied(`${def.name} (Default)`);
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="bg-[var(--app-surface)] rounded-2xl border border-[var(--app-border)] p-5 shadow-2xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-[var(--app-primary-soft)] border border-[var(--app-primary-border)] text-[var(--app-primary)] flex items-center justify-center shrink-0">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-[var(--app-text)] tracking-tight">
              App Color Themes ({APP_THEMES.length} Presets)
            </h2>
            <p className="text-xs text-[var(--app-text-muted)] mt-0.5 leading-relaxed">
              Click any theme to preview and apply it instantly across the sidebar, workspace tabs, header,
              dashboard, charts, clock, and login screen. Saved automatically on this workstation.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-medium text-[var(--app-text-subtle)]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                  style={{ backgroundColor: activeTheme.swatch.primary }}
                />
                <span>
                  Active:{' '}
                  <strong className="text-[var(--app-text)] font-bold">{activeTheme.name}</strong>
                </span>
              </span>
              {justApplied && (
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--app-primary)]">
                  <Check className="w-3.5 h-3.5" />
                  <span>Applied {justApplied}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Category Filter Track */}
          <div className="flex items-center p-1 rounded-xl bg-[var(--app-preset-track)] border border-[var(--app-border)] gap-0.5">
            {(
              [
                { id: 'all', label: `All (${APP_THEMES.length})`, icon: Palette },
                { id: 'light', label: `Light (${lightCount})`, icon: Sun },
                { id: 'split', label: `Executive (${splitCount})`, icon: Layers },
              ] as Array<{ id: FilterMode; label: string; icon: React.ComponentType<{ className?: string }> }>
            ).map((opt) => {
              const Icon = opt.icon;
              const isSelected = filter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--app-surface)] text-[var(--app-text)] shadow-2xs border border-[var(--app-border)]'
                      : 'text-[var(--app-text-muted)] hover:text-[var(--app-text)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleReset}
            disabled={activeThemeId === DEFAULT_APP_THEME_ID}
            className="px-3 py-2 rounded-xl border border-[var(--app-border-strong)] bg-[var(--app-surface)] hover:bg-[var(--app-surface-hover)] text-[var(--app-text)] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
        </div>
      </div>

      {/* Theme Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {visibleThemes.map((theme) => {
          const isActive = theme.id === activeThemeId;
          const isDefault = theme.id === DEFAULT_APP_THEME_ID;
          const t = theme.tokens;

          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => handleSelectTheme(theme)}
              aria-pressed={isActive}
              className={`group text-left rounded-2xl border p-3 transition-all duration-150 cursor-pointer flex flex-col gap-2.5 bg-[var(--app-surface)] ${
                isActive
                  ? 'border-[var(--app-primary)] ring-2 ring-[var(--app-primary-soft-strong)] shadow-sm'
                  : 'border-[var(--app-border)] hover:border-[var(--app-border-strong)] hover:shadow-xs'
              }`}
            >
              {/* Mini App-Shell Live Swatch */}
              <div
                className="w-full h-24 rounded-xl overflow-hidden border flex"
                style={{
                  borderColor: t['--app-border'],
                  backgroundColor: t['--app-canvas'],
                }}
              >
                {/* Mini Sidebar */}
                <div
                  className="w-10 h-full shrink-0 p-1.5 flex flex-col justify-between border-r"
                  style={{
                    backgroundColor: t['--app-sidebar-bg'],
                    borderColor: t['--app-sidebar-border'],
                  }}
                >
                  <div className="space-y-1.5">
                    <div
                      className="w-full h-2.5 rounded-sm"
                      style={{ backgroundColor: t['--app-sidebar-cta-bg'] }}
                    />
                    <div
                      className="w-full h-1.5 rounded-sm"
                      style={{ backgroundColor: t['--app-sidebar-active-bg'] }}
                    />
                    <div
                      className="w-4/5 h-1 rounded-sm opacity-45"
                      style={{ backgroundColor: t['--app-sidebar-muted'] }}
                    />
                    <div
                      className="w-3/4 h-1 rounded-sm opacity-35"
                      style={{ backgroundColor: t['--app-sidebar-muted'] }}
                    />
                  </div>
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: t['--app-sidebar-active-text'] }}
                  />
                </div>

                {/* Mini Main Area */}
                <div className="flex-1 flex flex-col min-w-0">
                  {/* Mini Tab Bar */}
                  <div
                    className="h-3.5 px-1.5 flex items-end gap-1 border-b"
                    style={{
                      backgroundColor: t['--app-tabbar-bg'],
                      borderColor: t['--app-tabbar-border'],
                    }}
                  >
                    <div
                      className="w-7 h-2.5 rounded-t-xs border-t-2"
                      style={{
                        backgroundColor: t['--app-surface'],
                        borderTopColor: t['--app-primary'],
                      }}
                    />
                    <div
                      className="w-5 h-2 rounded-t-xs opacity-45"
                      style={{ backgroundColor: t['--app-tab-inactive-text'] }}
                    />
                  </div>

                  {/* Mini Header */}
                  <div
                    className="h-4 px-2 flex items-center justify-between border-b"
                    style={{
                      backgroundColor: t['--app-header-bg'],
                      borderColor: t['--app-header-border'],
                    }}
                  >
                    <div
                      className="w-10 h-1.5 rounded-full opacity-75"
                      style={{ backgroundColor: t['--app-text'] }}
                    />
                    <div
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: t['--app-primary'] }}
                    />
                  </div>

                  {/* Mini Cards & Chart */}
                  <div className="flex-1 p-1.5 flex flex-col justify-between gap-1.5">
                    <div className="grid grid-cols-3 gap-1">
                      <div
                        className="h-5 rounded-xs border p-0.5 flex flex-col justify-between"
                        style={{
                          backgroundColor: '#ffffff',
                          borderColor: t['--app-border'],
                        }}
                      >
                        <div
                          className="w-3/5 h-1 rounded-xs opacity-40"
                          style={{ backgroundColor: t['--app-text-muted'] }}
                        />
                        <div
                          className="w-4/5 h-1.5 rounded-xs"
                          style={{ backgroundColor: t['--app-primary'] }}
                        />
                      </div>
                      <div
                        className="h-5 rounded-xs border p-0.5 flex flex-col justify-between"
                        style={{
                          backgroundColor: '#ffffff',
                          borderColor: t['--app-border'],
                        }}
                      >
                        <div
                          className="w-3/5 h-1 rounded-xs opacity-40"
                          style={{ backgroundColor: t['--app-text-muted'] }}
                        />
                        <div
                          className="w-4/5 h-1.5 rounded-xs"
                          style={{ backgroundColor: t['--app-secondary'] }}
                        />
                      </div>
                      <div
                        className="h-5 rounded-xs border p-0.5 flex flex-col justify-between"
                        style={{
                          backgroundColor: t['--app-primary-soft'],
                          borderColor: t['--app-primary-border'],
                        }}
                      >
                        <div
                          className="w-3/5 h-1 rounded-xs opacity-50"
                          style={{ backgroundColor: t['--app-primary'] }}
                        />
                        <div
                          className="w-4/5 h-1.5 rounded-xs"
                          style={{ backgroundColor: t['--app-primary'] }}
                        />
                      </div>
                    </div>

                    <div
                      className="flex-1 rounded-xs border px-1.5 py-1 flex items-end gap-1"
                      style={{
                        backgroundColor: '#ffffff',
                        borderColor: t['--app-border'],
                      }}
                    >
                      <span
                        className="flex-1 h-2/5 rounded-t-xs"
                        style={{ backgroundColor: t['--app-primary-soft-strong'] }}
                      />
                      <span
                        className="flex-1 h-3/4 rounded-t-xs"
                        style={{ backgroundColor: t['--app-primary'] }}
                      />
                      <span
                        className="flex-1 h-1/2 rounded-t-xs"
                        style={{ backgroundColor: t['--app-secondary'] }}
                      />
                      <span
                        className="flex-1 h-4/5 rounded-t-xs"
                        style={{ backgroundColor: t['--app-primary-2'] }}
                      />
                      <span
                        className="flex-1 h-3/5 rounded-t-xs"
                        style={{ backgroundColor: t['--app-primary'] }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Meta Row */}
              <div className="flex items-start justify-between gap-2 px-0.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[var(--app-text)] truncate">
                      {theme.name}
                    </span>
                    {isDefault && (
                      <span className="text-[10px] font-medium text-[var(--app-text-subtle)] shrink-0">
                        Default
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--app-text-muted)] truncate mt-0.5">
                    {theme.subtitle}
                  </p>
                </div>

                {isActive ? (
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-white"
                    style={{ backgroundColor: theme.swatch.primary }}
                    title="Active theme"
                  >
                    <Check className="w-3 h-3" />
                  </span>
                ) : (
                  <span
                    className="w-4 h-4 rounded-full border shrink-0 mt-0.5"
                    style={{
                      backgroundColor: theme.swatch.primary,
                      borderColor: theme.tokens['--app-border-strong'],
                    }}
                  />
                )}
              </div>

              {/* Swatch Dots + Category Label */}
              <div className="flex items-center justify-between px-0.5 pt-1 border-t border-[var(--app-border)] text-[10px]">
                <div className="flex items-center gap-1">
                  {[
                    theme.swatch.sidebar,
                    theme.swatch.canvas,
                    theme.swatch.primary,
                    theme.swatch.secondary,
                  ].map((hex, i) => (
                    <span
                      key={`${theme.id}-${i}`}
                      className="w-3.5 h-3.5 rounded-sm border border-black/10"
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                </div>
                <span className="font-semibold text-[var(--app-text-subtle)] uppercase tracking-wider">
                  {theme.category === 'split' ? 'Executive' : 'Light'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default ColorThemePicker;
