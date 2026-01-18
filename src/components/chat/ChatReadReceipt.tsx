import React from 'react';
import { Check, CheckCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ChatReadReceiptProps {
  isRead: boolean;
  isSent?: boolean;
  className?: string;
}

export const ChatReadReceipt: React.FC<ChatReadReceiptProps> = ({
  isRead,
  isSent = true,
  className,
}) => {
  if (!isSent) {
    return null;
  }

  return (
    <span className={cn('inline-flex items-center gap-1 ml-1', className)}>
      {isRead ? (
        <>
          <CheckCheck className="w-3.5 h-3.5 text-blue-500" />
          <span className="text-[10px] text-blue-500 font-medium">Seen</span>
        </>
      ) : (
        <Check className="w-3.5 h-3.5 opacity-70" />
      )}
    </span>
  );
};
