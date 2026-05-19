import { Card } from "./Card";

interface AppProps {
  // `tone` may be missing from incoming data, so we default to "info" via ??
  tone: "warn" | undefined;
}

export const App = (props: AppProps) => (
  // Resolves to either `"warn"` (left side) or `"info"` (right side).
  // "error" remains unused.
  <Card title="hi" tone={props.tone ?? "info"} />
);
