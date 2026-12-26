import { useId } from 'react'

/**
 * The logo: a briefcase and a share sign on a folded message, for jobs shared with a community. Dark brown on light
 * pages and cream on dark ones. The browser tab and app icons use the same drawing (public/favicon.svg).
 */
export function LogoMark({ className }: { className?: string }) {
  // Each logo on a page needs its own gradient ids: a gradient inside a hidden logo does not paint the others.
  const id = useId()
  return (
    <svg aria-hidden="true" viewBox="246 189 820 822" className={className}>
      <defs>
        <linearGradient id={`${id}front`} x1="0" y1="0" x2="0" y2="1">
          <stop className="[stop-color:#964008] dark:[stop-color:#fff4e4]" />
          <stop offset="1" className="[stop-color:#702600] dark:[stop-color:#f7e3c8]" />
        </linearGradient>
      </defs>
      <path className="fill-[#ee9f5e]" d="M574 843L900 989C975 1022 1066 965 1066 880V600L720 700Z" />
      <path fill={`url(#${id}front)`} d="M246 478C246 400 300 338 380 320L910 203C990 187 1066 248 1066 334V668C1066 708 1030 740 980 749L720 800C660 812 620 824 574 843L332 952C290 970 246 935 246 880Z" />
      <g className="fill-[#fff4e4] stroke-[#fff4e4] dark:fill-[#702600] dark:stroke-[#702600]">
        <path
          fillRule="evenodd"
          style={{ stroke: 'none' }}
          d="M420 483V470A41 41 0 0 1 461 429H510A41 41 0 0 1 551 470V483H574A43 43 0 0 1 617 526V534C617 540 613 544 608 546L522 575C520 567 512 562 502 562H470C460 562 452 567 450 575L357 546C352 544 348 540 348 534V526A43 43 0 0 1 391 483ZM444 487H528V470A17 17 0 0 0 511 453H461A17 17 0 0 0 444 470ZM348 561L448 593V600A22 22 0 0 0 470 622H502A22 22 0 0 0 524 600V593L617 561V650A45 45 0 0 1 572 695H393A45 45 0 0 1 348 650ZM473 579H499A9 9 0 0 1 508 588V596A9 9 0 0 1 499 605H473A9 9 0 0 1 464 596V588A9 9 0 0 1 473 579ZM680 413.5A8.5 8.5 0 0 1 697 413.5V703.5A8.5 8.5 0 0 1 680 703.5Z"
        />
        <path strokeWidth="22" d="M792 546L939 453M792 546L939 633" />
        <circle cx="792" cy="546" r="42" style={{ stroke: 'none' }} />
        <circle cx="939" cy="453" r="42" style={{ stroke: 'none' }} />
        <circle cx="939" cy="633" r="42" style={{ stroke: 'none' }} />
      </g>
    </svg>
  )
}
