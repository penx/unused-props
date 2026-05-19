import { Badge } from "./Badge";

interface AppProps {
  important: boolean;
}

export const App = (props: AppProps) => (
  // The scanner resolves both branches of the ternary; both values are
  // recorded as passed.
  <Badge label="x" priority={props.important ? "primary" : "secondary"} />
);
