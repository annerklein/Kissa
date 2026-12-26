'use client';



interface Method {
  id: string;
  name: string;
  displayName: string;
}

interface MethodPickerProps {
  methods: Method[];
  selectedId?: string;
  onSelect: (id: string) => void;
}

const V60Icon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
    <path d="M19 3H5L8.5 17H15.5L19 3Z" />
    <path d="M3 3H21" />
    <path d="M19 5C21 5 22 6.5 22 8C22 9.5 21 11 19 11" />
    <path d="M12 17V21" />
    <path d="M8 21H16" />
  </svg>
);

const MokaPotIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
    <path d="M7 2H17L18 6L16 13L18 20L17 22H7L6 20L8 13L6 6L7 2Z" />
    <path d="M12 2V3.5" />
    <path d="M18 8C20 8 21 9 21 11C21 13 20 14 18 14" />
    <path d="M6 11L3 12L6 13" />
  </svg>
);

const FrenchPressIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
    <rect x="7" y="4" width="10" height="16" rx="1" />
    <path d="M7 6h10" />
    <path d="M12 2v2" />
    <path d="M17 8h2a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
    <path d="M9 20h6" />
  </svg>
);

const EspressoIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-full h-full">
    <path d="M6 8h12v7a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z" />
    <path d="M18 10h2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2h-2" />
    <path d="M9 4h6" />
    <path d="M12 2v2" />
  </svg>
);

// Additional icons for the "Other" combined logo (shown as decorative)
const icons: Record<string, React.ReactNode> = {
  v60: <V60Icon />, moka: <MokaPotIcon />, espresso: <EspressoIcon />, french_press: <FrenchPressIcon />,
};

export function MethodPicker({ methods, selectedId, onSelect }: MethodPickerProps) {
  return (
    <div className="switcher methods" role="group" aria-label="Brewing method">
      {methods.map((method) => (
        <button key={method.id} aria-pressed={method.id === selectedId}
          onClick={() => onSelect(method.id)}>
          <span aria-hidden="true">{icons[method.name]}</span>
          {method.displayName}
        </button>
      ))}
    </div>
  );
}
