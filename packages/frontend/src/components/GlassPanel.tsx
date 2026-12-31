import { forwardRef, type HTMLAttributes, type ReactNode } from "react";

interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  className?: string;
  children: ReactNode;
}

export const GlassPanel = forwardRef<HTMLDivElement, GlassPanelProps>(
  function GlassPanel({ className = "", ...props }, ref) {
    return (
      <div
        ref={ref}
        className={`glass-panel ${className}`.trim()}
        {...props}
      />
    );
  }
);
