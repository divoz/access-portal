export function Placeholder({ title, slice }: { title: string; slice: number }) {
  return (
    <section>
      <h1 className="text-4xl font-bold">{title}</h1>
      <p className="mt-3 text-muted">Coming in slice {slice}.</p>
    </section>
  );
}
