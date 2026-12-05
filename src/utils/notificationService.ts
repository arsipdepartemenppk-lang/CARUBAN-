import { sendAdminNotification } from './adminNotificationService';

export type NotificationType = 'info' | 'warning' | 'success' | 'error';

export interface NotificationData {
  userId?: string;
  message: string;
  type: NotificationType;
  link?: string;
  title: string;
  createdBy?: string;
}

export const sendNotification = async (data: NotificationData) => {
  await sendAdminNotification({
    title: data.title,
    message: data.message,
    category: 'KOORDINASI_ORGANISASI',
    statusTag: 'INFORMASI',
    targetRole: data.userId && data.userId !== 'all' ? 'user' : 'all',
    targetUserId: data.userId && data.userId !== 'all' ? data.userId : undefined,
    link: data.link || '',
    type: data.type || 'info',
    createdBy: data.createdBy || 'system',
  });
};
