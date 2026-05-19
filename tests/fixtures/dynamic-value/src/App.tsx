import { Chip } from "./Chip";

interface AppProps {
  computedTone: "info" | "warn";
}

export const App = (props: AppProps) => (
  <Chip label="hello" tone={props.computedTone} />
);
