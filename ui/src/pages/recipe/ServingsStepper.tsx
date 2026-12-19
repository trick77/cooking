// The servings stepper shared by the recipe detail and the cook mode's
// ingredients sheet (mock `.stepper`).

import type { ReactElement } from "react";

import { Icon } from "../../components/Icon";

export interface ServingsStepperProps {
  value: number;
  onChange: (next: number) => void;
}

export function ServingsStepper({
  value,
  onChange,
}: ServingsStepperProps): ReactElement {
  return (
    <div className="stepper">
      <button
        type="button"
        aria-label="Weniger Portionen"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Icon name="minus" size={20} />
      </button>
      <span>
        <b>{value}</b> {value === 1 ? "Portion" : "Portionen"}
      </span>
      <button
        type="button"
        aria-label="Mehr Portionen"
        onClick={() => onChange(value + 1)}
      >
        <Icon name="plus" size={20} />
      </button>
    </div>
  );
}
