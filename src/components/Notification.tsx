/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertTriangle, Info, X, UserPlus } from 'lucide-react';

export type NotificationType = 'success' | 'error' | 'info' | 'realtime';

export interface NotificationMsg {
  id: string;
  type: NotificationType;
  text: string;
  title?: string;
}

interface NotificationProps {
  notifications: NotificationMsg[];
  onClose: (id: string) => void;
}

const VARIANT_CONFIG: Record<
  NotificationType,
  {
    titleDefault: string;
    containerClass: string;
    accentClass: string;
    iconWrapClass: string;
    titleClass: string;
    progressClass: string;
    durationSec: number;
  }
> = {
  success: {
    titleDefault: 'Berhasil',
    containerClass: 'bg-white/95 backdrop-blur-md border-emerald-200/90 shadow-lg shadow-emerald-950/10',
    accentClass: 'bg-gradient-to-b from-emerald-400 to-teal-600',
    iconWrapClass: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200/80',
    titleClass: 'text-emerald-800',
    progressClass: 'bg-gradient-to-r from-emerald-400 to-teal-500',
    durationSec: 4.5
  },
  error: {
    titleDefault: 'Perhatian',
    containerClass: 'bg-white/95 backdrop-blur-md border-red-200/90 shadow-lg shadow-red-950/10',
    accentClass: 'bg-gradient-to-b from-rose-500 to-red-600',
    iconWrapClass: 'bg-red-50 text-red-600 ring-1 ring-red-200/80',
    titleClass: 'text-red-800',
    progressClass: 'bg-gradient-to-r from-rose-500 to-red-600',
    durationSec: 5.5
  },
  info: {
    titleDefault: 'Informasi',
    containerClass: 'bg-white/95 backdrop-blur-md border-blue-200/90 shadow-lg shadow-slate-900/10',
    accentClass: 'bg-gradient-to-b from-blue-500 to-indigo-600',
    iconWrapClass: 'bg-blue-50 text-blue-600 ring-1 ring-blue-200/80',
    titleClass: 'text-blue-900',
    progressClass: 'bg-gradient-to-r from-blue-500 to-indigo-500',
    durationSec: 4.5
  },
  realtime: {
    titleDefault: 'Data Siswa Baru',
    containerClass: 'bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 border-indigo-500/40 shadow-2xl shadow-indigo-950/30 text-white',
    accentClass: 'bg-gradient-to-b from-cyan-400 via-blue-500 to-indigo-500',
    iconWrapClass: 'bg-gradient-to-br from-cyan-500 to-indigo-600 text-white ring-1 ring-white/20 shadow-sm',
    titleClass: 'text-cyan-300',
    progressClass: 'bg-gradient-to-r from-cyan-400 via-blue-400 to-indigo-400',
    durationSec: 6.5
  }
};

export const NotificationContainer: React.FC<NotificationProps> = ({ notifications, onClose }) => {
  return (
    <div
      className="fixed top-4 right-4 z-[99999] flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] sm:w-full pointer-events-none"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {notifications.map((n) => {
          const cfg = VARIANT_CONFIG[n.type] || VARIANT_CONFIG.info;
          const isRealtime = n.type === 'realtime';

          const renderIcon = () => {
            if (n.type === 'success') return <CheckCircle2 className="w-5 h-5" />;
            if (n.type === 'error') return <AlertTriangle className="w-5 h-5" />;
            if (n.type === 'realtime') return <UserPlus className="w-5 h-5" />;
            return <Info className="w-5 h-5" />;
          };

          return (
            <motion.div
              key={n.id}
              layout
              initial={{ opacity: 0, y: -16, x: 24, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 48, scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className={`pointer-events-auto relative overflow-hidden rounded-2xl border ${cfg.containerClass}`}
            >
              <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${cfg.accentClass}`} />

              <div className="pl-4 pr-3 py-3.5 flex items-start gap-3">
                <div className={`shrink-0 w-9 h-9 rounded-xl flex items-center justify-center ${cfg.iconWrapClass}`}>
                  {renderIcon()}
                </div>

                <div className="flex-1 min-w-0 pt-0.5">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[11px] font-extrabold uppercase tracking-wider ${cfg.titleClass}`}>
                      {n.title || cfg.titleDefault}
                    </span>
                    {isRealtime && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-emerald-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        LIVE
                      </span>
                    )}
                  </div>
                  <p className={`text-xs font-medium leading-relaxed break-words ${isRealtime ? 'text-slate-100' : 'text-slate-700'}`}>
                    {n.text}
                  </p>
                </div>

                <button
                  id={`close-notif-${n.id}`}
                  type="button"
                  onClick={() => onClose(n.id)}
                  className={`shrink-0 p-1 rounded-lg transition cursor-pointer ${
                    isRealtime
                      ? 'text-slate-400 hover:text-white hover:bg-white/10'
                      : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                  }`}
                  aria-label="Tutup notifikasi"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <motion.div
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: cfg.durationSec, ease: 'linear' }}
                className={`h-0.5 w-full origin-left ${cfg.progressClass}`}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
