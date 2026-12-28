// Capture the inlined asset before React replaces the initial document.
const bootLogo = typeof document === 'undefined' ? null
  : document.querySelector<HTMLImageElement>('#school-boot img')?.getAttribute('src');

export function SchoolBrand() {
  return (
    <>
      <img src={bootLogo || '/sunday-school-logo.svg'} alt="" className="size-9 shrink-0 min-[375px]:size-10 sm:size-12" />
      <span className="w-[9.5rem] min-w-0 whitespace-nowrap [container-type:inline-size] [text-align-last:justify] sm:w-[11.25rem]">
        <span className="block text-[length:14cqi] leading-tight font-black tracking-[0.075em] text-[#133a31]">한우리 주일학교</span>
        <span lang="en" className="mt-1 block text-[length:6.5cqi] leading-none font-bold tracking-[0.06em] text-[#116349]">
          GROWING IN THE COVENANT
        </span>
      </span>
    </>
  );
}

/** Public branding only. Never carry over a previous viewer's role, class or material. */
export default function NextPagePlaceholder({ bodyOnly = false, children }: React.PropsWithChildren<{ bodyOnly?: boolean }>) {
  return (
    <div data-next-pending role="status" aria-label="화면 준비 중" className={bodyOnly ? 'min-h-[50vh]' : 'min-h-screen bg-white'}>
      {!bodyOnly && (
        <div className="border-b border-[#dae9e0]">
          <div className="mx-auto flex min-h-[100px] max-w-7xl items-start gap-2 px-4 pt-2.5 sm:min-h-[128px] sm:gap-2.5 sm:px-6 sm:pt-3 lg:min-h-[72px] lg:px-8">
            <SchoolBrand />
          </div>
        </div>
      )}
      {children ?? <div aria-hidden="true" className="mx-auto max-w-7xl space-y-5 px-4 pt-6 sm:px-6 lg:px-8">
        <div className="h-48 rounded-2xl bg-[#f3f8f5] sm:h-72" />
        <div className="h-5 w-1/3 rounded-lg bg-[#edf3ef]" />
        <div className="h-3 w-2/3 rounded-lg bg-[#f3f6f4]" />
      </div>}
    </div>
  );
}
