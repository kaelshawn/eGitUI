import type { JSX, SVGProps } from 'react'

type IconProps = { size?: number; className?: string }

const base = (size: number, className?: string): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className
})

export const IconBranch = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="6" cy="5" r="2.2" />
    <circle cx="6" cy="19" r="2.2" />
    <circle cx="18" cy="7" r="2.2" />
    <path d="M6 7.2v9.6" />
    <path d="M18 9.2c0 4.2-3.2 6-8.2 6.2L8.2 17" />
  </svg>
)

export const IconClone = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <rect x="3" y="4" width="12" height="10" rx="2" />
    <path d="M9 18h9a2 2 0 0 0 2-2V9" />
    <path d="M8 9h3M9.5 7.5v3" />
    <path d="M16 15l3 3-3 3" />
  </svg>
)

export const IconFolder = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
  </svg>
)

export const IconPlus = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const IconCommit = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="12" cy="12" r="3.5" />
    <path d="M3 12h5.5M15.5 12H21" />
  </svg>
)

export const IconPull = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="6" cy="5" r="2" />
    <circle cx="6" cy="19" r="2" />
    <path d="M6 7v10" />
    <path d="M6 12h9" />
    <path d="M12 9l3 3-3 3" />
    <path d="M18 5v6" />
    <path d="M16 8l2-3 2 3" />
  </svg>
)

export const IconPush = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="6" cy="5" r="2" />
    <circle cx="6" cy="19" r="2" />
    <path d="M6 7v10" />
    <path d="M6 12h9" />
    <path d="M12 9l3 3-3 3" />
    <path d="M18 11v6" />
    <path d="M16 14l2 3 2-3" />
  </svg>
)

export const IconFetch = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M20 11a8 8 0 1 0-1.8 5.1" />
    <path d="M20 4v7h-7" />
  </svg>
)

export const IconDiff = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M5 4h10l4 4v12H5z" />
    <path d="M15 4v4h4" />
    <path d="M9 12h6M12 9v6" />
  </svg>
)

export const IconHistory = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l3 2" />
  </svg>
)

export const IconChanges = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M8 6h11M8 12h11M8 18h11" />
    <circle cx="4" cy="6" r="1" fill="currentColor" />
    <circle cx="4" cy="12" r="1" fill="currentColor" />
    <circle cx="4" cy="18" r="1" fill="currentColor" />
  </svg>
)

export const IconFile = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M6 3h8l4 4v14H6z" />
    <path d="M14 3v4h4" />
  </svg>
)

export const IconCheck = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M4 12l5 5L20 6" />
  </svg>
)

export const IconClose = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const IconTrash = ({ size = 14, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" />
  </svg>
)

export const IconBack = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </svg>
)

export const IconSearch = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4 4" />
  </svg>
)

export const IconCpu = ({ size = 14, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <rect x="6" y="6" width="12" height="12" rx="2" />
    <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
  </svg>
)

export const IconRemote = ({ size = 15, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" />
  </svg>
)

export const IconUpload = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M12 16V4M8 8l4-4 4 4" />
    <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </svg>
)

export const IconRefresh = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
    <path d="M20 4v7h-7" />
  </svg>
)

export const IconStage = ({ size = 14, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M5 12l5 5L19 7" />
  </svg>
)

export const IconUnstage = ({ size = 14, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M5 7l7 7 7-7" />
  </svg>
)

export const IconMerge = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="6" cy="5" r="2" />
    <circle cx="6" cy="19" r="2" />
    <circle cx="18" cy="12" r="2" />
    <path d="M6 7v10" />
    <path d="M6 12h8" />
    <path d="M16 12c0-3.5-2-5-4-5" />
  </svg>
)

export const IconSettings = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.88 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.56-1 1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.88.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.88V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
  </svg>
)

export const IconSun = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
  </svg>
)

export const IconMoon = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

export const IconMinimize = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M5 12h14" />
  </svg>
)

export const IconMaximize = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <rect x="4" y="4" width="16" height="16" rx="1.5" />
  </svg>
)

export const IconRestore = ({ size = 16, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <rect x="7" y="7" width="13" height="13" rx="1.5" />
    <path d="M4 16V5a1 1 0 0 1 1-1h11" />
  </svg>
)

export const IconChevronDown = ({ size = 12, className }: IconProps): JSX.Element => (
  <svg {...base(size, className)}>
    <path d="M6 9l6 6 6-6" />
  </svg>
)
