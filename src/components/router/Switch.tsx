"use client";

import { useId, type ReactNode } from "react";

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: ReactNode;
  badge?: string;
}

export default function Switch({ checked, onChange, label, description, badge }: SwitchProps) {
  const id = useId();
  return (
    <div className="rt-switch-row">
      <div className="rt-switch-row__text">
        <span id={`${id}-label`} className="rt-switch-row__label">
          {label}
          {badge && <span className="rt-tag">{badge}</span>}
        </span>
        {description && (
          <span id={`${id}-desc`} className="rt-switch-row__desc">
            {description}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-desc` : undefined}
        className={`rt-switch${checked ? " is-on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span className="rt-switch__thumb" aria-hidden="true" />
      </button>
    </div>
  );
}
