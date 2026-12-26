export function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg aria-hidden="true" className="inline-block align-middle" width="1em" height="1em"
      viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round">
      <path d={back ? 'M17 10H3m6-6-6 6 6 6' : 'M3 10h14m-6-6 6 6-6 6'} />
    </svg>
  );
}
