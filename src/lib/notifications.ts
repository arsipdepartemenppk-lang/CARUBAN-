import { sendAdminNotification, NotificationTargetRole } from '../utils/adminNotificationService';

export type NotificationTarget = 'all' | 'admin' | 'PC' | 'PK' | 'user';

export const sendNotification = async (
  title: string,
  message: string,
  targetRole: NotificationTarget = 'all',
  targetUserId?: string
) => {
  await sendAdminNotification({
    title,
    message,
    category: 'KOORDINASI_ORGANISASI',
    statusTag: 'INFORMASI',
    targetRole: targetRole as NotificationTargetRole,
    targetUserId: targetUserId || undefined,
    createdBy: 'system',
  });
};
