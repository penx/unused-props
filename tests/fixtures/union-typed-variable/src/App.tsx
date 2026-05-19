import { Chip } from "./Chip";

interface AppProps {
  // Variable typed as a union of literals. The scanner resolves the value
  // to every member of the union; "error" remains unused.
  computed: "info" | "warn";
}

export const App = (props: AppProps) => (
  <Chip label="hello" variant={props.computed} />
);
