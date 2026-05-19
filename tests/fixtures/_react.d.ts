// Minimal React shim used by all fixture tsconfigs. Kept outside any
// fixture's `src/` so its members are treated as "external/inherited"
// by the scanner.
declare module "react" {
  export interface HTMLAttributes<T> {
    id?: string;
    className?: string;
    style?: object;
    onClick?: (event: unknown) => void;
  }
  export interface RefAttributes<T> {
    ref?: unknown;
  }
  export type Key = string | number;
  export type ReactNode =
    | string
    | number
    | boolean
    | null
    | undefined
    | { [key: string]: unknown }
    | ReactNode[];
  export type FC<P> = (props: P) => ReactNode;

  export function forwardRef<T, P>(
    render: (props: P, ref: unknown) => ReactNode,
  ): (props: P & RefAttributes<T>) => ReactNode;

  const React: { forwardRef: typeof forwardRef };
  export default React;
}
