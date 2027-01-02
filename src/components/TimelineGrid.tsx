import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Search, Calendar, SlidersHorizontal, Grid, X, Film, Image as ImageIcon, User, CheckSquare, Square, Loader2, Folder, Download, Check, Share2, FolderOpen } from 'lucide-react';
import { MediaItem, UserProfile, Album } from '../types';
import { ApiClient } from '../services/api';
import { MediaCard } from './MediaCard';
import { StorageStatsBar } from './StorageStatsBar';

interface TimelineGridProps {
  media: MediaItem[];
  loading: boolean;
  onSelectMedia: (item: MediaItem) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  mediaTypeFilter: 'all' | 'image' | 'video';
  onMediaTypeChange: (type: 'all' | 'image' | 'video') => void;
  uploaderFilter: string;
  onUploaderChange: (uploader: string) => void;
  folderFilter?: string;
  onFolderChange?: (folder: string) => void;
  albums?: Album[];
  profiles: UserProfile[];
  startDate: string;
  endDate: string;
  onDateChange: (start: string, end: string) => void;
  // Selection mode for batch actions / phone restore / bulk share
  selectedMediaIds?: Set<string>;
  onToggleSelectMedia?: (id: string) => void;
  onSelectAllMedia?: () => void;
  onClearSelection?: () => void;
  onRestoreSelected?: () => void;
  onToggleSelectionMode?: () => void;
  onShareSelected?: () => void;
  onSelectDateMedia?: (dateKey: string, loadedItems: MediaItem[]) => void;
  onShareDateFolder?: (dateKey: string, loadedItems: MediaItem[]) => void;
  dateActionLoading?: string | null;
  selectionMode?: boolean;
  // Infinite scroll
  hasMore?: boolean;
  onLoadMore?: () => void;
  loadingMore?: boolean;
}

export const TimelineGrid: React.FC<TimelineGridProps> = ({
  media,
  loading,
  onSelectMedia,
  searchQuery,
  onSearchChange,
  mediaTypeFilter,
  onMediaTypeChange,
  uploaderFilter,
  onUploaderChange,
  folderFilter = 'all',
  onFolderChange,
  albums = [],
  profiles,
  startDate,
  endDate,
  onDateChange,
  selectedMediaIds = new Set(),
  onToggleSelectMedia,
  onSelectAllMedia,
  onClearSelection,
  onRestoreSelected,
  onToggleSelectionMode,
  onShareSelected,
  onSelectDateMedia,
  onShareDateFolder,
  dateActionLoading = null,
  selectionMode = false,
  hasMore = false,
  onLoadMore,
  loadingMore = false
}) => {
  const [columns, setColumns] = useState<3 | 4 | 5>(3);
  const [showFilters, setShowFilters] = useState(false);
  const [groupMode, setGroupMode] = useState<'day' | 'month' | 'date_folders'>('day');
  const observerTargetRef = useRef<HTMLDivElement>(null);

  // IntersectionObserver for auto-infinite scroll
  useEffect(() => {
    if (!hasMore || loadingMore || !onLoadMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          onLoadMore();
        }
      },
      { rootMargin: '400px' }
    );

    const currentTarget = observerTargetRef.current;
    if (currentTarget) {
      observer.observe(currentTarget);
    }

    return () => {
      if (currentTarget) {
        observer.unobserve(currentTarget);
      }
    };
  }, [hasMore, loadingMore, onLoadMore]);

  const getLocalDateKey = (ts: number): string => {
    const d = new Date(ts);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  // Group media by Day (YYYY-MM-DD) or Month & Year
  const groupedSections = useMemo(() => {
    const sections: { key: string; title: string; dateKey: string | null; items: MediaItem[] }[] = [];
    const sectionMap = new Map<string, { title: string; dateKey: string | null; items: MediaItem[] }>();
    const todayKey = getLocalDateKey(Date.now());

    for (const item of media) {
      const ts = item.taken_at || item.uploaded_at;
      const date = new Date(ts);
      if (groupMode === 'month') {
        const title = date.toLocaleString('default', { month: 'long', year: 'numeric' });
        if (!sectionMap.has(title)) {
          sectionMap.set(title, { title, dateKey: null, items: [] });
        }
        sectionMap.get(title)!.items.push(item);
      } else {
        const dateKey = getLocalDateKey(ts);
        if (!sectionMap.has(dateKey)) {
          const niceDate = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
          const title = dateKey === todayKey ? `${dateKey} • Today` : `${dateKey} • ${niceDate}`;
          sectionMap.set(dateKey, { title, dateKey, items: [] });
        }
        sectionMap.get(dateKey)!.items.push(item);
      }
    }

    sectionMap.forEach((val, key) => {
      sections.push({ key, title: val.title, dateKey: val.dateKey, items: val.items });
    });

    return sections;
  }, [media, groupMode]);

  const gridColClass = {
    3: 'grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5',
    4: 'grid-cols-3 sm:grid-cols-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6',
    5: 'grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8'
  }[columns];

  // Distinct uploaders list (from profiles and actual media)
  const availableUploaders = useMemo(() => {
    const names = new Set<string>();
    profiles.forEach(p => names.add(p.name));
    media.forEach(m => {
      if (m.uploaded_by) names.add(m.uploaded_by);
    });
    return Array.from(names);
  }, [profiles, media]);

  return (
    <div className="pb-24">
      {/* Search and Filters Bar */}
      <div className="sticky top-14 md:top-16 z-20 bg-vault-950/90 backdrop-blur-md border-b border-vault-850 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 max-w-5xl mx-auto">
          {/* Instant Search Input */}
          <div className="relative flex-1 min-w-[180px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search filename..."
              className="w-full bg-vault-900 border border-vault-800 rounded-xl pl-9 pr-8 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Uploaded By Filter Dropdown */}
          <div className="relative flex items-center">
            <select
              value={uploaderFilter}
              onChange={(e) => onUploaderChange(e.target.value)}
              className="h-9 rounded-xl bg-vault-900 border border-vault-800 px-3 text-xs font-medium text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="all">All Uploaders</option>
              {availableUploaders.map(name => (
                <option key={name} value={name}>By {name}</option>
              ))}
            </select>
          </div>

          {/* Folder / Album Filter Dropdown */}
          {onFolderChange && (
            <div className="relative flex items-center">
              <select
                value={folderFilter}
                onChange={(e) => onFolderChange(e.target.value)}
                className="h-9 rounded-xl bg-vault-900 border border-vault-800 px-3 text-xs font-medium text-slate-200 focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="all">All Folders</option>
                {albums.map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Media Type Filter Chips */}
          <div className="hidden sm:flex items-center gap-1 rounded-xl bg-vault-900 border border-vault-800 p-1">
            <button
              onClick={() => onMediaTypeChange('all')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                mediaTypeFilter === 'all' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All
            </button>
            <button
              onClick={() => onMediaTypeChange('image')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                mediaTypeFilter === 'image' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ImageIcon className="h-3 w-3" />
              <span>Photos</span>
            </button>
            <button
              onClick={() => onMediaTypeChange('video')}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                mediaTypeFilter === 'video' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Film className="h-3 w-3" />
              <span>Videos</span>
            </button>
          </div>

          {/* Select Mode Toggle */}
          {onToggleSelectionMode && (
            <button
              type="button"
              onClick={onToggleSelectionMode}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                selectionMode
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-vault-900 border-vault-800 text-slate-300 hover:text-white'
              }`}
              title="Select multiple files to share or restore"
            >
              <CheckSquare className="h-4 w-4" />
              <span>{selectionMode ? 'Selecting' : 'Select'}</span>
            </button>
          )}

          {/* Group Mode Toggle (By Day / Date Folders / Month) */}
          <button
            type="button"
            onClick={() => setGroupMode(prev => prev === 'day' ? 'date_folders' : prev === 'date_folders' ? 'month' : 'day')}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
              groupMode === 'date_folders'
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-vault-900 border-vault-800 text-slate-300 hover:text-white'
            }`}
            title="Switch between By Day, Date Folders, and Monthly grouping"
          >
            <FolderOpen className="h-4 w-4" />
            <span className="hidden sm:inline">
              {groupMode === 'day' ? 'By Day' : groupMode === 'date_folders' ? 'Date Folders' : 'By Month'}
            </span>
          </button>

          {/* Toggle advanced date filter */}
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
              showFilters || startDate || endDate
                ? 'bg-blue-600/15 border-blue-500/40 text-blue-400'
                : 'bg-vault-900 border-vault-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span className="hidden sm:inline">Filters</span>
          </button>

          {/* Grid size toggle */}
          <button
            onClick={() => setColumns(prev => prev === 3 ? 4 : prev === 4 ? 5 : 3)}
            className="flex items-center justify-center rounded-xl bg-vault-900 border border-vault-800 p-2 text-slate-400 hover:text-slate-200"
            title="Toggle Grid Size"
          >
            <Grid className="h-4 w-4" />
          </button>
        </div>

        {/* Date Range Drawer */}
        {showFilters && (
          <div className="mt-3 pt-3 border-t border-vault-850 flex flex-wrap items-center gap-3 max-w-5xl mx-auto text-xs">
            <span className="text-slate-400 flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" /> Date Range:
            </span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => onDateChange(e.target.value, endDate)}
              className="bg-vault-900 border border-vault-800 rounded-lg px-2.5 py-1 text-slate-200 focus:outline-none focus:border-blue-500"
            />
            <span className="text-slate-500">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => onDateChange(startDate, e.target.value)}
              className="bg-vault-900 border border-vault-800 rounded-lg px-2.5 py-1 text-slate-200 focus:outline-none focus:border-blue-500"
            />
            {(startDate || endDate) && (
              <button
                onClick={() => onDateChange('', '')}
                className="text-xs text-blue-400 hover:underline"
              >
                Clear Dates
              </button>
            )}
          </div>
        )}
      </div>

      {/* Grid Content */}
      <div className="max-w-7xl mx-auto px-4 mt-4 space-y-5">
        {/* Compact Storage Statistics Bar */}
        <StorageStatsBar />

        {loading && media.length === 0 ? (
          <div className="py-20 text-center text-slate-400">
            <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-blue-500 border-t-transparent" />
            <p>Loading your media timeline...</p>
          </div>
        ) : media.length === 0 ? (
          <div className="py-20 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-vault-900 text-slate-500">
              <ImageIcon className="h-7 w-7" />
            </div>
            <h3 className="text-lg font-semibold text-white">No Media Found</h3>
            <p className="mt-1 text-sm text-slate-400">
              {searchQuery || startDate || endDate || uploaderFilter !== 'all'
                ? 'Try adjusting your search filters, uploader, or dates.'
                : 'Upload photos and videos or enable Android Auto-Sync to get started.'}
            </p>
          </div>
        ) : groupMode === 'date_folders' ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {groupedSections.map((section) => {
                const dateKey = section.dateKey || section.key;
                const isBusy = dateActionLoading === dateKey;
                const coverItem = section.items.find(i => i.has_thumbnail);
                return (
                  <div
                    key={section.key}
                    className="rounded-2xl bg-vault-900 border border-vault-800 p-4 flex flex-col justify-between gap-3 hover:border-vault-700 transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      {coverItem ? (
                        <img
                          src={ApiClient.getAuthenticatedUrl(`/api/media/${coverItem.id}/thumb`)}
                          alt={section.title}
                          className="h-14 w-14 rounded-xl object-cover bg-vault-950 shrink-0"
                        />
                      ) : (
                        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 shrink-0">
                          <Folder className="h-7 w-7" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-white truncate">{section.title}</h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {section.items.length}{hasMore ? '+' : ''} items loaded
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-vault-850">
                      <button
                        type="button"
                        onClick={() => {
                          onDateChange(dateKey, dateKey);
                          setGroupMode('day');
                        }}
                        className="flex-1 rounded-xl bg-vault-850 hover:bg-vault-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors"
                      >
                        Open Day
                      </button>
                      {onSelectDateMedia && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onSelectDateMedia(dateKey, section.items)}
                          className="rounded-xl bg-vault-850 hover:bg-vault-800 px-3 py-1.5 text-xs font-medium text-blue-400 transition-colors disabled:opacity-50"
                        >
                          {isBusy ? '...' : 'Select All'}
                        </button>
                      )}
                      {onShareDateFolder && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onShareDateFolder(dateKey, section.items)}
                          className="flex items-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          <span>Share Folder</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div ref={observerTargetRef} className="py-6 flex justify-center items-center">
              {loadingMore && (
                <div className="flex items-center gap-2 text-xs text-slate-400 py-3">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                  <span>Loading more date folders...</span>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            {groupedSections.map((section) => {
              const dateKey = section.dateKey;
              const isBusy = !!(dateKey && dateActionLoading === dateKey);
              return (
                <section key={section.key} className="space-y-3">
                  <div className="sticky top-28 md:top-32 z-10 py-1.5 bg-vault-950/85 backdrop-blur-sm flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-semibold text-slate-200 tracking-tight">
                      {section.title}
                      <span className="ml-2 text-xs font-normal text-slate-500">
                        ({section.items.length})
                      </span>
                    </h2>

                    {dateKey && (
                      <div className="flex items-center gap-1.5">
                        {onSelectDateMedia && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onSelectDateMedia(dateKey, section.items)}
                            className="flex items-center gap-1 rounded-lg bg-vault-900 hover:bg-vault-800 border border-vault-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white transition-colors disabled:opacity-50"
                          >
                            <CheckSquare className="h-3 w-3 text-blue-400" />
                            <span>{isBusy ? 'Loading...' : 'Select All for this date'}</span>
                          </button>
                        )}
                        {onShareDateFolder && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onShareDateFolder(dateKey, section.items)}
                            className="flex items-center gap-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/30 px-2.5 py-1 text-[11px] font-semibold text-blue-300 transition-colors disabled:opacity-50"
                          >
                            <Share2 className="h-3 w-3" />
                            <span>Share Folder</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className={`grid ${gridColClass} gap-2 sm:gap-3`}>
                    {section.items.map((item) => (
                      <MediaCard
                        key={item.id}
                        media={item}
                        onClick={() => onSelectMedia(item)}
                        selected={selectedMediaIds.has(item.id)}
                        onSelect={() => onToggleSelectMedia?.(item.id)}
                        selectionMode={selectionMode}
                      />
                    ))}
                  </div>
                </section>
              );
            })}

            {/* Infinite Scroll Trigger & Loader */}
            <div ref={observerTargetRef} className="py-6 flex justify-center items-center">
              {loadingMore && (
                <div className="flex items-center gap-2 text-xs text-slate-400 py-3">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                  <span>Loading more photos & videos...</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Floating Action Toolbar for Multi-Select Mode */}
      {selectionMode && (
        <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-lg animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="rounded-2xl bg-vault-900/95 border border-vault-750 p-3 shadow-2xl backdrop-blur-xl flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 pl-1">
              <span className="font-bold text-white text-sm font-mono">
                {selectedMediaIds.size}
              </span>
              <span className="text-slate-400">selected</span>
            </div>

            <div className="flex items-center gap-2">
              {onSelectAllMedia && (
                <button
                  type="button"
                  onClick={onSelectAllMedia}
                  className="rounded-xl bg-vault-800 hover:bg-vault-750 px-3 py-1.5 font-medium text-slate-300 transition-colors"
                >
                  Select All
                </button>
              )}

              {onShareSelected && (
                <button
                  type="button"
                  onClick={onShareSelected}
                  disabled={selectedMediaIds.size === 0}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3.5 py-1.5 font-semibold text-white shadow-lg shadow-emerald-600/30 transition-all"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share Selected</span>
                </button>
              )}

              {onRestoreSelected && (
                <button
                  type="button"
                  onClick={onRestoreSelected}
                  disabled={selectedMediaIds.size === 0}
                  className="flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3.5 py-1.5 font-semibold text-white shadow-lg shadow-blue-600/30 transition-all"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Restore</span>
                </button>
              )}

              {onClearSelection && (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="p-1.5 rounded-xl bg-vault-800 hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition-colors"
                  title="Cancel Selection Mode"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
