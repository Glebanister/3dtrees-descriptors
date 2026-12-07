import * as React from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: 'top' | 'right' | 'bottom' | 'left';
  disabled?: boolean;
  className?: string;
}

export const Tooltip: React.FC<TooltipProps> = ({ content, children, side = 'top', disabled = false, className }) => {
  const id = React.useId();
  const triggerRef = React.useRef<HTMLDivElement | null>(null);
  const tooltipRef = React.useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const [position, setPosition] = React.useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = React.useCallback(() => {
    if (!triggerRef.current || !tooltipRef.current) return;

    const gap = 8;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const tooltipRect = tooltipRef.current.getBoundingClientRect();

    let top = 0;
    let left = 0;

    if (side === 'top') {
      top = triggerRect.top - tooltipRect.height - gap;
      left = triggerRect.left + (triggerRect.width / 2) - (tooltipRect.width / 2);
    } else if (side === 'bottom') {
      top = triggerRect.bottom + gap;
      left = triggerRect.left + (triggerRect.width / 2) - (tooltipRect.width / 2);
    } else if (side === 'left') {
      top = triggerRect.top + (triggerRect.height / 2) - (tooltipRect.height / 2);
      left = triggerRect.left - tooltipRect.width - gap;
    } else {
      top = triggerRect.top + (triggerRect.height / 2) - (tooltipRect.height / 2);
      left = triggerRect.right + gap;
    }

    const maxLeft = window.innerWidth - tooltipRect.width - 8;
    const maxTop = window.innerHeight - tooltipRect.height - 8;

    setPosition({
      top: Math.min(Math.max(8, top), Math.max(8, maxTop)),
      left: Math.min(Math.max(8, left), Math.max(8, maxLeft)),
    });
  }, [side]);

  const childProps = children.props as React.HTMLAttributes<HTMLElement>;

  const handlePointerEnter = (event: React.PointerEvent<HTMLElement>) => {
    childProps.onPointerEnter?.(event);
    if (!disabled) setOpen(true);
  };

  const handlePointerLeave = (event: React.PointerEvent<HTMLElement>) => {
    childProps.onPointerLeave?.(event);
    setOpen(false);
  };

  const handleFocus = (event: React.FocusEvent<HTMLElement>) => {
    childProps.onFocus?.(event);
    if (!disabled) setOpen(true);
  };

  const handleBlur = (event: React.FocusEvent<HTMLElement>) => {
    childProps.onBlur?.(event);
    setOpen(false);
  };

  React.useLayoutEffect(() => {
    if (!open || disabled) return;

    updatePosition();
    const handleUpdate = () => updatePosition();

    window.addEventListener('resize', handleUpdate);
    window.addEventListener('scroll', handleUpdate, true);
    return () => {
      window.removeEventListener('resize', handleUpdate);
      window.removeEventListener('scroll', handleUpdate, true);
    };
  }, [disabled, open, updatePosition, content]);

  return (
    <>
      <div
        ref={triggerRef}
        className={cn('inline-flex', className)}
      >
        {React.cloneElement(children, {
          'aria-describedby': disabled ? undefined : id,
          onPointerEnter: handlePointerEnter,
          onPointerLeave: handlePointerLeave,
          onFocus: handleFocus,
          onBlur: handleBlur,
        })}
      </div>
      {!disabled && open && typeof document !== 'undefined' && createPortal(
        <div
          ref={tooltipRef}
          role="tooltip"
          id={id}
          className={cn(
            'ph-mask pointer-events-none fixed z-[100] w-max whitespace-pre-line rounded-md border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md',
            'max-w-[340px]',
          )}
          style={{
            top: position.top,
            left: position.left,
          }}
        >
          {content}
        </div>,
        document.body,
      )}
    </>
  );
};
