const paths = {
  edit: 'M14 5l5 5M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z',
  delete: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  website: 'M14 4h6v6m0-6L10 14M10 5H4v15h15v-6',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  check: 'M4 12l5 5L20 6',
  down: 'M5 9l7 7 7-7',
  notes: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  taste: 'M3 7h15v6a7 7 0 0 1-7 7h-1a7 7 0 0 1-7-7zM18 8h1a3 3 0 0 1 0 6h-1M7 3v1m4-1v1m4-1v1',
  settings: 'M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z',
};

export function ActionIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className="inline-block align-middle">
      <path d={paths[name]} />
    </svg>
  );
}
