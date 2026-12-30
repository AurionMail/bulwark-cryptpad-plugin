import type { SVGProps } from "react";

export type ChevronDownIconProps = SVGProps<SVGSVGElement>;

export function ChevronDownIcon({
  width = 24,
  height = 24,
  className,
  "aria-hidden": ariaHidden = true,
  ...props
}: ChevronDownIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={ariaHidden}
      {...props}
    >
      <path d="M6 9l6 6l6 -6" />
    </svg>
  );
}

export type ChevronRightIconProps = SVGProps<SVGSVGElement>;

export function ChevronRightIcon({
  width = 24,
  height = 24,
  className,
  "aria-hidden": ariaHidden = true,
  ...props
}: ChevronRightIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={ariaHidden}
      {...props}
    >
      <path d="M9 6l6 6l-6 6" />
    </svg>
  );
}