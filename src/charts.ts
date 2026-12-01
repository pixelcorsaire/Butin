import { useEffect, useState } from 'react';

/** Lit les couleurs de graphique définies en CSS (elles changent en mode sombre). */
function read() {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string) => s.getPropertyValue(n).trim();
  return {
    income: v('--series-income'),
    expense: v('--series-expense'),
    positive: v('--series-income'),
    negative: v('--status-critical'),
    grid: v('--grid'),
    axis: v('--text-muted'),
    surface: v('--surface'),
    text: v('--text'),
  };
}

export function useChartColors() {
  const [c, setC] = useState(read);
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => setC(read());
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return c;
}
