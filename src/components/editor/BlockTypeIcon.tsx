export function BlockTypeIcon({
  type,
  size = 15,
  className
}: {
  type: string;
  size?: number;
  className?: string;
}) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className
  };

  switch (type) {
    case 'title':
      return (
        <svg {...props}>
          <path d="M5 6v12" />
          <path d="M13 6v12" />
          <path d="M5 12h8" />
          <path d="M17 10.5 19.5 9v9" />
        </svg>
      );
    case 'paragraph':
      return (
        <svg {...props}>
          <path d="M4 6h16" />
          <path d="M4 12h16" />
          <path d="M4 18h10" />
        </svg>
      );
    case 'input':
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="12" rx="3" />
          <path d="M8 12h4" />
        </svg>
      );
    case 'textarea':
      return (
        <svg {...props}>
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M7 9h10" />
          <path d="M7 13h7" />
        </svg>
      );
    case 'date':
      return (
        <svg {...props}>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M16 3v4" />
          <path d="M8 3v4" />
          <path d="M3 10h18" />
          <circle cx="12" cy="15" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'number':
      return (
        <svg {...props}>
          <path d="M4 9h16" />
          <path d="M4 15h16" />
          <path d="M10 4 8 20" />
          <path d="M16 4l-2 16" />
        </svg>
      );
    case 'singleChoice':
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'multiChoice':
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3.5" />
          <path d="m8.5 12 2.4 2.4 4.8-5.2" />
        </svg>
      );
    case 'select':
      return (
        <svg {...props}>
          <rect x="3" y="6" width="18" height="12" rx="3" />
          <path d="m14.5 11 2 2 2-2" />
          <path d="M7 12h4" />
        </svg>
      );
    case 'rating':
      return (
        <svg {...props}>
          <path d="M12 3.5 14.6 8.8l5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.5Z" />
        </svg>
      );
    case 'nps':
      return (
        <svg {...props}>
          <path d="M4 17a8 8 0 0 1 16 0" />
          <path d="M12 17 16.5 11" />
          <circle cx="12" cy="17" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <rect x="4" y="4" width="16" height="16" rx="3" />
        </svg>
      );
  }
}
