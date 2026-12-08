interface WeftLogoProps {
  size?: number;
  className?: string;
}

/**
 * Minimal geometric Plain Weave (over-under interlaced) mark for Weft.
 * Subdued vertical warp threads interlaced with crisp horizontal weft threads.
 */
export function WeftLogo({ size = 20, className }: WeftLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M11.5 5.8V7.8M11.5 15.2V26.2M20.5 5.8V16.8M20.5 24.2V26.2"
        stroke="currentColor"
        strokeOpacity="0.38"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d="M5.8 11.5H16.8M24.2 11.5H26.2M5.8 20.5H7.8M15.2 20.5H26.2"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
