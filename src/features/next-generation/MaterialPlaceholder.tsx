export default function MaterialPlaceholder({ weekly = false }: { weekly?: boolean }) {
  return (
    <div role="status" aria-label="자료 확인 중" className="space-y-3 py-4">
      <div className="h-4 w-1/3 rounded bg-slate-100" />
      {weekly
        ? <div className="h-24 rounded-xl bg-slate-50" />
        : <div className="h-4 w-2/3 rounded bg-slate-100" />}
    </div>
  );
}
