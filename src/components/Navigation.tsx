import React from 'react';
import { Images, FolderHeart, HardDrive, UploadCloud, Settings, ArrowUpCircle, User } from 'lucide-react';
import { useTransfer } from '../hooks/useTransfer';
import { UserProfile } from '../types';

export type TabType = 'photos' | 'albums' | 'files' | 'transfers' | 'settings';

interface NavigationProps {
  currentTab: TabType;
  onSelectTab: (tab: TabType) => void;
  onOpenUpload: () => void;
  activeProfile: UserProfile;
  onOpenProfilePicker: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  currentTab,
  onSelectTab,
  onOpenUpload,
  activeProfile,
  onOpenProfilePicker
}) => {
  const { totalActiveCount, setIsDrawerOpen } = useTransfer();

  return (
    <>
      {/* Mobile Top App Bar with Safe Area Inset Support */}
      <header className="sticky top-0 z-30 flex flex-col border-b border-vault-800/80 bg-vault-950/90 backdrop-blur-md md:hidden pt-[env(safe-area-inset-top,24px)]">
        <div className="flex h-14 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
              <Images className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight text-white">CloudVault</span>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile Profile Badge */}
            <button
              onClick={onOpenProfilePicker}
              className="flex items-center gap-1.5 rounded-full bg-vault-900 border border-vault-750 py-1 pl-1.5 pr-2.5 text-xs text-slate-200 active:scale-95 transition-all shadow-sm"
              title="Switch Family Profile"
            >
              <div className={`flex h-5 w-5 items-center justify-center rounded-full bg-gradient-to-tr ${activeProfile.avatarColor} text-white`}>
                <User className="h-3 w-3" />
              </div>
              <span className="font-medium truncate max-w-[65px]">{activeProfile.name}</span>
            </button>

            {totalActiveCount > 0 && (
              <button
                onClick={() => onSelectTab('transfers')}
                className="flex items-center gap-1.5 rounded-full bg-blue-600/20 border border-blue-500/30 px-2 py-1 text-xs font-medium text-blue-400 animate-pulse"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                <span>{totalActiveCount}</span>
              </button>
            )}

            <button
              onClick={onOpenUpload}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white shadow-lg shadow-blue-600/20 active:scale-95 transition-transform"
            >
              <UploadCloud className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Desktop Navigation Header */}
      <header className="hidden md:flex sticky top-0 z-30 h-16 items-center justify-between border-b border-vault-800/80 bg-vault-950/80 px-8 backdrop-blur-md">
        <div className="flex items-center gap-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/20 text-blue-500">
              <Images className="h-6 w-6" />
            </div>
            <div>
              <span className="text-xl font-bold tracking-tight text-white">CloudVault</span>
              <span className="ml-2 text-xs font-medium text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full border border-blue-500/20">
                Family Cloud
              </span>
            </div>
          </div>

          <nav className="flex items-center gap-1">
            <button
              onClick={() => onSelectTab('photos')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                currentTab === 'photos'
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
              }`}
            >
              <Images className="h-4 w-4" />
              <span>All Photos</span>
            </button>
            <button
              onClick={() => onSelectTab('albums')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                currentTab === 'albums'
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
              }`}
            >
              <FolderHeart className="h-4 w-4" />
              <span>Albums</span>
            </button>
            <button
              onClick={() => onSelectTab('files')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                currentTab === 'files'
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
              }`}
            >
              <HardDrive className="h-4 w-4" />
              <span>Files</span>
            </button>
            <button
              onClick={() => onSelectTab('transfers')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors relative ${
                currentTab === 'transfers'
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
              }`}
            >
              <ArrowUpCircle className="h-4 w-4" />
              <span>Transfers</span>
              {totalActiveCount > 0 && (
                <span className="flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white shadow-sm">
                  {totalActiveCount}
                </span>
              )}
            </button>
            <button
              onClick={() => onSelectTab('settings')}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium transition-colors ${
                currentTab === 'settings'
                  ? 'bg-blue-600/15 text-blue-400 border border-blue-500/20'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-vault-900'
              }`}
            >
              <Settings className="h-4 w-4" />
              <span>Settings & Sync</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {/* Profile Switcher Badge */}
          <button
            onClick={onOpenProfilePicker}
            className="flex items-center gap-2 rounded-xl bg-vault-900 border border-vault-800 hover:border-vault-700 py-1.5 pl-2 pr-3 text-xs text-slate-200 transition-all hover:bg-vault-850 shadow-sm"
            title="Switch Family Profile"
          >
            <div className={`flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-tr ${activeProfile.avatarColor} text-white shadow`}>
              <User className="h-3.5 w-3.5" />
            </div>
            <div className="text-left">
              <span className="block text-[10px] text-slate-400 leading-none">Uploading as</span>
              <span className="block text-xs font-semibold text-slate-100 leading-tight">{activeProfile.name}</span>
            </div>
          </button>

          {totalActiveCount > 0 && (
            <button
              onClick={() => setIsDrawerOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-blue-600/15 border border-blue-500/30 px-3 py-2 text-xs font-semibold text-blue-400 hover:bg-blue-600/25 transition-colors"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-blue-500"></span>
              </span>
              <span>{totalActiveCount} Transferring</span>
            </button>
          )}

          <button
            onClick={onOpenUpload}
            className="flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 active:bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition-all"
          >
            <UploadCloud className="h-4 w-4" />
            <span>Upload Media</span>
          </button>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 flex h-16 items-center justify-around border-t border-vault-800/80 bg-vault-950/90 px-2 backdrop-blur-md md:hidden safe-area-pb">
        <button
          onClick={() => onSelectTab('photos')}
          className={`flex flex-col items-center gap-1 py-1 px-4 text-xs font-medium transition-colors ${
            currentTab === 'photos' ? 'text-blue-500' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Images className="h-5 w-5" />
          <span>Photos</span>
        </button>

        <button
          onClick={() => onSelectTab('albums')}
          className={`flex flex-col items-center gap-1 py-1 px-2 text-xs font-medium transition-colors ${
            currentTab === 'albums' ? 'text-blue-500' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <FolderHeart className="h-5 w-5" />
          <span>Albums</span>
        </button>

        <button
          onClick={() => onSelectTab('files')}
          className={`flex flex-col items-center gap-1 py-1 px-2 text-xs font-medium transition-colors ${
            currentTab === 'files' ? 'text-blue-500' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <HardDrive className="h-5 w-5" />
          <span>Files</span>
        </button>

        <button
          onClick={() => onSelectTab('transfers')}
          className={`relative flex flex-col items-center gap-1 py-1 px-3 text-xs font-medium transition-colors ${
            currentTab === 'transfers' ? 'text-blue-500' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <div className="relative">
            <ArrowUpCircle className="h-5 w-5" />
            {totalActiveCount > 0 && (
              <span className="absolute -top-1 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white ring-2 ring-vault-950">
                {totalActiveCount}
              </span>
            )}
          </div>
          <span>Transfers</span>
        </button>

        <button
          onClick={onOpenUpload}
          className="flex flex-col items-center gap-1 py-1 px-4 text-xs font-medium text-slate-400 hover:text-slate-200"
        >
          <UploadCloud className="h-5 w-5" />
          <span>Upload</span>
        </button>

        <button
          onClick={() => onSelectTab('settings')}
          className={`flex flex-col items-center gap-1 py-1 px-4 text-xs font-medium transition-colors ${
            currentTab === 'settings' ? 'text-blue-500' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Settings className="h-5 w-5" />
          <span>Settings</span>
        </button>
      </nav>
    </>
  );
};
