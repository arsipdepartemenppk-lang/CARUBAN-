import React, { useState } from 'react';
import { Bell } from 'lucide-react';
import { useNotifications } from './NotificationProvider';

export const NotificationBell: React.FC = () => {
  const { notifications, unreadCount, markAsRead } = useNotifications();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 text-zinc-400 hover:text-white cursor-pointer"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-72 bg-zinc-900 border border-zinc-800 rounded-2xl shadow-xl z-[1000] p-4">
          <h4 className="text-xs font-black text-zinc-500 uppercase tracking-widest mb-3">
            Notifikasi ({unreadCount} Baru)
          </h4>
          {notifications.length === 0 ? (
            <p className="text-xs text-zinc-600">Tidak ada notifikasi baru.</p>
          ) : (
            <div className="space-y-3 max-h-72 overflow-y-auto">
              {notifications.slice(0, 10).map((n) => (
                <div
                  key={n.id}
                  onClick={() => markAsRead(n)}
                  className="text-xs text-zinc-300 p-2 rounded-xl bg-zinc-800/40 hover:bg-zinc-800 cursor-pointer"
                >
                  <p className="font-bold text-zinc-100">{n.title}</p>
                  <p className="text-zinc-400 mt-0.5 line-clamp-2">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
