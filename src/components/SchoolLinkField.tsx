import { useRef, useState } from 'react';
import '../styles/components/parent-portal-link.css';

interface SchoolLinkFieldProps {
  /** The input's id, so the label and tests can target it. */
  id: string;
  label: string;
  description: string;
  url: string;
  copiedMessage: string;
  openLabel: string;
  note?: string;
}

/** A read-only school-specific URL with Copy and Open actions; selects the text when the clipboard is blocked. */
export default function SchoolLinkField({ id, label, description, url, copiedMessage, openLabel, note }: SchoolLinkFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [copying, setCopying] = useState(false);

  async function copyLink() {
    setCopying(true);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(url);
      setStatus(copiedMessage);
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus('Link selected. Copy it using your browser’s copy command.');
    } finally { setCopying(false); }
  }

  return <div className="school-link-field">
    <label htmlFor={id}>{label}</label>
    <p>{description}</p>
    <div className="school-link-field-actions">
      <input ref={input} id={id} value={url} readOnly onFocus={(event) => event.currentTarget.select()} />
      <button type="button" className="btn btn-secondary" disabled={copying} onClick={() => void copyLink()}>{copying ? 'Copying…' : 'Copy link'}</button>
      <a className="btn btn-secondary" href={url} target="_blank" rel="noopener noreferrer">{openLabel}</a>
    </div>
    {note && <p>{note}</p>}
    <p role="status" aria-live="polite">{status}</p>
  </div>;
}
