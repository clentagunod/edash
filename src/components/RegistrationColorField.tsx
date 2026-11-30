import { useState, type CSSProperties } from 'react';

interface RegistrationColorFieldProps {
  name: string;
  label: string;
  schoolName: string;
  defaultValue: string;
}

/** Brand color input with a live preview of how the school's directory card accent will look. */
export default function RegistrationColorField({ name, label, schoolName, defaultValue }: RegistrationColorFieldProps) {
  const [color, setColor] = useState(defaultValue);
  return <div className="enrollment-field enrollment-color-field">
    <label htmlFor={name}>{label}</label>
    <div className="enrollment-color-row">
      <input id={name} name={name} type="color" defaultValue={defaultValue} aria-describedby={`${name}-preview`}
        onInput={event => setColor(event.currentTarget.value)} />
      <span className="enrollment-color-preview" id={`${name}-preview`} style={{ '--preview-color': color } as CSSProperties}>
        <span className="enrollment-color-stripe" aria-hidden="true" />
        <strong>{schoolName}</strong>
        <small>Card accent · {color.toUpperCase()}</small>
      </span>
    </div>
  </div>;
}
