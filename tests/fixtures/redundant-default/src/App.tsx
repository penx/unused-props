import { Header } from "./Header";

export const App = () => (
  <>
    <Header>World</Header>
    {/* explicit redundant pass — same value as the default */}
    <Header prefix="Hello, ">Friend</Header>
  </>
);
