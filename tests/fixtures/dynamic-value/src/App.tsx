import { Chip } from "./Chip";

declare function getTone(): string;

export const App = () => (
  // `getTone()` returns `string` (not a union of literals) — truly
  // unresolvable. The scanner marks the caller as dynamic and reports the
  // declared values as unused with a warning.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  <Chip label="hello" tone={getTone() as any} />
);
