import { Toggle } from "./Toggle";

export const App = () => (
  <>
    <Toggle label="One" disabled={true} />
    <Toggle label="Two" disabled />
  </>
);
