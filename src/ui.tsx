import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, LoaderCircle, Search, X } from 'lucide-react';
import { describeError, read } from './api';

const amount = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat('ru-RU');
const percentage = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });

export const money = (cents: number) => amount.format(cents / 100);
export const count = (value: number) => whole.format(value);
export const percent = (value: number) => percentage.format(value);

export function useRemote<T>(path: string, version: number) {
  const [result, setResult] = useState<{ path: string; version: number; data?: T; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    read<T>(path, { signal: controller.signal }).then(
      data => setResult({ path, version, data }),
      error => {
        if (!controller.signal.aborted) setResult({ path, version, error: describeError(error) });
      },
    );
    return () => controller.abort();
  }, [path, version, attempt]);
  const retry = () => {
    setResult(undefined);
    setAttempt(value => value + 1);
  };
  return { ...(result?.path === path && result.version === version ? result : {}), retry };
}

export function SearchBox({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label className="search"><Search size={17} /><input type="search" aria-label="Поиск по товару"
    placeholder="Поиск по товару" value={value} onChange={event => onChange(event.target.value)} maxLength={80} /></label>;
}

export function PanelState({ error, retry, empty, children }: { error?: string; retry?: () => void; empty?: boolean; children?: ReactNode }) {
  if (error) return <div className="panel-state" role="alert"><AlertCircle size={23} /><span>{error}</span>
    {retry && <button className="button small" onClick={retry}>Повторить</button>}</div>;
  if (empty) return <div className="panel-state"><span>{children}</span></div>;
  return <div className="panel-state" role="status"><LoaderCircle className="spinner" size={23} /><span>Загружаем данные…</span></div>;
}

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div className="modal-body">
      <div className="modal-head"><h2 id="modal-title">{title}</h2><button className="icon-button" aria-label="Закрыть" onClick={close}><X size={20} /></button></div>
      {children}
    </div>
  </dialog>;
}
