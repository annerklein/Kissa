'use client';

import { useEffect, useRef, type ReactNode } from 'react';

export function Sheet({ title, children, close }: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  return (
    <dialog className="sheet" ref={dialog} aria-label={title} onCancel={close}>
      <header className="bar">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={close}>×</button>
      </header>
      {children}
    </dialog>
  );
}
