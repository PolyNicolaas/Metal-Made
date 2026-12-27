/** Things for the person to do, in order. */
export const Steps = ({ steps }: { steps: string[] }) => (
  <ol className="how">
    {steps.map((s) => (
      <li key={s}>{s}</li>
    ))}
  </ol>
);
