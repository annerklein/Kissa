interface Step {
  name: string;
  notes?: string;
  waterAmount?: number;
  duration?: number;
}

interface RecipeProps {
  method: string;
  dose: number;
  water: number;
  temperature?: number;
  grind: number;
  steps: Step[];
  scale: number;
  steepTime?: number;
  extractionTime?: number;
}

export function RecipeCard({ method, dose, water, temperature, grind, steps, scale, steepTime, extractionTime }: RecipeProps) {
  const metrics = [
    ['Coffee', dose + ' g'],
    ...(water ? [[method === 'espresso' ? 'Yield' : 'Water', Math.round(water) + ' g']] : []),
    ...(temperature ? [['Temp', temperature + '°C']] : []),
    ['Grind', grind + ' clicks'],
  ];
  let poured = 0;
  return (
    <>
      <dl className="metrics">{metrics.map(([name, value]) => (
        <div key={name}><dt>{name}</dt><dd>{value}</dd></div>
      ))}</dl>
      <ol className="steps">
        {steps.map((step, index) => {
          poured += (step.waterAmount ?? 0) * scale;
          const seconds = step.name === 'Steep' ? steepTime ?? step.duration
            : step.name === 'Extract' ? extractionTime ?? step.duration : step.duration;
          return (
            <li key={index}>
              <span>{index + 1}</span>
              <div>
                <strong>{step.name}</strong>
                {step.waterAmount && <b> to {Math.round(poured)} g</b>}
                {step.notes && <p>{step.name === 'Extract' && extractionTime ? 'Pull your shot.' :
                  step.name === 'First pour' ? 'Pour slowly in circles.' : step.notes}</p>}
              </div>
              {seconds && <time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</time>}
            </li>
          );
        })}
      </ol>
    </>
  );
}
